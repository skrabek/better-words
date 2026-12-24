// Distillation: teach the shipped, model-free lookup what the sentence model
// knows, as plain data. The model (the "teacher": scripts/lib/fit.mjs,
// through scripts/lib/node-lm.mjs) reads many real sentences at build time
// and decides which of the selected word's suggestions fit each one. For
// every suggestion, the contexts where it fit and where it didn't are
// summed (in a 64-dimension PCA projection of the GloVe context vectors the
// extension already uses); scripts/lib/fit-prints.mjs turns the sums into
// the index's fit fingerprints, and src/senses.js (fitScore) scores them.
//
// Usage:
//   node scripts/distill.mjs label-all --shard i/n [--cap 60] [--min-zipf 3] [--max N]
//       runs the teacher over SemCor, the treebank and all of Tatoeba (minus
//       the hand-judged sentences), for every reading of Zipf >= min-zipf,
//       up to cap examples each. Run n of these at once (one per shard,
//       LM_THREADS=6 each); each checkpoints to data-src/distill/all-<i>of<n>.json
//       and resumes from there. --max stops after N examples (for timing).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { GROUPS, shardOf } from "../src/shared.js";
import { lemmaCandidates, inflect } from "../src/morph.js";
import { posProbabilities, sentenceTokens } from "../src/tagger.js";
import { SENSE_SETTINGS, contextVector } from "../src/senses.js";
import { loaders } from "./lib/node-loaders.mjs";
import { LM_SETTINGS } from "./lib/sentence-model.mjs";

const OUT = "data-src/distill";
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const space = await loaders.loadSpace();
const tagger = await loaders.loadTagger();
const baseForms = (w) => lemmaCandidates(w).map((c) => c.lemma);
const shownForm = (w, pos, form) => inflect(w, pos, form).toLowerCase();
const groupWords = (reading) => [...new Set(GROUPS.flatMap(([key]) => reading[key] || []))];

/** The hand-judged sentences, kept out of the training sentences (as text). */
function judgedSentences() {
  const out = [];
  for (const line of readFileSync("scripts/data/context-gold.txt", "utf8").split(/\r?\n/)) {
    const m = line.match(/^ {2}(?! )(.*\[(.+?)\].*)$/);
    if (m) out.push(m[1].replace(/\[(.+?)\]/, "$1"));
  }
  for (const line of readFileSync("scripts/data/sense-gold.txt", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(.+?) ([nvar]) \| (.*\[(.+?)\].*) \| (.+)$/);
    if (m) out.push(m[3].replace(/\[(.+?)\]/, "$1"));
  }
  return out;
}

export const FIT_DIMS = 64;
const BASIS_FILE = `${OUT}/pca${FIT_DIMS}.bin`;

/** The PCA basis the fingerprints live in; computed once, then reused (and shipped). */
async function fitBasis() {
  if (existsSync(BASIS_FILE)) return new Float32Array(readFileSync(BASIS_FILE).buffer.slice(0));
  const { pcaBasis } = await import("./lib/pca.mjs");
  const basis = pcaBasis(space, FIT_DIMS);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(BASIS_FILE, Buffer.from(basis.buffer));
  return basis;
}

/** SemCor and the treebank, then all of Tatoeba, minus the hand-judged sentences. */
async function* allSentences() {
  const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const gold = new Set(judgedSentences().map(flat));
  const { readSemcor } = await import("./lib/semcor.mjs");
  for (const s of readSemcor()) yield s.words;
  const { readTreebank, TREEBANK } = await import("./lib/treebank.mjs");
  for (const t of TREEBANK.filter((x) => x.split !== "test")) for (const s of readTreebank(t.file)) yield s.words;
  for (const line of readFileSync("data-src/tatoeba/eng_sentences.tsv", "utf8").split(/\r?\n/)) {
    const text = line.split("\t")[2]?.trim();
    if (!text || gold.has(flat(text))) continue;
    yield text.match(/[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}]/gu) || [];
  }
}

async function labelAll() {
  process.env.LM_NO_CACHE = "1";
  const { scoreFit } = await import("./lib/node-lm.mjs");
  const { project } = await import("./lib/pca.mjs");
  const [shard, shards] = opt("shard", "0/1").split("/").map(Number);
  const cap = Number(opt("cap", 60)), minZipf = Number(opt("min-zipf", 3));
  const file = `${OUT}/all-${shard}of${shards}.json`;
  const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { sentence: 0, examples: 0, counts: {}, fits: {} };
  if (state.finished) return console.log(`shard ${shard}/${shards} already finished`);
  const basis = await fitBasis();
  const hash = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const save = () => writeFileSync(file, JSON.stringify(state));
  const started = Date.now();
  let index = -1, sinceSave = 0;
  for await (const words of allSentences()) {
    if (++index < state.sentence) continue;
    for (let i = 0; i < words.length; i++) {
      const word = words[i].toLowerCase();
      if (!/^\p{L}/u.test(word)) continue;
      const cands = lemmaCandidates(word).filter((c) => hash(c.lemma) % shards === shard);
      if (!cands.length) continue;
      // Readings still short of examples, and common enough to be worth it.
      const readings = [];
      for (const c of cands) {
        const reading = (await loaders.loadShard(shardOf(c.lemma)))[c.lemma]?.find((r) => r.pos === c.pos);
        if (reading && reading.zipf >= minZipf && (state.counts[`${c.lemma}|${c.pos}`] || 0) < cap) readings.push({ ...c, reading });
      }
      if (!readings.length) continue;
      const before = words.slice(Math.max(0, i - 30), i).join(" "), after = words.slice(i + 1, i + 25).join(" ");
      const tokens = sentenceTokens(before, words[i], after);
      const probs = posProbabilities(tagger, tokens);
      if (!probs) continue;
      const best = readings.filter((r) => probs[r.pos] > 0.5).sort((a, b) => probs[b.pos] - probs[a.pos])[0];
      if (!best) continue;
      const key = `${best.lemma}|${best.pos}`;
      const candidates = groupWords(best.reading);
      if (!candidates.length) continue;
      const ctx = contextVector(space, tokens.left, tokens.right, word, baseForms, SENSE_SETTINGS);
      if (!ctx) continue;
      const fits = await scoreFit({ before, word: words[i], after, candidates: candidates.map((w) => shownForm(w, best.pos, best.form)) });
      const cp = project(basis, ctx);
      const entry = (state.fits[key] ??= {});
      for (const w of candidates) {
        const fit = fits[shownForm(w, best.pos, best.form)];
        if (fit === undefined) continue;
        // Own keys only: a suggestion like "constructor" isn't Object's.
        const e = Object.hasOwn(entry, w) ? entry[w] : (entry[w] = { good: 0, bad: 0, g: new Array(FIT_DIMS).fill(0), b: new Array(FIT_DIMS).fill(0) });
        const side = fit >= LM_SETTINGS.drop ? (e.good++, e.g) : (e.bad++, e.b);
        for (let d = 0; d < FIT_DIMS; d++) side[d] = Math.round((side[d] + cp[d]) * 1e4) / 1e4;
      }
      state.counts[key] = (state.counts[key] || 0) + 1;
      state.examples++;
      if (opt("max") && state.examples >= Number(opt("max"))) { // for timing runs
        state.sentence = index;
        save();
        return console.log(`shard ${shard}/${shards}: stopped at ${state.examples} examples, ${Math.round((Date.now() - started) / 1000)} s`);
      }
      if (++sinceSave >= 1000) {
        state.sentence = index; // resume from this sentence (it may be partly counted again; that's harmless)
        save();
        sinceSave = 0;
        console.log(`shard ${shard}/${shards}: ${state.examples} examples, sentence ${index}, ${Math.round((Date.now() - started) / 1000)} s`);
      }
    }
  }
  state.sentence = index + 1;
  state.finished = true;
  save();
  console.log(`shard ${shard}/${shards} finished: ${state.examples} examples over ${Object.keys(state.counts).length} readings`);
}

if (args[0] === "label-all") await labelAll();
else console.log("Usage: node scripts/distill.mjs label-all --shard i/n [--cap 60] [--min-zipf 3] (see the top of the file)");
