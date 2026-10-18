// The part-of-speech tagger and how lookup uses it (run `npm run build-tagger`
// and `npm run build-data` first). Overall accuracy is measured by
// scripts/evaluate-pos.mjs on the treebank's held-out sentences.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tokenize, posProbabilities, sentenceTokens } from "../src/tagger.js";
import { lookup } from "../src/lookup.js";
import { loaders } from "../scripts/lib/node-loaders.mjs";

const model = JSON.parse(readFileSync(new URL("../data/tagger.json", import.meta.url), "utf8"));
const posIn = async (before, word, after) => (await lookup(word, { before, after }, loaders)).readings[0].pos;

test("text is split the way the treebank splits it", () => {
  assert.deepEqual(tokenize("I don't think it's “fine”, really."), ["I", "do", "n't", "think", "it", "'s", "“", "fine", "”", ",", "really", "."]);
  assert.deepEqual(tokenize("a well-known e-mail"), ["a", "well-known", "e-mail"]);
});

test("no context, no guess", () => {
  assert.equal(posProbabilities(model, sentenceTokens("", "walk", "")), null);
  const p = posProbabilities(model, sentenceTokens("we took a", "walk", "in the park."));
  assert.ok(Math.abs(p.n + p.v + p.a + p.r - 1) < 0.2, "probabilities cover most of the mass");
  assert.ok(p.n > 0.8);
});

test("the sentence decides the part of speech", async () => {
  assert.equal(await posIn("Please", "book", " a table for two."), "v");
  assert.equal(await posIn("I read a", "book", " yesterday."), "n");
  assert.equal(await posIn("It was a long", "run", " of bad luck."), "n");
  assert.equal(await posIn("They", "run", " the company well."), "v");
  assert.equal(await posIn("We will", "fast", " for a day."), "v");
  assert.equal(await posIn("Please", "light", " the candle."), "v");
  assert.equal(await posIn("We are", "close", " friends."), "a");
});

test("only the current sentence counts", async () => {
  // "to" in the previous sentence mustn't make "walk" a verb.
  assert.equal(await posIn("I want to go. We took a", "walk", ""), "n");
});
