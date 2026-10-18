// Build side of meaning-in-context (see src/senses.js): the context
// vocabulary (GloVe vectors for the most common words), and for each
// reading with several meanings, a vector per meaning plus which
// meaning(s) each suggestion belongs to.
//
// A meaning's vector blends two things: its WordNet definition and
// synonyms, and — where SemCor has examples — the average context the
// meaning actually appears in. Measured with scripts/evaluate-context.mjs.
import { STOPWORDS, encodeVector, contextVector } from "../../src/senses.js";
import { lemmaCandidates } from "../../src/morph.js";
import { candidatesFor } from "./ranking.mjs";

export const SPACE = { size: 40000 };
const MAX_SENSES = 8; // meanings per reading (bits in a tag)
const SEMCOR_WEIGHT = 1; // learned contexts vs definition, at full strength
const SEMCOR_HALF = 1; // examples needed before learned contexts count half

const norm = (v) => {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
};

// Meaning vectors: scaled to the int8 range (only their direction matters).
function toInt8(v) {
  const max = Math.max(...v.map(Math.abs)) || 1;
  return Int8Array.from(v, (x) => Math.round((x / max) * 127));
}

// Context words: every word gets the same length, so a word with a few
// large components doesn't count more than others when they're summed.
const UNIT = 400; // a unit vector's components rarely exceed 0.3
const toInt8Unit = (v) => Int8Array.from(norm(v), (x) => Math.max(-127, Math.min(127, Math.round(x * UNIT))));

/**
 * The context vocabulary: the most frequent non-stopwords, with their
 * vectors, in the same format the extension loads (src/senses.js).
 * @param {ReturnType<import("./vectors.mjs").loadVectorTable>} table
 */
export function buildSpace(table, { size } = SPACE) {
  const words = [];
  for (const w of table.words) {
    if (words.length >= size) break;
    if (/^[a-z][a-z'-]*$/.test(w) && !STOPWORDS.has(w)) words.push(w);
  }
  const data = new Int8Array(words.length * table.dims);
  words.forEach((w, i) => data.set(toInt8Unit(table.get(w)), i * table.dims));
  return { words, dims: table.dims, data, index: new Map(words.map((w, i) => [w, i])) };
}

/**
 * The average context of every SemCor example of each word's meanings,
 * computed exactly the way the extension reads a sentence.
 * @returns {Map<string, { sum: Float32Array, n: number }>} "lemma|synsetKey" -> context sum
 */
export function semcorContexts(space, sentences) {
  const baseForms = (w) => lemmaCandidates(w).map((c) => c.lemma);
  const out = new Map();
  for (const { words, tags } of sentences) {
    for (const t of tags) {
      const ctx = contextVector(space, words.slice(0, t.at), words.slice(t.at + t.length), t.lemma, baseForms);
      if (!ctx) continue;
      const key = `${t.lemma}|${t.synset}`;
      const entry = out.get(key) || { sum: new Float32Array(space.dims), n: 0 };
      for (let d = 0; d < ctx.length; d++) entry.sum[d] += ctx[d];
      entry.n++;
      out.set(key, entry);
    }
  }
  return out;
}

const contentWords = (text, skip) => (text.toLowerCase().match(/[a-z][a-z'-]*/g) || []).filter((w) => !STOPWORDS.has(w) && w !== skip);

/**
 * Meaning vectors and suggestion tags for one reading, or null when all its
 * suggestions come from a single meaning (nothing to choose).
 * @param {Record<string, string[]>} groups the reading's suggestion lists
 * @param {ReturnType<typeof semcorContexts>} learned
 * @param {Array<{ word: string, meaning?: string }>} [added] words added in overrides.txt
 */
export function senseData(lex, table, learned, lemma, pos, groups, added = []) {
  const found = candidatesFor(lex, lemma, pos);
  if (!found) return null;
  const { cands, keys, weights } = found;
  const byWord = new Map(cands.map((c) => [c.word, c]));
  // A word added by hand belongs to the meaning whose definition contains
  // its bracketed text ("fair a [light-colored]: +blond").
  const addedSenses = new Map();
  for (const { word, meaning } of added) {
    if (!meaning) continue;
    const sense = keys.findIndex((k) => lex.wn.synsets.get(k).gloss.toLowerCase().includes(meaning.toLowerCase()));
    if (sense < 0) throw new Error(`overrides.txt: no meaning of "${lemma}" (${pos}) is defined with "${meaning}"`);
    addedSenses.set(word, new Set([...(addedSenses.get(word) || []), sense]));
  }
  const sensesOf = (w) => addedSenses.get(w) || byWord.get(w)?.senses || [];
  const shown = new Set(Object.values(groups).flat());
  const all = [...new Set([...shown].flatMap((w) => [...sensesOf(w)]))].filter((i) => i < 99);
  // Meanings given words by hand always make the cut; the rest go in dictionary order.
  const handPicked = new Set([...addedSenses.values()].flatMap((s) => [...s]));
  const used = [...all.filter((i) => handPicked.has(i)), ...all.filter((i) => !handPicked.has(i)).sort((a, b) => a - b)]
    .slice(0, MAX_SENSES)
    .sort((a, b) => a - b);
  if (used.length < 2) return null;
  const bit = new Map(used.map((sense, k) => [sense, k]));

  const tags = {};
  const tagged = used.map(() => []);
  for (const w of shown) {
    let mask = 0;
    for (const sense of sensesOf(w)) if (bit.has(sense)) mask |= 1 << bit.get(sense);
    if (!mask || mask === (1 << used.length) - 1) continue; // fits every meaning
    tags[w] = mask;
    used.forEach((_, k) => { if (mask === 1 << k) tagged[k].push(w); });
  }
  if (!Object.keys(tags).length) return null;

  const total = used.reduce((s, i) => s + weights[i], 0);
  const senses = used.map((sense, k) => {
    const synset = lex.wn.synsets.get(keys[sense]);
    const acc = new Float32Array(table.dims);
    const addWord = (w, weight) => {
      for (const part of w.toLowerCase().split(" ")) {
        const v = part !== lemma && table.get(part);
        if (v) { const u = norm(v); for (let d = 0; d < u.length; d++) acc[d] += weight * u[d]; }
      }
    };
    for (const w of synset.words) addWord(w, 2);
    for (const w of contentWords(synset.gloss, lemma)) addWord(w, 1);
    for (const p of synset.ptrs) if (["@", "&", "~", "$"].includes(p.sym)) for (const w of (lex.wn.synsets.get(p.target)?.words || []).slice(0, 3)) addWord(w, 0.5);
    for (const w of tagged[k]) addWord(w, 1);
    let v = norm(acc);
    const seen = learned.get(`${lemma}|${keys[sense]}`);
    if (seen) {
      const centroid = norm(seen.sum);
      const w = (SEMCOR_WEIGHT * seen.n) / (seen.n + SEMCOR_HALF);
      v = norm(v.map((x, d) => x + w * centroid[d]));
    }
    return { p: Math.round((weights[sense] / total) * 100) / 100, v: encodeVector(toInt8(v)) };
  });
  return { senses, tags };
}
