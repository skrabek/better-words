// Suggestion quality of the shipped index, judged against the hand-labelled
// gold set (scripts/data/gold.txt). Details: `npm run evaluate`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadGold, judge } from "../scripts/lib/gold.mjs";
import { arrangeGroups } from "../src/lookup.js";
import { shardOf } from "../src/shared.js";

const shard = (lemma) => JSON.parse(readFileSync(new URL(`../data/index/${shardOf(lemma).toString(16).padStart(2, "0")}.json`, import.meta.url), "utf8"));
const gold = loadGold(new URL("../scripts/data/gold.txt", import.meta.url));

function score() {
  let credit = 0, judged = 0, bad = 0;
  const unjudged = [];
  for (const [key, labels] of gold) {
    const [lemma, pos] = key.split("|");
    const reading = shard(lemma)[lemma]?.find((r) => r.pos === pos);
    if (!reading) continue;
    const shown = Object.fromEntries(arrangeGroups(reading).map((g) => [g.key, g.words]));
    for (const r of Object.values(judge(shown, labels))) {
      credit += r.credit;
      judged += r.judged;
      bad += r.bad;
      unjudged.push(...r.unjudged.map((w) => `${key} ${w}`));
    }
  }
  return { precision: credit / judged, badPerWord: bad / gold.size, unjudged };
}

test("the gold set covers everything the index shows for its words", () => {
  const { unjudged } = score();
  assert.deepEqual(unjudged, [], "judge these in scripts/data/gold.txt (see `node scripts/gold-pool.mjs`)");
});

test("suggestions stay accurate", () => {
  const { precision, badPerWord } = score();
  assert.ok(precision >= 0.9, `precision ${(precision * 100).toFixed(1)}% fell below 90%`);
  assert.ok(badPerWord <= 1.2, `${badPerWord.toFixed(2)} wrong words per headword (limit 1.2)`);
});
