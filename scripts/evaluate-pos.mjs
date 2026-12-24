// Measures how often the popover opens on the right part of speech, using
// the treebank's held-out test sentences: for every noun, verb, adjective
// or adverb that our index lists under more than one part of speech, does
// the first reading match the treebank's tag?
//
// Usage: node scripts/evaluate-pos.mjs            compare no context / word rules / tagger
//        node scripts/evaluate-pos.mjs --search   also try other tagger weights
//        add --lm to include the sentence model (--search then tries its
//        reading weight), and --split dev to use the dev sentences (for
//        tuning) instead of the test sentences
import { TREEBANK, readTreebank } from "./lib/treebank.mjs";
import { lookup, TAGGER_WEIGHT } from "../src/lookup.js";
import { TAG_TO_POS, CONTEXT_CHARS } from "../src/tagger.js";
import { loaders } from "./lib/node-loaders.mjs";
import { LM_SETTINGS, modelJudge } from "./lib/sentence-model.mjs";

const { loadShard, loadTagger } = loaders;
const lm = process.argv.includes("--lm") ? await import("./lib/node-lm.mjs") : null;
const split = process.argv.includes("--split") ? process.argv[process.argv.indexOf("--split") + 1] : "test";

const cases = [];
for (const { words, tags } of readTreebank(TREEBANK.find((t) => t.split === split).file)) {
  for (let i = 0; i < words.length; i++) {
    const want = ["NOUN", "VERB", "ADJ", "ADV"].includes(tags[i]) && TAG_TO_POS[tags[i]];
    if (!want || !/^[a-z]+$/i.test(words[i])) continue;
    const plain = await lookup(words[i], {}, { loadShard });
    if (plain.error || new Set(plain.readings.map((r) => r.pos)).size < 2) continue;
    if (!plain.readings.some((r) => r.pos === want)) continue; // we can't be right, whatever we pick
    cases.push({ word: words[i], want, before: words.slice(0, i).join(" ").slice(-CONTEXT_CHARS), after: words.slice(i + 1).join(" ").slice(0, 60) });
  }
}

async function run(label, options) {
  let right = 0;
  const wrong = new Map();
  for (const c of cases) {
    const context = options.context ? { before: c.before, after: c.after } : {};
    const result = options.lmWeight !== undefined
      ? await lookup(c.word, context, { ...loaders, judge: modelJudge(lm.scoreFit, { ...LM_SETTINGS, readingWeight: options.lmWeight }) }, { taggerWeight: options.weight })
      : await lookup(c.word, context, { loadShard, loadTagger: options.tagger ? loadTagger : undefined }, { taggerWeight: options.weight, senses: false });
    const got = result.readings?.[0].pos ?? "none"; // "none": taken for a function word
    if (got === c.want) right++;
    else wrong.set(`${c.want}→${got}`, (wrong.get(`${c.want}→${got}`) || 0) + 1);
  }
  const top = [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(", ");
  console.log(`${label.padEnd(26)} ${((100 * right) / cases.length).toFixed(1)}%   most common misses: ${top}`);
  return right / cases.length;
}

console.log(`${cases.length} ambiguous words in the treebank's ${split} sentences\n`);
await run("No context (most common)", {});
await run("Neighbouring-word rules", { context: true });
await run(`Tagger (weight ${TAGGER_WEIGHT})`, { context: true, tagger: true, weight: TAGGER_WEIGHT });
if (lm) await run(`+ sentence model (${LM_SETTINGS.readingWeight})`, { context: true, tagger: true, weight: TAGGER_WEIGHT, lmWeight: LM_SETTINGS.readingWeight });
if (process.argv.includes("--search")) {
  if (lm) for (const lmWeight of [0, 0.25, 0.5, 1, 1.5, 2, 3]) await run(`  model weight ${lmWeight}`, { context: true, tagger: true, weight: TAGGER_WEIGHT, lmWeight });
  else for (const weight of [2, 4, 6, 8, 12, 20]) await run(`  weight ${weight}`, { context: true, tagger: true, weight });
}
lm?.saveCache();
