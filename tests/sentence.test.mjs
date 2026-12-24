// Lookups that read the sentence the way the extension does (tagger,
// meanings, fit fingerprints): word forms, possessives, names and phrasal
// verbs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup } from "../src/lookup.js";
import { loaders } from "../scripts/lib/node-loaders.mjs";

const look = (before, word, after) => lookup(word, { before, after }, loaders);
const words = (result, reading = 0) => result.readings[reading].groups.flatMap((g) => g.words);

test("an -ed form after have or be gets participles", async () => {
  const passive = await look("The window was ", "smashed", " by the storm.");
  assert.equal(passive.readings[0].form, "pp");
  assert.ok(words(passive).includes("broken") && !words(passive).includes("broke"), words(passive).join(", "));
  const perfect = await look("She has already ", "said", " it many times.");
  assert.equal(perfect.readings[0].form, "pp");
  assert.ok(words(perfect).includes("spoken up"), words(perfect).join(", "));
  // ...but stays in the past tense after a subject, and an irregular past stays as written.
  assert.equal((await look("The storm ", "smashed", " the window.")).readings[0].form, "past");
  assert.equal((await look("He ", "took", " the money.")).readings[0].form, "past");
});

test("a possessive keeps its ending", async () => {
  const one = await look("The ", "dog's", " bowl was empty.");
  assert.ok(words(one).includes("puppy's"), words(one).join(", "));
  assert.ok(words(one).every((w) => w.endsWith("'s")));
  const many = await look("The ", "dogs’", " bowls were empty.");
  assert.ok(words(many).every((w) => w.endsWith("’")), words(many).join(", "));
  assert.match((await look("", "It's", " a lovely day.")).error, /No alternatives for “It's”/);
});

test("a name gets no alternatives, but a capitalized word in a heading or a longer name does", async () => {
  assert.match((await look("Yesterday I met ", "Bill", " at the station.")).error, /looks like a name/);
  assert.match((await look("", "Mark", " said hello to everyone.")).error, /looks like a name/);
  assert.ok((await look("I paid the ", "bill", " yesterday.")).readings);
  assert.ok((await look("These guys took ", "Customer", " Service 101 from a Neanderthal.")).readings);
  assert.ok((await look("The ", "Best", " Way to Run a Small Business")).readings);
});

test("comparatives and superlatives are real words", async () => {
  const best = await look("It was the ", "best", " day ever.");
  assert.ok(words(best).includes("greatest"));
  assert.ok(!words(best).some((w) => /^most (superb|excellent|outstanding)$|okayest/.test(w)), words(best).join(", "));
  const harder = await look("This is ", "harder", " than I thought.");
  assert.ok(!words(harder).includes("tryinger"), words(harder).join(", "));
});

test("a verb followed by its particle offers the phrasal verb first", async () => {
  const giveUp = await look("She had to ", "give", " up her seat.");
  assert.equal(giveUp.readings[0].lemma, "give up");
  assert.equal(giveUp.readings[0].phrase, "give up");
  assert.equal(giveUp.readings[0].extend, " up".length);
  assert.ok(words(giveUp).includes("quit"));
  // The verb alone is still there, without extending the replacement.
  const alone = giveUp.readings.find((r) => r.lemma === "give" && r.pos === "v");
  assert.ok(alone && !alone.extend);
  // A phrase with nothing to offer ("run for" → "run") doesn't take the
  // verb's place, or its fingerprints: "run for mayor" still drops "dash".
  const runFor = await look("She decided to ", "run", " for mayor next year.");
  assert.equal(runFor.readings[0].lemma, "run");
  assert.ok(words(runFor).includes("campaign") && !words(runFor).includes("dash"), words(runFor).join(", "));
  // Inflected, and not when the particle isn't right after it.
  assert.equal((await look("She ", "gave", " up her seat.")).readings[0].lemma, "give up");
  assert.notEqual((await look("She had to ", "give", " the seat up.")).readings[0].lemma, "give up");
});
