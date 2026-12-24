// The Universal Dependencies English Web Treebank: training data for the
// tagger (build-tagger.mjs) and test data for evaluate-pos.mjs.
import { readFileSync } from "node:fs";
import { SRC } from "./lexicon.mjs";

const UD = "https://raw.githubusercontent.com/UniversalDependencies/UD_English-EWT/r2.16";
export const TREEBANK = ["train", "dev", "test"].map((split) => ({
  split,
  file: `en_ewt-ud-${split}.conllu`,
  url: `${UD}/en_ewt-ud-${split}.conllu`,
  name: `UD English EWT 2.16 (${split})`,
  license: "CC BY-SA 4.0 (Universal Dependencies)"
}));

/** @returns {Array<{ words: string[], tags: string[] }>} */
export function readTreebank(file) {
  const sentences = [];
  let words = [], tags = [];
  for (const line of readFileSync(`${SRC}/${file}`, "utf8").split(/\r?\n/)) {
    if (!line.trim()) {
      if (words.length) sentences.push({ words, tags });
      words = [];
      tags = [];
      continue;
    }
    if (line.startsWith("#")) continue;
    const cols = line.split("\t");
    if (!/^\d+$/.test(cols[0])) continue; // multiword tokens ("don't") and empty nodes
    words.push(cols[1]);
    tags.push(cols[3] === "_" ? "X" : cols[3]);
  }
  if (words.length) sentences.push({ words, tags });
  return sentences;
}
