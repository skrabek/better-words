// Picks which meaning of the selected word the sentence is using, and
// demotes suggestions that only fit other meanings ("a nice distinction"
// shouldn't offer "pleasant"; "nice weather" shouldn't offer "precise").
//
// How: the 40,000 most common words have GloVe vectors, and each meaning
// of an indexed word has a vector built at build time from its synonyms
// and definition plus, where available, the contexts it appears in across
// the sense-tagged SemCor corpus. The words around the selection are
// averaged and compared with each meaning, and the result is weighed
// against how common each meaning is. When the sentence model is running
// (scripts/lib/fit.mjs, build-time scripts only), how well each meaning's own suggestions fill the word's
// slot in the sentence counts too.
// Shared by the extension and scripts/lib/senses.mjs (the build).

export const STOPWORDS = new Set(("a an the of to in on at for with by from and or but nor is am are was were be been being it its it's this that these those " +
  "i me my mine you your yours he him his she her hers we us our ours they them their theirs as not no so very really just about into onto than then " +
  "there here what which who whom whose when where why how all any some each every can could will would shall should may might must do does did done " +
  "have has had get got gets getting let lets also too only even still yet if because while though although n't 's 're 've 'll 'd 'm one").split(" "));

/** Runtime settings, tuned with scripts/evaluate-context.mjs. */
export const SENSE_SETTINGS = {
  temperature: 0.03, // softmax temperature on cosine similarities
  priorWeight: 1, // how much a meaning's commonness counts against the context
  window: 8, // words on each side that count as context
  drop: 0.1, // suggestions whose meanings have less probability than this are dropped
  lmWeight: 1.5, // how much the sentence model's fill-in-the-blank scores count
  lmDrop: -9, // suggestions the sentence model scores below this (log-probability per piece) are dropped
  lmKeep: 1 // ... except the best-fitting one, so a reading is never emptied (keeping more costs precision)
};

export function decodeVector(base64) {
  const bytes = typeof atob === "function" ? Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(base64, "base64"));
  return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
}

export function encodeVector(int8) {
  const bytes = new Uint8Array(int8.buffer, int8.byteOffset, int8.length);
  return typeof btoa === "function" ? btoa(String.fromCharCode(...bytes)) : Buffer.from(bytes).toString("base64");
}

/**
 * The context vocabulary: `words` (one per line) and their int8 vectors,
 * all the same length.
 * @returns {{ dims: number, index: Map<string, number>, data: Int8Array }}
 */
export function makeSpace(wordsText, buffer) {
  const words = wordsText.split("\n");
  return { dims: buffer.byteLength / words.length, index: new Map(words.map((w, i) => [w, i])), data: new Int8Array(buffer) };
}

/**
 * Averages the vectors of the content words near the selection (closer
 * words count more). Returns null if none of them are in the vocabulary.
 * @param {string[]} left tokens before the selection, in order
 * @param {string[]} right tokens after it
 * @param {(word: string) => string[]} baseForms other forms to try ("cars" → "car")
 */
export function contextVector(space, left, right, target, baseForms = () => [], settings = SENSE_SETTINGS) {
  const acc = new Float32Array(space.dims);
  let found = 0;
  const addWord = (token, distance) => {
    const w = token.toLowerCase();
    if (STOPWORDS.has(w) || w === target || !/^[a-z]/.test(w)) return;
    let i = space.index.get(w);
    if (i === undefined) for (const b of baseForms(w)) if ((i = space.index.get(b)) !== undefined) break;
    if (i === undefined) return;
    const weight = 1 / (1 + distance / 4);
    for (let d = 0; d < space.dims; d++) acc[d] += weight * space.data[i * space.dims + d];
    found++;
  };
  left.slice(-settings.window).forEach((t, k, arr) => addWord(t, arr.length - k));
  right.slice(0, settings.window).forEach((t, k) => addWord(t, k + 1));
  if (!found) return null;
  const norm = Math.hypot(...acc) || 1;
  for (let d = 0; d < space.dims; d++) acc[d] /= norm;
  return acc;
}

/**
 * How well each meaning fits the sentence by the sentence model: the best
 * fill-in-the-blank score among the suggestions tagged with that meaning.
 * Returns null when no tagged suggestion was scored.
 * @param {(word: string) => number | undefined} fitOf
 */
export function senseFits(reading, fitOf) {
  const best = reading.senses.map(() => -Infinity);
  for (const [word, mask] of Object.entries(reading.tags || {})) {
    const fit = fitOf(word);
    if (fit === undefined) continue;
    for (let k = 0; k < best.length; k++) if (mask & (1 << k) && fit > best[k]) best[k] = fit;
  }
  if (best.every((x) => x === -Infinity)) return null;
  const worst = Math.min(...best.filter((x) => x > -Infinity));
  return best.map((x) => (x === -Infinity ? worst : x));
}

/**
 * Probability of each of a reading's meanings given the context vector
 * and/or the sentence model's per-meaning fits (either may be null).
 */
export function senseProbabilities(senses, ctx, settings = SENSE_SETTINGS, fits = null) {
  const scores = senses.map((s, k) => {
    let score = settings.priorWeight * Math.log(s.p || 1e-3) + (fits ? settings.lmWeight * fits[k] : 0);
    if (ctx) {
      const v = decodeVector(s.v);
      let dot = 0, norm = 0;
      for (let d = 0; d < v.length; d++) { dot += v[d] * ctx[d]; norm += v[d] * v[d]; }
      score += dot / (Math.sqrt(norm) || 1) / settings.temperature;
    }
    return score;
  });
  const max = Math.max(...scores);
  const exp = scores.map((x) => Math.exp(x - max));
  const total = exp.reduce((a, b) => a + b, 0);
  return exp.map((x) => x / total);
}

/**
 * Drops suggestions that only fit unlikely meanings and moves the ones that
 * fit the likeliest meaning forward. `tags` maps a suggestion to a bitmask
 * of the meanings it belongs to; untagged words fit any meaning.
 */
export function applySenses(words, tags, probs, settings = SENSE_SETTINGS) {
  const fit = (w) => {
    const mask = tags?.[w];
    if (mask === undefined) return 1;
    let p = 0;
    for (let i = 0; i < probs.length; i++) if (mask & (1 << i)) p += probs[i];
    return p;
  };
  return words
    .map((w, i) => ({ w, i, p: fit(w) }))
    .filter((x) => x.p >= settings.drop)
    .sort((a, b) => (b.p >= 0.5) - (a.p >= 0.5) || a.i - b.i)
    .map((x) => x.w);
}
