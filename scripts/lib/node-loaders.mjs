// lookup() loaders that read the built data/ folder from disk, for tests
// and scripts (the extension fetches the same files).
import { readFileSync } from "node:fs";
import { makeSpace } from "../../src/senses.js";

const DATA = new URL("../../data/", import.meta.url);
const shards = new Map();
let tagger, space;

export const loaders = {
  loadShard: async (id) => {
    if (!shards.has(id)) shards.set(id, JSON.parse(readFileSync(new URL(`index/${id.toString(16).padStart(2, "0")}.json`, DATA), "utf8")));
    return shards.get(id);
  },
  loadTagger: async () => (tagger ??= JSON.parse(readFileSync(new URL("tagger.json", DATA), "utf8"))),
  loadSpace: async () => (space ??= makeSpace(readFileSync(new URL("context-words.txt", DATA), "utf8"), readFileSync(new URL("context-vectors.bin", DATA)).buffer.slice(0)))
};
