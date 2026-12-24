// A small part-of-speech tagger (greedy averaged perceptron) that tells
// whether the selected word is used as a noun, verb, adjective or adverb
// in its sentence ("the running water" → adjective-like, "I was running"
// → verb). Trained at build time on the Universal Dependencies English
// Web Treebank by scripts/build-tagger.mjs; the weights ship in
// data/tagger.json. Shared by the build and the extension.

/** How much text the page sends from before the selection. */
export const CONTEXT_CHARS = 100;
export const TAGS = ["NOUN", "VERB", "ADJ", "ADV", "PROPN", "PRON", "DET", "ADP", "AUX", "CCONJ", "SCONJ", "PART", "NUM", "PUNCT", "SYM", "INTJ", "X"];
// Auxiliaries ("can", "will", "is") are function words here, like
// determiners and prepositions: they have no useful alternatives.
export const TAG_TO_POS = { NOUN: "n", PROPN: "n", VERB: "v", ADJ: "a", ADV: "r" };

/** Splits text into tokens the way the treebank does ("don't" → "do", "n't"). */
export function tokenize(text) {
  const tokens = [];
  for (const piece of text.replace(/[’‘]/g, "'").match(/[\p{L}\p{N}]+(?:[-'.][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) || []) {
    const m = piece.match(/^(.+?)(n't|'s|'re|'ve|'ll|'d|'m)$/i);
    if (m && m[1].length) tokens.push(m[1], m[2]);
    else tokens.push(piece);
  }
  return tokens;
}

const shape = (w) => (/^[A-Z]/.test(w) ? (w === w.toUpperCase() && w.length > 1 ? "AA" : "Aa") : /\d/.test(w) ? "d" : /-/.test(w) ? "-" : "a");

/** Feature strings for token i, given the tags already assigned to its left. */
export function features(words, i, prev, prev2) {
  const w = words[i].toLowerCase();
  const at = (k) => (k < 0 ? "<s>" : k >= words.length ? "</s>" : words[k].toLowerCase());
  return [
    "b",
    `w=${w}`,
    `s3=${w.slice(-3)}`,
    `s2=${w.slice(-2)}`,
    `p1=${w[0]}`,
    `sh=${shape(words[i])}`,
    `t1=${prev}`,
    `t12=${prev2}|${prev}`,
    `t1w=${prev}|${w}`,
    `w-1=${at(i - 1)}`,
    `s3-1=${at(i - 1).slice(-3)}`,
    `w-2=${at(i - 2)}`,
    `w+1=${at(i + 1)}`,
    `s3+1=${at(i + 1).slice(-3)}`,
    `w+2=${at(i + 2)}`,
    `w-1w+1=${at(i - 1)}|${at(i + 1)}`
  ];
}

/**
 * Scores every tag for each token, left to right.
 * @param {{ weights: Record<string, number[]>, tagdict: Record<string, string>, temperature: number }} model
 * @returns {Array<Record<string, number>>} per-token tag scores
 */
export function tagScores(model, words) {
  const out = [];
  let prev = "<s>", prev2 = "<s>";
  for (let i = 0; i < words.length; i++) {
    const fixed = model.tagdict[words[i].toLowerCase()];
    const scores = {};
    if (fixed) {
      scores[fixed] = 100;
    } else {
      for (const f of features(words, i, prev, prev2)) {
        const row = model.weights[f]; // [tagIndex, weight, tagIndex, weight, …]
        if (row) for (let k = 0; k < row.length; k += 2) scores[TAGS[row[k]]] = (scores[TAGS[row[k]]] || 0) + row[k + 1];
      }
    }
    out.push(scores);
    prev2 = prev;
    prev = best(scores);
  }
  return out;
}

export function best(scores) {
  let top = "NOUN", max = -Infinity;
  for (const tag in scores) if (scores[tag] > max) { max = scores[tag]; top = tag; }
  return top;
}

/**
 * The tokens of the selection's sentence, split around it. A full-length
 * `before` snippet probably starts mid-word, so its first word is dropped.
 * @returns {{ left: string[], target: string[], right: string[] }}
 */
export function sentenceTokens(before, word, after) {
  const trimmed = before.length >= CONTEXT_CHARS ? before.replace(/^\S*\s+/, "") : before;
  return {
    left: tokenize(trimmed.split(/[.!?]\s+(?=\S)/).pop() || ""),
    target: tokenize(word),
    right: tokenize(after.split(/(?<=[.!?])\s/)[0] || "")
  };
}

/**
 * How likely the selected word is each of our parts of speech, from the
 * sentence around it, and how likely it is to be a name (part of n: "Bill"
 * in "I met Bill"). Returns null when there's no usable context.
 * @param {ReturnType<typeof sentenceTokens>} tokens
 * @returns {{ n: number, v: number, a: number, r: number, name: number } | null}
 */
export function posProbabilities(model, tokens) {
  const { left, target, right } = tokens;
  if (!left.length && !right.length) return null;
  const scores = tagScores(model, [...left, ...target, ...right])[left.length];
  // Softmax over the tags that map to our parts of speech.
  const probs = { n: 0, v: 0, a: 0, r: 0, name: 0 };
  const max = Math.max(...Object.values(scores), 0);
  let total = 0;
  for (const tag of TAGS) {
    const p = Math.exp(((scores[tag] ?? 0) - max) / model.temperature);
    total += p;
    if (TAG_TO_POS[tag]) probs[TAG_TO_POS[tag]] += p;
    if (tag === "PROPN") probs.name += p;
  }
  for (const k in probs) probs[k] /= total;
  return probs;
}
