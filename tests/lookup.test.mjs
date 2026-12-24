// Runtime lookup against the real built index (run `npm run build-data` first).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup as lookupWith, normalizeSelection } from "../src/lookup.js";
import { loaders } from "../scripts/lib/node-loaders.mjs";

// The word-rule path (no tagger, no meanings); tagger.test.mjs and
// senses.test.mjs cover the rest.
const lookup = (text, context) => lookupWith(text, context, { loadShard: loaders.loadShard });
const group = (result, key, reading = 0) => result.readings[reading].groups.find((g) => g.keys.includes(key))?.words || [];

test("selections are cleaned to a word or short phrase", () => {
  assert.deepEqual(normalizeSelection("  “Huge,”  "), { word: "huge", original: "Huge", core: "Huge", suffix: "" });
  assert.deepEqual(normalizeSelection("company's"), { word: "company", original: "company's", core: "company", suffix: "'s" });
  assert.deepEqual(normalizeSelection("dogs’"), { word: "dogs", original: "dogs’", core: "dogs", suffix: "’" });
  assert.deepEqual(normalizeSelection(" Gave up, "), { word: "gave up", original: "Gave up", core: "Gave up", suffix: "" });
  assert.match(normalizeSelection("Let's").error, /No alternatives for “Let's”/);
  assert.ok(normalizeSelection("far too many words here").error);
  assert.ok(normalizeSelection("  123 ").error);
  assert.ok(normalizeSelection("").error);
});

test("a plain word gets grouped suggestions", async () => {
  const result = await lookup("big", {});
  assert.equal(result.readings[0].pos, "a");
  assert.ok(group(result, "closest").includes("large"));
  assert.ok(group(result, "stronger").includes("huge"));
});

test("suggestions are inflected to match the selected form", async () => {
  const running = await lookup("walking", { before: "I was" });
  assert.equal(running.readings[0].pos, "v");
  assert.ok(running.readings[0].groups.flatMap((g) => g.words).every((w) => w.endsWith("ing") || w.includes("ing ")), "every verb suggestion ends in -ing");

  const bigger = await lookup("bigger", {});
  assert.ok(group(bigger, "closest").includes("larger"));

  const problems = await lookup("problems", {});
  assert.ok(group(problems, "closest").some((w) => w.endsWith("s")));
});

test("capitalization of the selection is preserved", async () => {
  const result = await lookup("Big", {});
  assert.ok(group(result, "closest").includes("Large"));
  const shout = await lookup("BIG", {});
  assert.ok(group(shout, "closest").includes("LARGE"));
});

test("context picks the right part of speech", async () => {
  const asVerb = await lookup("walk", { before: "I want to" });
  assert.equal(asVerb.readings[0].pos, "v");
  const asNoun = await lookup("walk", { before: "we took a" });
  assert.equal(asNoun.readings[0].pos, "n");
});

test("irregular forms resolve to their lemma", async () => {
  const went = await lookup("went", {});
  assert.equal(went.readings[0].lemma, "go");
  assert.equal(went.readings[0].form, "past");
});

test("unknown words report no suggestions rather than failing", async () => {
  const result = await lookup("qwzxv", {});
  assert.match(result.error, /No suggestions/);
});

test("intent groups do what they say for well-known cases", async () => {
  assert.ok(group(await lookup("utilize", {}), "simpler").includes("use"));
  assert.ok(group(await lookup("buy", {}), "closest").includes("purchase")); // top matches keep their place over intents
  assert.ok(group(await lookup("purchase", { before: "to" }), "casual").includes("buy"));
  assert.ok(group(await lookup("terrible", {}), "softer").includes("bad"));
  assert.ok(group(await lookup("walk", { before: "to" }), "softer").includes("stroll"));
});

test("each word appears only once, in its most specific group", async () => {
  for (const word of ["big", "happy", "terrible", "walk", "problem", "purchase", "utilize", "nice", "say"]) {
    for (const { groups } of (await lookup(word, {})).readings) {
      const all = groups.flatMap((g) => g.words);
      assert.equal(new Set(all).size, all.length, `${word} repeats a word`);
    }
  }
  // "use" is both simpler and more casual than "utilize": one row, both labels.
  const merged = (await lookup("utilize", {})).readings[0].groups.find((g) => g.keys.includes("casual"));
  assert.deepEqual(merged.keys, ["simpler", "casual"]);
  assert.equal(merged.label, "Simpler · More casual");
});

test("phrases are looked up and re-inflected", async () => {
  const gaveUp = await lookup("gave up", { before: "She" });
  assert.equal(gaveUp.readings[0].lemma, "give up");
  assert.ok(group(gaveUp, "closest").includes("quit") || group(gaveUp, "closest").includes("abandoned"));
  const looking = await lookup("looking into", {});
  assert.ok(looking.readings[0].groups.flatMap((g) => g.words).includes("investigating"));
  assert.ok(group(await lookup("point of view", {}), "closest").includes("viewpoint"));
});
