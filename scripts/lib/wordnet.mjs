// Minimal reader for WordNet's database files (WNDB format), from the
// `wordnet-db` npm package (WordNet 3.1). Build-time only.
//
// Only what the thesaurus needs: synsets with their lemmas and pointers,
// each lemma's senses in frequency order, and each sense's tag count (how
// often that sense occurred in WordNet's hand-tagged corpus).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const DICT = join(dirname(require.resolve("wordnet-db/package.json")), "dict");
const FILES = { n: "noun", v: "verb", a: "adj", r: "adv" };

/** WordNet marks adjective "satellites" as `s`; for lookups they're adjectives. */
export const posOf = (ssType) => (ssType === "s" ? "a" : ssType);

function lines(file) {
  return readFileSync(join(DICT, file), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("  "));
}

/**
 * @returns {{
 *   synsets: Map<string, { pos: string, lexFile: number, words: string[], ptrs: Array<{ sym: string, target: string }>, gloss: string }>,
 *   index: Map<string, string[]>,   // "lemma|pos" -> synset keys, most frequent sense first
 *   tagCount: Map<string, number>   // "lemma|synsetKey" -> tag count
 * }}
 * Synset keys are "pos:offset" so offsets from different files can't collide.
 */
export function loadWordNet() {
  const synsets = new Map();
  for (const [pos, name] of Object.entries(FILES)) {
    for (const line of lines(`data.${name}`)) {
      const [head, gloss = ""] = line.split(" | ");
      const f = head.trim().split(" ");
      const offset = f[0];
      const lexFile = parseInt(f[1], 10);
      const wCnt = parseInt(f[3], 16);
      const words = [];
      let i = 4;
      for (let w = 0; w < wCnt; w++, i += 2) words.push(f[i].replace(/\(.*\)$/, "").replace(/_/g, " "));
      const pCnt = parseInt(f[i], 10);
      i++;
      const ptrs = [];
      for (let p = 0; p < pCnt; p++, i += 4) {
        ptrs.push({ sym: f[i], target: `${posOf(f[i + 2])}:${f[i + 1]}`, source: parseInt(f[i + 3].slice(0, 2), 16), dest: parseInt(f[i + 3].slice(2), 16) });
      }
      synsets.set(`${pos}:${offset}`, { pos, lexFile, words, ptrs, gloss: gloss.trim() });
    }
  }

  const index = new Map();
  for (const [pos, name] of Object.entries(FILES)) {
    for (const line of lines(`index.${name}`)) {
      const f = line.trim().split(" ");
      const lemma = f[0].replace(/_/g, " ");
      const synsetCnt = parseInt(f[2], 10);
      const offsets = f.slice(f.length - synsetCnt);
      index.set(`${lemma}|${pos}`, offsets.map((o) => `${pos}:${o}`));
    }
  }

  const tagCount = new Map();
  const SS_TYPE = { 1: "n", 2: "v", 3: "a", 4: "r", 5: "a" };
  for (const line of lines("index.sense")) {
    const [key, offset, , count] = line.trim().split(" ");
    const pct = key.indexOf("%");
    const lemma = key.slice(0, pct).replace(/_/g, " ");
    const pos = SS_TYPE[key[pct + 1]];
    tagCount.set(`${lemma}|${pos}:${offset}`, parseInt(count, 10));
  }

  return { synsets, index, tagCount };
}
