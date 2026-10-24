// Fit fingerprints for the index (see src/senses.js, fitScore): built from
// the sums scripts/distill.mjs label-all collects in data-src/distill/
// (all-<i>of<n>.json, plus the PCA basis pca64.bin). For each reading and
// suggestion seen often enough, the direction from "doesn't fit" contexts
// toward "fits" contexts, in 8 bits, with a scale and a constant.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { encodeVector } from "../../src/senses.js";

const DIR = "data-src/distill";
export const BASIS_FILE = `${DIR}/pca64.bin`;
// A suggestion needs this many example sentences (fit or not) to get a fingerprint.
const MIN_EXAMPLES = 20;
// How much a suggestion's overall fit rate counts (log odds), tuned with scripts/distill.mjs.
const BIAS = 0.02;

const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };

/** @returns {{ forReading(key: string, words: string[]): object | null, readings: number, prints: number } | null} */
export function loadFitPrints() {
  if (!existsSync(BASIS_FILE)) return null;
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => /^all-\d+of\d+\.json$/.test(f)) : [];
  if (!files.length) return null;
  const sums = new Map(); // "lemma|pos" → word → { good, bad, g, b }
  for (const file of files) {
    const { fits } = JSON.parse(readFileSync(`${DIR}/${file}`, "utf8"));
    for (const [key, words] of Object.entries(fits)) {
      const entry = sums.get(key) || sums.set(key, {}).get(key);
      for (const [w, e] of Object.entries(words)) {
        const into = Object.hasOwn(entry, w) ? entry[w] : (entry[w] = { good: 0, bad: 0, g: e.g.map(() => 0), b: e.b.map(() => 0) });
        into.good += e.good;
        into.bad += e.bad;
        e.g.forEach((x, d) => (into.g[d] += x));
        e.b.forEach((x, d) => (into.b[d] += x));
      }
    }
  }
  let prints = 0;
  const print = (e) => {
    // Never dropped: nothing to check. Too few examples: not reliable.
    if (!e || !e.bad || e.good + e.bad < MIN_EXAMPLES) return null;
    const g = e.good ? unit(e.g) : null, b = unit(e.b);
    const dir = b.map((x, d) => (g ? g[d] : 0) - x);
    const scale = Math.max(...dir.map(Math.abs)) / 127 || 1;
    const q = Int8Array.from(dir.map((x) => Math.round(x / scale)));
    // Never kept: the "fits" side counts as -1, as in the experiment.
    const constant = (g ? 0 : -1) + BIAS * Math.log((e.good + 1) / (e.bad + 1));
    return [encodeVector(q), Number(scale.toPrecision(4)), Math.round(constant * 1000) / 1000];
  };
  return {
    readings: sums.size,
    get prints() { return prints; },
    forReading(key, words) {
      const entry = sums.get(key);
      if (!entry) return null;
      const out = {};
      for (const w of words) {
        const p = Object.hasOwn(entry, w) && print(entry[w]);
        if (p) { out[w] = p; prints++; }
      }
      return Object.keys(out).length ? { fits: out } : null;
    }
  };
}
