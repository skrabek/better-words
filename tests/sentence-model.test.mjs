// lookup() with the sentence model as its judge (build-time scripts only),
// using a stand-in for the model (the real one is measured by
// scripts/evaluate-context.mjs --lm).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup } from "../src/lookup.js";
import { LM_SETTINGS, modelJudge } from "../scripts/lib/sentence-model.mjs";
import { loaders } from "../scripts/lib/node-loaders.mjs";

const context = { before: "The kitchen was ", after: " with morning sunlight." };
const shown = (result) => result.readings[0].groups.flatMap((g) => g.words);
const noPrints = { ...loaders, loadFitBasis: async () => null };

test("suggestions the model scores below the cutoff are left out", async () => {
  const plain = await lookup("bright", context, noPrints);
  const asked = [];
  const scoreFit = async ({ candidates, word }) => {
    asked.push(word, ...candidates);
    return Object.fromEntries(candidates.map((c) => [c, c === "sunny" ? LM_SETTINGS.drop - 1 : -2]));
  };
  const result = await lookup("bright", context, { ...loaders, judge: modelJudge(scoreFit) });
  assert.equal(asked[0], "bright");
  assert.ok(shown(plain).includes("sunny"));
  assert.ok(!shown(result).includes("sunny"));
});

test("inflected selections are scored in their inflected form", async () => {
  let candidates = [];
  await lookup("shouted", { before: "She ", after: " at the dog." }, { ...loaders, judge: modelJudge(async (r) => ((candidates = r.candidates), {})) });
  assert.ok(candidates.includes("yelled"), candidates.join(", "));
});

test("without context, or when the model fails, lookups go ahead without it", async () => {
  const plain = await lookup("bright", context, noPrints);
  const failing = await lookup("bright", context, { ...noPrints, judge: modelJudge(async () => { throw new Error("no model"); }) });
  const silent = await lookup("bright", context, { ...noPrints, judge: modelJudge(async () => null) });
  assert.deepEqual(failing, plain);
  assert.deepEqual(silent, plain);
  let called = false;
  await lookup("bright", {}, { ...loaders, judge: modelJudge(async () => ((called = true), {})) });
  assert.equal(called, false);
});
