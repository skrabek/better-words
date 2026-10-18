import { test } from "node:test";
import assert from "node:assert/strict";
import { lemmaCandidates, inflect, matchCase, countSyllables, allForms } from "../src/morph.js";

const has = (word, lemma, pos, form) =>
  lemmaCandidates(word).some((c) => c.lemma === lemma && c.pos === pos && c.form === form);

test("lemma candidates cover regular inflections", () => {
  assert.ok(has("running", "run", "v", "ing"));
  assert.ok(has("making", "make", "v", "ing"));
  assert.ok(has("studies", "study", "v", "3sg"));
  assert.ok(has("stopped", "stop", "v", "past"));
  assert.ok(has("boxes", "box", "n", "pl"));
  assert.ok(has("cities", "city", "n", "pl"));
  assert.ok(has("bigger", "big", "a", "cmp"));
  assert.ok(has("happiest", "happy", "a", "sup"));
  assert.ok(has("walk", "walk", "v", "base"));
});

test("lemma candidates cover irregular forms", () => {
  assert.ok(has("went", "go", "v", "past"));
  assert.ok(has("written", "write", "v", "pp"));
  assert.ok(has("children", "child", "n", "pl"));
  assert.ok(has("better", "good", "a", "cmp"));
  assert.ok(has("worst", "bad", "a", "sup"));
});

test("verbs inflect with the right spelling rules", () => {
  assert.equal(inflect("sprint", "v", "ing"), "sprinting");
  assert.equal(inflect("make", "v", "ing"), "making");
  assert.equal(inflect("run", "v", "ing"), "running");
  assert.equal(inflect("begin", "v", "ing"), "beginning");
  assert.equal(inflect("visit", "v", "ing"), "visiting");
  assert.equal(inflect("die", "v", "ing"), "dying");
  assert.equal(inflect("see", "v", "ing"), "seeing");
  assert.equal(inflect("try", "v", "3sg"), "tries");
  assert.equal(inflect("fix", "v", "3sg"), "fixes");
  assert.equal(inflect("stop", "v", "past"), "stopped");
  assert.equal(inflect("carry", "v", "past"), "carried");
  assert.equal(inflect("rain", "v", "past"), "rained");
  assert.equal(inflect("write", "v", "pp"), "written");
  assert.equal(inflect("write", "v", "past"), "wrote");
  assert.equal(inflect("look into", "v", "ing"), "looking into");
});

test("nouns and adjectives inflect", () => {
  assert.equal(inflect("child", "n", "pl"), "children");
  assert.equal(inflect("city", "n", "pl"), "cities");
  assert.equal(inflect("box", "n", "pl"), "boxes");
  assert.equal(inflect("credit card", "n", "pl"), "credit cards");
  assert.equal(inflect("big", "a", "cmp"), "bigger");
  assert.equal(inflect("happy", "a", "sup"), "happiest");
  assert.equal(inflect("large", "a", "cmp"), "larger");
  assert.equal(inflect("good", "a", "sup"), "best");
  assert.equal(inflect("enormous", "a", "cmp"), "more enormous");
});

test("case is matched to the original selection", () => {
  assert.equal(matchCase("Big", "huge"), "Huge");
  assert.equal(matchCase("BIG", "huge"), "HUGE");
  assert.equal(matchCase("big", "huge"), "huge");
  assert.equal(matchCase("I", "me"), "Me");
});

test("syllable counts are reasonable", () => {
  for (const [w, n] of [["use", 1], ["utilize", 3], ["big", 1], ["enormous", 3], ["simple", 2], ["make", 1], ["purchase", 2]]) {
    assert.equal(countSyllables(w), n, w);
  }
});

test("allForms lists every surface form of a lemma", () => {
  assert.deepEqual(allForms("go", "v").sort(), ["go", "goes", "going", "gone", "went"]);
  assert.deepEqual(allForms("city", "n").sort(), ["cities", "city"]);
});
