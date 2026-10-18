// The private usage log (src/usage-log.js) against an in-memory stand-in
// for chrome.storage.local.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = {};
globalThis.chrome = {
  storage: {
    local: {
      get: async (key) => ({ [key]: structuredClone(store[key]) }),
      set: async (values) => { Object.assign(store, structuredClone(values)); },
      remove: async (key) => { delete store[key]; }
    }
  }
};
const log = await import("../src/usage-log.js");
const result = { original: "big", readings: [{ lemma: "big", pos: "a", groups: [{ keys: ["closest"], words: ["large", "great"] }] }] };

beforeEach(async () => { for (const k of Object.keys(store)) delete store[k]; });

test("nothing is recorded unless logging is turned on", async () => {
  assert.equal(await log.logLookup({ text: "big", source: "page" }, result), null);
  assert.deepEqual(await log.getEntries(), []);
});

test("a lookup and what happened next are recorded together", async () => {
  await log.setLogging(true);
  const id = await log.logLookup({ text: "big", before: "a", after: "dog", source: "page" }, result);
  await log.logOutcome(id, { action: "replace", word: "large", group: "closest", reading: "big|a" });
  const [entry] = await log.getEntries();
  assert.equal(entry.text, "big");
  assert.equal(entry.before, "a");
  assert.deepEqual(entry.shown, { closest: ["large", "great"] });
  assert.equal(entry.outcome.action, "replace");
  assert.equal(entry.outcome.word, "large");
  assert.equal("url" in entry, false, "no page addresses are kept");
});

test("only the first outcome counts, and clearing empties the log", async () => {
  await log.setLogging(true);
  const id = await log.logLookup({ text: "big", source: "page" }, result);
  await log.logOutcome(id, { action: "copy", word: "great" });
  await log.logOutcome(id, { action: "closed" });
  assert.equal((await log.getEntries())[0].outcome.action, "copy");
  await log.clearEntries();
  assert.deepEqual(await log.getEntries(), []);
});

test("the log keeps only the most recent entries", async () => {
  await log.setLogging(true);
  store["usageLog.entries"] = Array.from({ length: log.MAX_ENTRIES }, (_, i) => ({ id: String(i) }));
  await log.logLookup({ text: "big", source: "page" }, result);
  const entries = await log.getEntries();
  assert.equal(entries.length, log.MAX_ENTRIES);
  assert.equal(entries.at(-1).text, "big");
  assert.equal(entries[0].id, "1");
});
