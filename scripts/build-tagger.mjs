// Trains the part-of-speech tagger (src/tagger.js) on the Universal
// Dependencies English Web Treebank and writes data/tagger.json.
//
// Usage: npm run build-tagger   (downloads the treebank into data-src/ once)
import { writeFileSync } from "node:fs";
import { ensureSources } from "./lib/lexicon.mjs";
import { TREEBANK, readTreebank } from "./lib/treebank.mjs";
import { loadWordNet } from "./lib/wordnet.mjs";
import { features, best, tagScores, TAGS } from "../src/tagger.js";

const ITERATIONS = 6;
const PRUNE_BELOW = 1; // averaged weights smaller than this barely change a decision
const TAGDICT_MIN_COUNT = 20;
const TAGDICT_MIN_SHARE = 0.99;

// Words that also have a dictionary meaning ("can" of beans, a "will")
// must be read from context, so they never get a fixed tag.
const openClass = new Set([...loadWordNet().index.keys()].map((k) => k.split("|")[0]));

function makeTagdict(sentences) {
  const counts = new Map();
  for (const { words, tags } of sentences) words.forEach((w, i) => {
    const k = w.toLowerCase();
    if (!counts.has(k)) counts.set(k, {});
    counts.get(k)[tags[i]] = (counts.get(k)[tags[i]] || 0) + 1;
  });
  const dict = {};
  for (const [word, byTag] of counts) {
    const total = Object.values(byTag).reduce((a, b) => a + b, 0);
    const tag = best(byTag);
    // Only closed-class-like words: open-class ones are the ones we need to tag.
    if (total >= TAGDICT_MIN_COUNT && byTag[tag] / total >= TAGDICT_MIN_SHARE && !openClass.has(word)) dict[word] = tag;
  }
  return dict;
}

function train(sentences, tagdict) {
  const weights = new Map(); // feature -> Map(tag -> w)
  const totals = new Map(); // "f\ttag" -> accumulated
  const stamps = new Map();
  let clock = 0;
  const update = (f, tag, delta) => {
    if (!weights.has(f)) weights.set(f, new Map());
    const row = weights.get(f);
    const key = `${f}\t${tag}`;
    const w = row.get(tag) || 0;
    totals.set(key, (totals.get(key) || 0) + (clock - (stamps.get(key) || 0)) * w);
    stamps.set(key, clock);
    row.set(tag, w + delta);
  };
  const order = sentences.map((_, i) => i);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let it = 0; it < ITERATIONS; it++) {
    let correct = 0, total = 0;
    for (const i of order) {
      const { words, tags } = sentences[i];
      let prev = "<s>", prev2 = "<s>";
      words.forEach((word, j) => {
        let guess = tagdict[word.toLowerCase()];
        if (!guess) {
          const feats = features(words, j, prev, prev2);
          const scores = {};
          for (const f of feats) {
            const row = weights.get(f);
            if (row) for (const [tag, w] of row) scores[tag] = (scores[tag] || 0) + w;
          }
          guess = best(scores);
          clock++;
          if (guess !== tags[j]) for (const f of feats) { update(f, tags[j], 1); update(f, guess, -1); }
        }
        correct += guess === tags[j];
        total++;
        prev2 = prev;
        prev = tags[j]; // teacher forcing: train on gold history
      });
    }
    for (let k = order.length - 1; k > 0; k--) { const r = Math.floor(random() * (k + 1)); [order[k], order[r]] = [order[r], order[k]]; }
    console.log(`  iteration ${it + 1}: ${((100 * correct) / total).toFixed(2)}% on training data`);
  }
  // Average, prune, round.
  const out = {};
  let kept = 0;
  for (const [f, row] of weights) {
    for (const [tag, w] of row) {
      const key = `${f}\t${tag}`;
      const avg = ((totals.get(key) || 0) + (clock - (stamps.get(key) || 0)) * w) / clock;
      if (Math.abs(avg) < PRUNE_BELOW) continue;
      (out[f] ||= []).push(TAGS.indexOf(tag), Math.round(avg * 10) / 10);
      kept++;
    }
  }
  console.log(`  ${kept} weights kept`);
  return out;
}

function accuracy(model, sentences) {
  let correct = 0, total = 0, open = 0, openCorrect = 0;
  for (const { words, tags } of sentences) {
    tagScores(model, words).forEach((scores, i) => {
      const ok = best(scores) === tags[i];
      correct += ok;
      total++;
      if (["NOUN", "VERB", "ADJ", "ADV"].includes(tags[i])) { open++; openCorrect += ok; }
    });
  }
  return { all: correct / total, open: openCorrect / open };
}

// Picks the softmax temperature that best predicts the dev tags.
function calibrate(model, sentences) {
  let bestT = 1, bestLL = -Infinity;
  for (const t of [1, 2, 3, 4, 6, 8, 12]) {
    let ll = 0;
    for (const { words, tags } of sentences) {
      tagScores(model, words).forEach((scores, i) => {
        const max = Math.max(...Object.values(scores), 0);
        const z = TAGS.reduce((s, tag) => s + Math.exp(((scores[tag] ?? 0) - max) / t), 0);
        ll += ((scores[tags[i]] ?? 0) - max) / t - Math.log(z);
      });
    }
    if (ll > bestLL) { bestLL = ll; bestT = t; }
  }
  return bestT;
}

const hashes = await ensureSources(TREEBANK);
const [trainSet, devSet, testSet] = TREEBANK.map((t) => readTreebank(t.file));
console.log(`training on ${trainSet.length} sentences…`);
const tagdict = makeTagdict(trainSet);
const model = { temperature: 1, tagdict, weights: train(trainSet, tagdict) };
model.temperature = calibrate(model, devSet);
const acc = accuracy(model, testSet);
const json = JSON.stringify(model);
writeFileSync("data/tagger.json", json);
writeFileSync("data/tagger-meta.json", `${JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  testAccuracy: Number(acc.all.toFixed(4)),
  testAccuracyOpenClass: Number(acc.open.toFixed(4)),
  temperature: model.temperature,
  sources: Object.fromEntries(TREEBANK.map((t) => [t.name, `${t.license} — sha256 ${hashes[t.file]}`]))
}, null, 2)}\n`);
console.log(`test accuracy ${(acc.all * 100).toFixed(2)}% (nouns/verbs/adjectives/adverbs ${(acc.open * 100).toFixed(2)}%), temperature ${model.temperature}, ${(json.length / 1e6).toFixed(2)} MB`);
