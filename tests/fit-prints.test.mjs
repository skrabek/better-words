// lookup() with fit fingerprints (the sentence model, distilled into the
// index), using stand-in fingerprints (the real ones are measured by
// scripts/evaluate-context.mjs --tune).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup } from "../src/lookup.js";
import { SENSE_SETTINGS, encodeVector } from "../src/senses.js";
import { shardOf } from "../src/shared.js";
import { loaders as baseLoaders } from "../scripts/lib/node-loaders.mjs";

const context = { before: "The kitchen was ", after: " with morning sunlight." };
const shown = (result) => result.readings[0].groups.flatMap((g) => g.words);
const { dims } = await baseLoaders.loadSpace();
// A projection onto the first few context dimensions.
const K = 8;
const basis = new Float32Array(K * dims);
for (let i = 0; i < K; i++) basis[i * dims + i] = 1;
// No direction, just a constant: the same score in every sentence.
const flat = (score) => [encodeVector(new Int8Array(K)), 1, score];

// The real index, with fingerprints added to "bright" (adjective).
function withPrints(fits) {
  return {
    ...baseLoaders,
    loadFitBasis: async () => basis,
    loadShard: async (id) => {
      const shard = await baseLoaders.loadShard(id);
      if (id !== shardOf("bright")) return shard;
      return { ...shard, bright: shard.bright.map((r) => (r.pos === "a" ? { ...r, fits: fits(r) } : r)) };
    }
  };
}

test("suggestions whose fingerprint scores below the cutoff are left out", async () => {
  const plain = await lookup("bright", context, withPrints(() => ({})));
  const result = await lookup("bright", context, withPrints(() => ({ sunny: flat(SENSE_SETTINGS.fitDrop - 1), shiny: flat(SENSE_SETTINGS.fitDrop + 1) })));
  assert.ok(shown(plain).includes("sunny"));
  assert.ok(!shown(result).includes("sunny"));
  assert.ok(shown(result).includes("shiny"));
  assert.equal(result.sentenceModel, undefined);
});

test("the best-fitting suggestion is kept even when every fingerprint is low", async () => {
  const result = await lookup("bright", context, withPrints((r) => Object.fromEntries(Object.keys(r.tags).map((w, i) => [w, flat(SENSE_SETTINGS.fitDrop - 10 - i)]))));
  assert.ok(result.readings[0].groups.length > 0);
});

test("fingerprints need a sentence and the projection", async () => {
  const fits = () => ({ sunny: flat(SENSE_SETTINGS.fitDrop - 1) });
  assert.ok(shown(await lookup("bright", {}, withPrints(fits))).includes("sunny"));
  assert.ok(shown(await lookup("bright", context, { ...withPrints(fits), loadFitBasis: async () => null })).includes("sunny"));
});
