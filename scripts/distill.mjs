// Distillation: teach the shipped, model-free lookup what the sentence model
// knows, as plain data. The model (the "teacher": the full system with
// scripts/lib/fit.mjs) reads many real sentences at build time; what it
// decides is averaged into two kinds of context fingerprints, built from
// the same GloVe context vectors the extension already uses:
//
// - meaning fingerprints: for each meaning of a word, the context of the
//   sentences where the teacher said that meaning was in use. They're
//   blended into the index's meaning vectors (src/senses.js).
// - fit fingerprints: for each suggestion, the contexts where the teacher
//   kept it and where it dropped it. At lookup time the closer one decides
//   whether to show it.
//
// Usage:
//   node scripts/distill.mjs label [--corpus semcor,ewt,extra] [--cap 250] [--words eval|all]
//       runs the teacher over the corpus and adds to data-src/distill/sums.json
//   node scripts/distill.mjs label-all --shard i/n [--cap 60] [--min-zipf 3]
//       the full vocabulary, for shipping: fit fingerprints only, in a
//       64-dimension PCA space, from SemCor, the treebank and all of Tatoeba.
//       Run n of these at once (one per shard); each checkpoints to
//       data-src/distill/all-<i>of<n>.json and resumes from there.
//   node scripts/distill.mjs evaluate [--sums file] [--compact]
//       measures the student (no model at lookup time) against the baseline and
//       the teacher on the hand-judged sentences (tuning and held-out halves)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { lookup } from "../src/lookup.js";
import { GROUPS, shardOf } from "../src/shared.js";
import { lemmaCandidates, inflect } from "../src/morph.js";
import { posProbabilities, sentenceTokens } from "../src/tagger.js";
import { SENSE_SETTINGS, contextVector, senseProbabilities, senseFits, decodeVector, encodeVector } from "../src/senses.js";
import { loaders } from "./lib/node-loaders.mjs";

const OUT = "data-src/distill";
const SUMS = `${OUT}/sums.json`;
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const space = await loaders.loadSpace();
const tagger = await loaders.loadTagger();
const DIMS = space.dims;
const baseForms = (w) => lemmaCandidates(w).map((c) => c.lemma);
const shownForm = (w, pos, form) => inflect(w, pos, form).toLowerCase();
const groupWords = (reading) => [...new Set(GROUPS.flatMap(([key]) => reading[key] || []))];

// ---------- the hand-judged sentences (as in scripts/evaluate-context.mjs) ----------

function judgedCases() {
  const cases = [];
  let head = null, current = null;
  for (const line of readFileSync("scripts/data/context-gold.txt", "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    let m;
    if ((m = line.match(/^(\S.*) ([nvar])\s*$/))) { head = { lemma: m[1], pos: m[2] }; continue; }
    if ((m = line.match(/^ {2}(?! )(.*\[(.+?)\].*)$/))) {
      const [before, after] = m[1].split(/\[.+?\]/);
      current = { ...head, word: m[2], before, after, right: new Set(), wrong: new Set(), judged: true };
      cases.push(current);
      continue;
    }
    if ((m = line.match(/^ {4}(right|wrong):\s*(.*)$/))) for (const w of m[2].split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) current[m[1]].add(w);
  }
  for (const line of readFileSync("scripts/data/sense-gold.txt", "utf8").split(/\r?\n/)) {
    const m = line.match(/^(.+?) ([nvar]) \| (.*\[(.+?)\].*) \| (.+)$/);
    if (!m) continue;
    const [before, after] = m[3].split(/\[.+?\]/);
    cases.push({ lemma: m[1], pos: m[2], word: m[4], before, after, right: new Set(m[5].split(",").map((w) => w.trim())), wrong: new Set(), judged: false });
  }
  return cases;
}

// ---------- label: run the teacher over a corpus ----------

async function corpus(names) {
  const out = [];
  if (names.includes("semcor")) {
    const { readSemcor } = await import("./lib/semcor.mjs");
    for (const s of readSemcor()) out.push(s.words);
  }
  if (names.includes("ewt")) {
    const { readTreebank, TREEBANK } = await import("./lib/treebank.mjs");
    for (const t of TREEBANK.filter((x) => x.split !== "test")) for (const s of readTreebank(t.file)) out.push(s.words);
  }
  if (names.includes("extra")) {
    for (const line of readFileSync(`${OUT}/extra-sentences.txt`, "utf8").split(/\r?\n/)) if (line.trim()) out.push(line.match(/[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}]/gu) || []);
  }
  return out;
}

function emptySums() {
  return { examples: 0, senses: {}, fits: {} };
}
const addInto = (arr, vec, w) => { for (let d = 0; d < DIMS; d++) arr[d] += w * vec[d]; };

async function label() {
  const { scoreFit, saveCache } = await import("./lib/node-lm.mjs");
  const names = opt("corpus", "semcor,ewt").split(",");
  const cap = Number(opt("cap", 250));
  const evalWords = new Set(judgedCases().map((c) => c.lemma));
  const onlyEval = opt("words", "eval") === "eval";
  const sums = existsSync(SUMS) ? JSON.parse(readFileSync(SUMS, "utf8")) : emptySums();
  sums.done ??= {};
  const seen = new Map(); // lemma → examples labelled in this run
  const sentences = await corpus(names);
  const started = Date.now();
  let labelled = 0;
  for (const words of sentences) {
    for (let i = 0; i < words.length; i++) {
      const word = words[i].toLowerCase();
      if (!/^\p{L}/u.test(word)) continue;
      const cands = lemmaCandidates(word).filter((c) => !onlyEval || evalWords.has(c.lemma));
      if (!cands.length) continue;
      // The reading the tagger is sure of, if any.
      const before = words.slice(Math.max(0, i - 30), i).join(" "), after = words.slice(i + 1, i + 25).join(" ");
      const tokens = sentenceTokens(before, words[i], after);
      const probs = posProbabilities(tagger, tokens);
      if (!probs) continue;
      let best = null;
      for (const c of cands) {
        const reading = (await loaders.loadShard(shardOf(c.lemma)))[c.lemma]?.find((r) => r.pos === c.pos);
        if (reading && probs[c.pos] > 0.5 && (!best || probs[c.pos] > probs[best.pos])) best = { ...c, reading };
      }
      if (!best || (seen.get(best.lemma) || 0) >= cap) continue;
      const key = `${best.lemma}|${best.pos}`;
      const candidates = groupWords(best.reading);
      if (!candidates.length) continue;
      const ctx = contextVector(space, tokens.left, tokens.right, word, baseForms, SENSE_SETTINGS);
      if (!ctx) continue;
      const fits = await scoreFit({ before, word: words[i], after, candidates: candidates.map((w) => shownForm(w, best.pos, best.form)) });
      const fitOf = (w) => fits[shownForm(w, best.pos, best.form)];
      // Meaning: the teacher's probabilities, as weights.
      if (best.reading.senses) {
        const teacher = senseProbabilities(best.reading.senses, ctx, SENSE_SETTINGS, senseFits(best.reading, fitOf));
        const entry = (sums.senses[key] ??= best.reading.senses.map(() => ({ n: 0, v: new Array(DIMS).fill(0) })));
        teacher.forEach((p, k) => { if (entry[k]) { entry[k].n += p; addInto(entry[k].v, ctx, p); } });
      }
      // Fit: kept (at least the cutoff) or dropped.
      const entry = (sums.fits[key] ??= {});
      for (const w of candidates) {
        const fit = fitOf(w);
        if (fit === undefined) continue;
        const e = Object.hasOwn(entry, w) ? entry[w] : (entry[w] = { good: 0, bad: 0, g: new Array(DIMS).fill(0), b: new Array(DIMS).fill(0) });
        if (fit >= SENSE_SETTINGS.lmDrop) { e.good++; addInto(e.g, ctx, 1); } else { e.bad++; addInto(e.b, ctx, 1); }
      }
      seen.set(best.lemma, (seen.get(best.lemma) || 0) + 1);
      sums.examples++;
      if (++labelled % 500 === 0) {
        saveCache();
        console.log(`${labelled} examples, ${Math.round((Date.now() - started) / 1000)} s`);
      }
    }
  }
  saveCache();
  const round = (a) => a.map((x) => Math.round(x * 100) / 100);
  for (const e of Object.values(sums.senses)) for (const k of e) k.v = round(k.v);
  for (const e of Object.values(sums.fits)) for (const f of Object.values(e)) { f.g = round(f.g); f.b = round(f.b); }
  sums.done[names.join("+")] = labelled;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(SUMS, JSON.stringify(sums));
  console.log(`Labelled ${labelled} examples (${sums.examples} in total) from ${sentences.length} sentences.`);
}

// ---------- label-all: every common word, compact, resumable ----------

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
  const gold = new Set(judgedCases().map((c) => flat(`${c.before}${c.word}${c.after}`)));
  for (const words of await corpus(["semcor", "ewt"])) yield words;
  for (const line of readFileSync("data-src/tatoeba/eng_sentences.tsv", "utf8").split("\n")) {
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
        const side = fit >= SENSE_SETTINGS.lmDrop ? (e.good++, e.g) : (e.bad++, e.b);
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

// ---------- evaluate: the student, with no model at lookup time ----------

const norm = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const cos = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };

async function evaluate() {
  const { scoreFit: teacherFit } = await import("./lib/node-lm.mjs");
  const sums = JSON.parse(readFileSync(opt("sums", SUMS), "utf8"));
  const cases = judgedCases();
  const half = (c) => (cases.indexOf(c) % 2 === 1 ? "held" : "tune");

  // Original meaning vectors, so each variant starts from the shipped index.
  const original = new Map();
  for (const key of Object.keys(sums.senses)) {
    const [lemma, pos] = key.split("|");
    const reading = (await loaders.loadShard(shardOf(lemma)))[lemma]?.find((r) => r.pos === pos);
    if (reading?.senses) original.set(key, { reading, v: reading.senses.map((s) => s.v) });
  }
  const centroids = new Map([...Object.entries(sums.senses)].map(([key, list]) => [key, list.map((k) => ({ n: k.n, v: k.n ? norm(k.v) : null }))]));
  function patchSenses(weight, halfAt) {
    for (const [key, { reading, v }] of original) {
      reading.senses.forEach((s, k) => {
        const c = centroids.get(key)[k];
        if (!weight || !c?.v) { s.v = v[k]; return; }
        const base = norm(Array.from(decodeVector(v[k])));
        const w = (weight * c.n) / (c.n + halfAt);
        const mixed = norm(base.map((x, d) => x + w * c.v[d]));
        s.v = encodeVector(Int8Array.from(mixed.map((x) => Math.max(-127, Math.min(127, Math.round(x * 127))))));
      });
    }
  }

  // Fit fingerprints as a scoreFit loader (lookup drops below lmDrop).
  const prints = new Map(); // base word → [{ key, g, b, good, bad }]
  for (const [key, entry] of Object.entries(sums.fits)) for (const [w, e] of Object.entries(entry)) {
    (prints.get(w) || prints.set(w, []).get(w)).push({ key, good: e.good, bad: e.bad, g: e.good ? norm(e.g) : null, b: e.bad ? norm(e.b) : null });
  }
  const studentFit = (bias, minN) => async ({ before, word, after, candidates }) => {
    const tokens = sentenceTokens(before, word, after);
    const ctx = contextVector(space, tokens.left, tokens.right, word.toLowerCase(), baseForms, SENSE_SETTINGS);
    if (!ctx) return null;
    const lemmas = new Set(lemmaCandidates(word.toLowerCase()).map((c) => c.lemma));
    const out = {};
    for (const c of candidates) {
      const options = [c, ...baseForms(c)].flatMap((w) => prints.get(w) || []).filter((p) => lemmas.has(p.key.split("|")[0]));
      const p = options[0];
      if (!p || p.good + p.bad < minN) continue;
      const g = p.g ? cos(ctx, p.g) : -1, b = p.b ? cos(ctx, p.b) : -1;
      out[c] = g - b + bias * Math.log((p.good + 1) / (p.bad + 1));
    }
    return out;
  };

  // Meaning picked right (as in evaluate-context), and shown words that fit.
  async function measure({ fit = null, settings = SENSE_SETTINGS, readingWeight = 0 } = {}) {
    const r = { tune: { m: 0, mn: 0, right: 0, wrong: 0, tr: 0, tj: 0 }, held: { m: 0, mn: 0, right: 0, wrong: 0, tr: 0, tj: 0 } };
    for (const c of cases) {
      const s = r[half(c)];
      const reading = (await loaders.loadShard(shardOf(c.lemma)))[c.lemma]?.find((x) => x.pos === c.pos);
      if (reading?.senses) {
        const counts = reading.senses.map((_, k) => Object.entries(reading.tags || {}).filter(([w, m]) => m & (1 << k) && c.right.has(w)).length);
        const bestCount = Math.max(...counts);
        if (bestCount) {
          const { left, right } = sentenceTokens(c.before, c.word, c.after);
          const ctx = contextVector(space, left, right, c.word.toLowerCase(), baseForms, settings);
          let fits = null;
          if (fit === teacherFit) {
            const form = lemmaCandidates(c.word.toLowerCase()).find((x) => x.lemma === c.lemma && x.pos === c.pos)?.form ?? "base";
            const scores = await teacherFit({ before: c.before, word: c.word, after: c.after, candidates: Object.keys(reading.tags).map((w) => shownForm(w, c.pos, form)) });
            fits = senseFits(reading, (w) => scores[shownForm(w, c.pos, form)]);
          }
          const probs = ctx || fits ? senseProbabilities(reading.senses, ctx, settings, fits) : reading.senses.map((x) => x.p);
          s.mn++;
          s.m += counts[probs.indexOf(Math.max(...probs))] === bestCount;
        }
      }
      if (!c.judged) continue;
      const res = await lookup(c.word, { before: c.before, after: c.after }, fit ? { ...loaders, scoreFit: fit } : loaders, { senses: settings, lmReadingWeight: readingWeight });
      const words = res.readings?.find((x) => x.lemma === c.lemma && x.pos === c.pos)?.groups.flatMap((g) => g.words.map((w) => w.toLowerCase())) || [];
      s.right += words.filter((w) => c.right.has(w)).length;
      s.wrong += words.filter((w) => c.wrong.has(w)).length;
      const top = words.filter((w) => c.right.has(w) || c.wrong.has(w)).slice(0, 5);
      s.tr += top.filter((w) => c.right.has(w)).length;
      s.tj += top.length;
    }
    const fmt = (s) => ({ meaning: s.m / s.mn, fit: s.right / Math.max(1, s.right + s.wrong), first5: s.tr / Math.max(1, s.tj), shown: s.right + s.wrong, right: s.right, wrong: s.wrong });
    return { tune: fmt(r.tune), held: fmt(r.held) };
  }
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const line = (label, m) => console.log(`${label.padEnd(34)} meaning ${pct(m.tune.meaning)} / ${pct(m.held.meaning)}   fit ${pct(m.tune.fit)} / ${pct(m.held.fit)}   first 5 ${pct(m.tune.first5)} / ${pct(m.held.first5)}   right ${m.tune.right + m.held.right}, wrong ${m.tune.wrong + m.held.wrong} shown`);
  console.log(`${sums.examples} labelled examples. Each number: tuning half / held-out half.\n`);

  patchSenses(0);
  line("Shipped (no model)", await measure());
  line("Teacher (model at lookup time)", await measure({ fit: teacherFit, readingWeight: 1 }));

  // Tune the meaning blend on the tuning half.
  let bestSense = { weight: 0, halfAt: 1, score: -1 };
  for (const weight of [0.5, 1, 2, 4]) for (const halfAt of [5, 20, 50]) {
    patchSenses(weight, halfAt);
    const m = await measure({ settings: { ...SENSE_SETTINGS } });
    if (m.tune.meaning > bestSense.score) bestSense = { weight, halfAt, score: m.tune.meaning };
  }
  patchSenses(bestSense.weight, bestSense.halfAt);
  line(`Student: meanings (w ${bestSense.weight}, half ${bestSense.halfAt})`, await measure());

  // Then the fit fingerprints, tuned on the tuning half by shown-word precision.
  let bestFit = null;
  for (const bias of [0, 0.02, 0.05, 0.1]) for (const drop of [-0.1, -0.05, 0, 0.05]) for (const minN of [5, 20]) {
    const m = await measure({ fit: studentFit(bias, minN), settings: { ...SENSE_SETTINGS, lmWeight: 0, lmDrop: drop } });
    const score = m.tune.fit * 100 - (m.tune.shown < 0.6 * (bestFit?.shown0 ?? m.tune.shown) ? 100 : 0); // don't win by showing almost nothing
    if (!bestFit || score > bestFit.score) bestFit = { bias, drop, minN, score, shown0: bestFit?.shown0 ?? m.tune.shown };
  }
  line(`Student: + fit (bias ${bestFit.bias}, drop ${bestFit.drop}, min ${bestFit.minN})`, await measure({ fit: studentFit(bestFit.bias, bestFit.minN), settings: { ...SENSE_SETTINGS, lmWeight: 0, lmDrop: bestFit.drop } }));
  patchSenses(0);
  line("Student: fit only (shipped meanings)", await measure({ fit: studentFit(bestFit.bias, bestFit.minN), settings: { ...SENSE_SETTINGS, lmWeight: 0, lmDrop: bestFit.drop } }));
  // How the cutoff trades right words for wrong ones (shipped meanings).
  for (const drop of [-0.1, -0.05, 0, 0.05, 0.1]) line(`  fit only, drop ${drop}`, await measure({ fit: studentFit(bestFit.bias, bestFit.minN), settings: { ...SENSE_SETTINGS, lmWeight: 0, lmDrop: drop } }));

  // Compact form: one 8-bit direction per suggestion in a PCA-reduced space.
  if (args.includes("--compact")) {
    const { pcaBasis, project } = await import("./lib/pca.mjs");
    const full = pcaBasis(space, 128);
    for (const dims of [32, 64, 128]) {
      const basis = full.subarray(0, dims * DIMS);
      const compact = new Map();
      for (const [w, list] of prints) compact.set(w, list.map((p) => {
        const side = (v) => (v ? norm(Array.from(project(basis, v))) : null);
        const g = side(p.g), b = side(p.b);
        const d = Array.from({ length: dims }, (_, i) => (g ? g[i] : 0) - (b ? b[i] : 0));
        const scale = Math.max(...d.map(Math.abs)) / 127 || 1;
        return { ...p, q: Int8Array.from(d.map((x) => Math.round(x / scale))), scale, c: (g ? 0 : -1) - (b ? 0 : -1) };
      }));
      const compactFit = (bias, minN) => async ({ before, word, after, candidates }) => {
        const tokens = sentenceTokens(before, word, after);
        const ctx = contextVector(space, tokens.left, tokens.right, word.toLowerCase(), baseForms, SENSE_SETTINGS);
        if (!ctx) return null;
        const cp = norm(Array.from(project(basis, ctx)));
        const lemmas = new Set(lemmaCandidates(word.toLowerCase()).map((c) => c.lemma));
        const out = {};
        for (const c of candidates) {
          const p = [c, ...baseForms(c)].flatMap((w) => compact.get(w) || []).find((x) => lemmas.has(x.key.split("|")[0]));
          if (!p || p.good + p.bad < minN) continue;
          let dot = 0;
          for (let i = 0; i < dims; i++) dot += cp[i] * p.q[i] * p.scale;
          out[c] = dot + p.c + bias * Math.log((p.good + 1) / (p.bad + 1));
        }
        return out;
      };
      for (const drop of [0, 0.05]) line(`  compact ${dims} dims, drop ${drop}`, await measure({ fit: compactFit(bestFit.bias, bestFit.minN), settings: { ...SENSE_SETTINGS, lmWeight: 0, lmDrop: drop } }));
    }
  }
}

if (args[0] === "label") await label();
else if (args[0] === "label-all") await labelAll();
else if (args[0] === "evaluate") await evaluate();
else console.log("Usage: node scripts/distill.mjs label|evaluate (see the top of the file)");
