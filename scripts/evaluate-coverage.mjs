// How often does a real word get suggestions? Runs every noun, verb,
// adjective and adverb in the Universal Dependencies English Web Treebank
// (about 16,000 sentences of reviews, emails, blogs and Q&A) through
// lookup() with its sentence, and reports what share comes back empty —
// overall, by part of speech and by how common the word is — plus the most
// frequent words with nothing to offer.
//
// Usage: node scripts/evaluate-coverage.mjs [--top 40]
import { TREEBANK, readTreebank } from "./lib/treebank.mjs";
import { lookup } from "../src/lookup.js";
import { CONTEXT_CHARS, TAG_TO_POS } from "../src/tagger.js";
import { loaders } from "./lib/node-loaders.mjs";
import { lemmaCandidates } from "../src/morph.js";
import { shardOf } from "../src/shared.js";

const TOP = Number(process.argv[process.argv.indexOf("--top") + 1]) || 40;
const totals = new Map(); // bucket -> { n, found }
const missing = new Map(); // "word|pos" -> count
const add = (bucket, ok) => {
  const t = totals.get(bucket) || { n: 0, found: 0 };
  t.n++;
  t.found += ok;
  totals.set(bucket, t);
};

const cache = new Map();
async function zipfOf(word) {
  let best = -1;
  for (const c of lemmaCandidates(word)) for (const r of (await loaders.loadShard(shardOf(c.lemma)))[c.lemma] || []) best = Math.max(best, r.zipf);
  return best < 0 ? "not indexed" : Math.min(6, Math.floor(best));
}
let tokens = 0;
for (const split of TREEBANK) {
  for (const { words, tags } of readTreebank(split.file)) {
    for (let i = 0; i < words.length; i++) {
      const pos = TAG_TO_POS[tags[i]];
      if (!pos || tags[i] === "PROPN" || !/^[a-z][a-z'-]*$/i.test(words[i])) continue;
      tokens++;
      const before = words.slice(0, i).join(" ").slice(-CONTEXT_CHARS), after = words.slice(i + 1).join(" ").slice(0, 60);
      const result = await lookup(words[i], { before, after }, loaders);
      const ok = Boolean(result.readings?.length);
      add("all", ok);
      add(`pos ${pos}`, ok);
      // Frequency band (Zipf) of the word, from the index's own readings.
      const key = words[i].toLowerCase();
      if (!cache.has(key)) cache.set(key, await zipfOf(key));
      add(`zipf ${cache.get(key)}`, ok);
      if (!ok) missing.set(`${key}|${pos}`, (missing.get(`${key}|${pos}`) || 0) + 1);
    }
  }
}

const pct = (t) => `${((100 * t.found) / t.n).toFixed(1)}%`.padStart(6);
console.log(`${tokens} nouns, verbs, adjectives and adverbs (proper nouns excluded)\n`);
for (const [bucket, t] of [...totals].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`${bucket.padEnd(16)} ${pct(t)} get suggestions  (${t.n} words)`);
console.log(`\nMost frequent words with no suggestions (word, part of speech the treebank gives, count):`);
console.log([...missing].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, n]) => `${k.replace("|", " ")} ${n}`).join(", "));
