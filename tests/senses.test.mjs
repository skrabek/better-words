// Meaning in context (src/senses.js) against the built index. Overall
// quality is measured by scripts/evaluate-context.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lookup } from "../src/lookup.js";
import { applySenses, contextVector, makeSpace } from "../src/senses.js";
import { loaders } from "../scripts/lib/node-loaders.mjs";

const words = async (before, word, after, options) => (await lookup(word, { before, after }, loaders, options)).readings[0].groups.flatMap((g) => g.words);

test("the sentence decides which meaning's suggestions stay", async () => {
  const student = await words("She is a", "bright", " student who learns quickly.");
  assert.ok(student.includes("smart") && !student.includes("dazzling"));
  const kitchen = await words("The kitchen was", "bright", " with morning sunlight.");
  assert.ok(kitchen.includes("dazzling") && !kitchen.includes("smart"));

  assert.ok((await words("This curry is too", "hot", " for me.")).includes("spicy"));
  assert.ok(!(await words("It was a", "hot", " summer day.")).includes("spicy"));

  const soil = await words("The soil is", "rich", " and good for farming.");
  assert.ok(soil.includes("fertile") && !soil.includes("wealthy"));
  const family = await words("His family became", "rich", " after selling the company.");
  assert.ok(family.includes("wealthy") && !family.includes("fertile"));

  assert.ok(!(await words("She joined the political", "party", " at twenty.")).includes("wedding"));
  assert.ok(!(await words("The company had to", "fire", " ten employees.")).includes("ignite"));
});

test("without a sentence, or with meanings off, nothing is dropped", async () => {
  const all = (await lookup("rich", {}, loaders)).readings[0].groups.flatMap((g) => g.words);
  assert.ok(all.includes("fertile") && all.includes("wealthy"));
  const off = await words("The soil is", "rich", " and good for farming.", { senses: false });
  assert.ok(off.includes("wealthy"));
});

test("the context vocabulary loads the same with Windows line endings", async () => {
  // A CRLF checkout of data/context-words.txt once switched meaning-picking off.
  const text = readFileSync(new URL("../data/context-words.txt", import.meta.url), "utf8");
  const vectors = readFileSync(new URL("../data/context-vectors.bin", import.meta.url));
  const crlf = makeSpace(text.replace(/\n/g, "\r\n"), vectors.buffer.slice(vectors.byteOffset, vectors.byteOffset + vectors.byteLength));
  const space = await loaders.loadSpace();
  assert.equal(crlf.dims, space.dims);
  assert.equal(crlf.index.get("kitchen"), space.index.get("kitchen"));
  assert.ok(contextVector(crlf, ["The", "kitchen", "was"], ["with", "morning", "sunlight"], "bright"));
});

test("unlikely meanings are dropped and the likely one comes first", () => {
  const tags = { spicy: 0b10, warm: 0b01 };
  assert.deepEqual(applySenses(["warm", "spicy", "fiery"], tags, [0.95, 0.05]), ["warm", "fiery"]);
  assert.deepEqual(applySenses(["warm", "spicy", "fiery"], tags, [0.3, 0.7]), ["spicy", "fiery", "warm"]);
});

test("function words get a clear message instead of odd suggestions", async () => {
  for (const [before, word, after] of [["I", "can", " go tomorrow."], ["She", "will", " arrive soon."], ["I saw", "the", " dog."]]) {
    const result = await lookup(word, { before, after }, loaders);
    assert.match(result.error, /function word/);
  }
  assert.equal((await lookup("can", { before: "Open the", after: " of beans." }, loaders)).readings[0].pos, "n");
});
