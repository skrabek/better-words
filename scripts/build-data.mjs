// Builds Better Words' offline index (data/) from open lexical data.
//
// Everything that makes the results good happens at build time; the
// extension only looks up a precomputed entry and inflects it. Sources
// and features: scripts/lib/lexicon.mjs. Ranking rules:
// scripts/lib/ranking.mjs (tuned with scripts/evaluate.mjs).
//
// Usage: npm run build-data   (downloads sources into data-src/ on first run)
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { ensureSources, loadLexicon, SOURCES, vectorVocabulary } from "./lib/lexicon.mjs";
import { ensureVectors, loadVectorTable, VECTORS } from "./lib/vectors.mjs";
import { buildSpace, senseData, semcorContexts, SPACE } from "./lib/senses.mjs";
import { ensureSemcor, readSemcor, SEMCOR } from "./lib/semcor.mjs";
import { loadOverrides, applyOverride, staleOverrides } from "./lib/overrides.mjs";
import { loadWordNet } from "./lib/wordnet.mjs";
import { groupsFor } from "./lib/ranking.mjs";
import { loadFitPrints, BASIS_FILE } from "./lib/fit-prints.mjs";
import { shardOf, SHARD_COUNT } from "../src/shared.js";

// BW_DATA builds somewhere else (to test without touching data/).
const OUT = process.env.BW_DATA || "data";
const MIN_HEADWORD_ZIPF = 2.0; // Zipf 2 ≈ once per 10M words: rarer words aren't worth indexing
// Phrases ("give up", "high school", "of course") have no frequency data of
// their own, so they're indexed when there's real evidence people use them:
// a phrasal verb (verb + particle) or a phrase seen in WordNet's hand-tagged
// corpus — and only when each of their words is common.
const PARTICLES = new Set("about across after along around at away back by down for forth in into off on out over through to together under up with".split(" "));
const MIN_PHRASE_PART_ZIPF = 3;
const WORD = /^[a-z][a-z'-]*$/;
const PHRASE = /^[a-z][a-z'-]*( [a-z][a-z'-]*){1,2}$/;

const hashes = await ensureSources();
const vectorHash = await ensureVectors(vectorVocabulary(loadWordNet()));
const semcorHash = await ensureSemcor();
const lex = loadLexicon();
const table = loadVectorTable();
const space = buildSpace(table, SPACE);
const learned = semcorContexts(space, readSemcor());
const overrides = loadOverrides();
const prints = loadFitPrints();
if (!prints) console.warn("No fit fingerprints (run scripts/distill.mjs label-all first); suggestions won't be checked against the sentence.");
const rawGroups = new Map(); // before hand fixes, to check them

function phraseWorthIndexing(lemma, pos) {
  const parts = lemma.split(" ");
  const common = parts.every((w) => ["n", "v", "a", "r"].some((p) => lex.features(w, p).zipf >= MIN_PHRASE_PART_ZIPF));
  if (!common) return false;
  const keys = lex.wn.index.get(`${lemma}|${pos}`);
  // Proper names ("New York") are capitalized in every WordNet entry.
  if (keys.every((k) => !lex.wn.synsets.get(k).words.includes(lemma))) return false;
  const tagged = keys.some((k) => lex.wn.tagCount.get(`${lemma}|${k}`) > 0);
  const phrasal = pos === "v" && parts.length === 2 && PARTICLES.has(parts[1]);
  return tagged || phrasal;
}

const shards = Array.from({ length: SHARD_COUNT }, () => ({}));
let headwords = 0, readings = 0, phrases = 0;
const lemmas = new Set([...lex.wn.index.keys()].map((k) => k.split("|")[0]));
for (const lemma of lemmas) {
  const isPhrase = PHRASE.test(lemma);
  if ((!WORD.test(lemma) && !isPhrase) || lex.info(lemma).offensive) continue;
  const entry = [];
  for (const pos of ["v", "n", "a", "r"]) {
    if (!lex.wn.index.has(`${lemma}|${pos}`)) continue;
    const f = lex.features(lemma, pos);
    if (isPhrase ? !phraseWorthIndexing(lemma, pos) : f.zipf < MIN_HEADWORD_ZIPF) continue;
    const raw = groupsFor(lex, lemma, pos);
    rawGroups.set(`${lemma}|${pos}`, raw);
    const fix = overrides.get(`${lemma}|${pos}`);
    const groups = applyOverride(raw, fix);
    if (!groups) continue;
    // Order readings by how often each part of speech was actually used.
    const tags = lex.wn.index.get(`${lemma}|${pos}`).reduce((sum, k) => sum + (lex.wn.tagCount.get(`${lemma}|${k}`) || 0), 0);
    // Meanings, so the extension can follow the sentence (src/senses.js).
    const meanings = senseData(lex, table, learned, lemma, pos, groups, fix?.add);
    // Which suggestions fit the sentence, distilled from a sentence model (scripts/distill.mjs).
    const fitPrints = prints?.forReading(`${lemma}|${pos}`, [...new Set(Object.values(groups).flat())]);
    entry.push({ weight: tags + f.zipf, reading: { pos, zipf: Math.round(f.zipf * 10) / 10, ...groups, ...meanings, ...fitPrints } });
  }
  if (!entry.length) continue;
  shards[shardOf(lemma)][lemma] = entry.sort((a, b) => b.weight - a.weight).map((e) => e.reading);
  if (isPhrase) phrases++;
  headwords++;
  readings += entry.length;
}

rmSync(`${OUT}/index`, { recursive: true, force: true });
mkdirSync(`${OUT}/index`, { recursive: true });
let bytes = 0;
shards.forEach((shard, i) => {
  // One headword per line, sorted: a rebuild's diff shows which words
  // changed, and git stores each new version as a small delta.
  const json = `{\n${Object.keys(shard).sort().map((w) => `${JSON.stringify(w)}:${JSON.stringify(shard[w])}`).join(",\n")}\n}\n`;
  bytes += json.length;
  writeFileSync(`${OUT}/index/${i.toString(16).padStart(2, "0")}.json`, json);
});
writeFileSync(`${OUT}/context-words.txt`, space.words.join("\n"));
writeFileSync(`${OUT}/context-vectors.bin`, space.data);
rmSync(`${OUT}/fit-basis.bin`, { force: true });
if (prints) copyFileSync(BASIS_FILE, `${OUT}/fit-basis.bin`);
writeFileSync(`${OUT}/meta.json`, `${JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  contextSpace: { words: space.words.length, dims: space.dims },
  headwords,
  readings,
  fitPrints: prints ? { readings: prints.readings, suggestions: prints.prints } : null,
  sources: {
    "WordNet 3.1": "npm wordnet-db@3.1.14 — WordNet License (Princeton University)",
    ...Object.fromEntries(SOURCES.map((s) => [s.name, `${s.license} — sha256 ${hashes[s.file]}`])),
    [VECTORS.name]: `${VECTORS.license} — sha256 of trimmed vectors ${vectorHash}`,
    [SEMCOR.name]: `${SEMCOR.license} — sha256 ${semcorHash}`
  }
}, null, 2)}\n`);
for (const warning of staleOverrides(overrides, (key) => rawGroups.get(key))) console.warn(`overrides.txt ${warning}`);
console.log(`${headwords} headwords (${phrases} phrases), ${readings} readings, ${(bytes / 1e6).toFixed(1)} MB across ${SHARD_COUNT} shards`);
if (prints) console.log(`Fit fingerprints: ${prints.prints} suggestions across ${prints.readings} readings`);
