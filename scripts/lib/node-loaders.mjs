// lookup() loaders that read the built data/ folder from disk, for tests
// and scripts (the extension fetches the same files).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { makeSpace } from "../../src/senses.js";

// BW_DATA reads a test build instead of data/ (see scripts/build-data.mjs).
const DATA = process.env.BW_DATA ? pathToFileURL(resolve(process.env.BW_DATA) + "/") : new URL("../../data/", import.meta.url);
const shards = new Map();
let tagger, space, fitBasis;

export const loaders = {
  loadShard: async (id) => {
    if (!shards.has(id)) shards.set(id, JSON.parse(readFileSync(new URL(`index/${id.toString(16).padStart(2, "0")}.json`, DATA), "utf8")));
    return shards.get(id);
  },
  loadTagger: async () => (tagger ??= JSON.parse(readFileSync(new URL("tagger.json", DATA), "utf8"))),
  loadSpace: async () => (space ??= makeSpace(readFileSync(new URL("context-words.txt", DATA), "utf8"), readFileSync(new URL("context-vectors.bin", DATA)).buffer.slice(0))),
  loadFitBasis: async () => (fitBasis ??= existsSync(new URL("fit-basis.bin", DATA)) ? new Float32Array(readFileSync(new URL("fit-basis.bin", DATA)).buffer.slice(0)) : null)
};
