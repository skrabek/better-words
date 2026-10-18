// Builds Better Words' offline index (data/) from open lexical data.
//
// Everything that makes the results good happens at build time; the
// extension only looks up a precomputed entry and inflects it. Sources
// and features: scripts/lib/lexicon.mjs. Ranking rules:
// scripts/lib/ranking.mjs (tuned with scripts/evaluate.mjs).
//
// Usage: npm run build-data   (downloads sources into data-src/ on first run)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { ensureSources, loadLexicon, SOURCES, vectorVocabulary } from "./lib/lexicon.mjs";
import { ensureVectors, loadVectorTable, VECTORS } from "./lib/vectors.mjs";
import { buildSpace, senseData, semcorContexts, SPACE } from "./lib/senses.mjs";
import { ensureSemcor, readSemcor, SEMCOR } from "./lib/semcor.mjs";
import { loadOverrides, applyOverride, staleOverrides } from "./lib/overrides.mjs";
import { loadWordNet } from "./lib/wordnet.mjs";
import { groupsFor } from "./lib/ranking.mjs";
import { shardOf, SHARD_COUNT } from "../src/shared.js";

const OUT = "data";
const MIN_HEADWORD_ZIPF = 2.0; // Zipf 2 ≈ once per 10M words: rarer words aren't worth indexing

const hashes = await ensureSources();
const vectorHash = await ensureVectors(vectorVocabulary(loadWordNet()));
const semcorHash = await ensureSemcor();
const lex = loadLexicon();
const table = loadVectorTable();
const space = buildSpace(table, SPACE);
const learned = semcorContexts(space, readSemcor());
const overrides = loadOverrides();
const rawGroups = new Map(); // before hand fixes, to check them

const shards = Array.from({ length: SHARD_COUNT }, () => ({}));
let headwords = 0, readings = 0;
const lemmas = new Set([...lex.wn.index.keys()].map((k) => k.split("|")[0]));
for (const lemma of lemmas) {
  if (!/^[a-z][a-z'-]*$/.test(lemma) || lex.info(lemma).offensive) continue;
  const entry = [];
  for (const pos of ["v", "n", "a", "r"]) {
    if (!lex.wn.index.has(`${lemma}|${pos}`)) continue;
    const f = lex.features(lemma, pos);
    if (f.zipf < MIN_HEADWORD_ZIPF) continue;
    const raw = groupsFor(lex, lemma, pos);
    rawGroups.set(`${lemma}|${pos}`, raw);
    const groups = applyOverride(raw, overrides.get(`${lemma}|${pos}`));
    if (!groups) continue;
    // Order readings by how often each part of speech was actually used.
    const tags = lex.wn.index.get(`${lemma}|${pos}`).reduce((sum, k) => sum + (lex.wn.tagCount.get(`${lemma}|${k}`) || 0), 0);
    // Meanings, so the extension can follow the sentence (src/senses.js).
    const meanings = senseData(lex, table, learned, lemma, pos, groups);
    entry.push({ weight: tags + f.zipf, reading: { pos, zipf: Math.round(f.zipf * 10) / 10, ...groups, ...meanings } });
  }
  if (!entry.length) continue;
  shards[shardOf(lemma)][lemma] = entry.sort((a, b) => b.weight - a.weight).map((e) => e.reading);
  headwords++;
  readings += entry.length;
}

rmSync(`${OUT}/index`, { recursive: true, force: true });
mkdirSync(`${OUT}/index`, { recursive: true });
let bytes = 0;
shards.forEach((shard, i) => {
  const json = JSON.stringify(shard);
  bytes += json.length;
  writeFileSync(`${OUT}/index/${i.toString(16).padStart(2, "0")}.json`, json);
});
writeFileSync(`${OUT}/context-words.txt`, space.words.join("\n"));
writeFileSync(`${OUT}/context-vectors.bin`, space.data);
writeFileSync(`${OUT}/meta.json`, `${JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  contextSpace: { words: space.words.length, dims: space.dims },
  headwords,
  readings,
  sources: {
    "WordNet 3.1": "npm wordnet-db@3.1.14 — WordNet License (Princeton University)",
    ...Object.fromEntries(SOURCES.map((s) => [s.name, `${s.license} — sha256 ${hashes[s.file]}`])),
    [VECTORS.name]: `${VECTORS.license} — sha256 of trimmed vectors ${vectorHash}`,
    [SEMCOR.name]: `${SEMCOR.license} — sha256 ${semcorHash}`
  }
}, null, 2)}\n`);
for (const warning of staleOverrides(overrides, (key) => rawGroups.get(key))) console.warn(`overrides.txt ${warning}`);
console.log(`${headwords} headwords, ${readings} readings, ${(bytes / 1e6).toFixed(1)} MB across ${SHARD_COUNT} shards`);
