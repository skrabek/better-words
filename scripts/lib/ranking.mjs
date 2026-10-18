// Candidate generation and intent ranking — the part of Better Words that
// decides what's a good suggestion. Pure functions over a Lexicon
// (lexicon.mjs); tuned against scripts/data/gold.txt by evaluate.mjs.

import { GROUPS } from "../../src/shared.js";

// Chosen by `npm run evaluate -- --tune` on half the gold set and checked
// on the other half: 91.8% of shown words judged right on the held-out
// half (88.9% before GloVe vectors), with 1.0 wrong word per headword
// (was 1.4) and the same number of right ones. Moby-only words never help
// Closest, so Closest requires WordNet evidence; Moby still boosts and
// feeds Another angle.
export const DEFAULT_PARAMS = {
  similarFactor: 0.4, // WordNet "similar to" adjectives, relative to true synonyms
  minCloseSim: 0.2, // minimum sense-weighted evidence to count as a close synonym
  relWeight: 0.6, // weight of Moby shared-neighbour overlap in closeness
  mobyWeight: 0.3, // bonus when Moby also links the two words
  mobyOnlyRel: Infinity, // Moby-only words never count as close
  commonFloor: 0.7, // how much an uncommon word keeps of its score
  fallbackRel: 0.5, // Moby overlap needed to top up a thin Closest list
  // GloVe cosine similarity (build time only). 0 / -1 switch these off.
  vecWeight: 3, // weight of vector similarity in closeness
  minVecClose: 0.05, // below this, a word isn't a close match (Closest and the register/strength groups)
  minVecPrecise: 0.15, // below this, a word isn't offered as More precise
  minVecAngle: 0.15, // below this, a word isn't offered as Another angle
  // WordNet's "similar to" adjective links are loose ("big" → "pretty"):
  // they only count as close with confirmation from Moby or the vectors.
  minSimilarRel: 0.25, // Moby overlap needed for a similar-only word
  similarVecPass: 0.4, // …or vector similarity at least this high
  minVecPhrase: 0.3, // floor for phrases, whose vector is borrowed from their synonyms (30 gold phrases: 78% → 83% right)
  vecMissing: 0.3 // assumed similarity for words without a vector (mostly phrases)
};
const FALLBACK_TARGET = 5;

const PLAIN = /^[a-z][a-z'-]*( [a-z][a-z'-]*)?$/; // lowercase, at most two words
// Two-word suggestions: verbs only as verb + particle ("pick up", "buy out",
// not "buy food"); nouns only as single words; adjectives and adverbs
// either way ("worn out", "right away").
const PARTICLES = new Set("about across after along around at away back by down for forth in into off on out over through to together under up with".split(" "));
const phraseAllowed = (word, pos) => !word.includes(" ") || (pos === "v" ? PARTICLES.has(word.split(" ")[1]) : pos !== "n");
const DEGREE_PHRASE = /^(too|all|very|so|more|most|less|least|quite|rather) /; // "too large", "all important"
const LIGHT_WORDS = new Set(["be", "have", "do"]); // WordNet lists these as broad synonyms of nearly everything
const MIN_CANDIDATE_ZIPF = 2.4;
const MAX_SOFTER_STEPS = 2;
const CAPS = { closest: 8, simpler: 6, stronger: 6, softer: 6, formal: 6, casual: 6, precise: 6, angle: 6 };

// Spelling variants collapse to one key ("utilise"/"utilize", "sizeable"/"sizable").
const variantKey = (w) => w.replace(/[-' ]/g, "").replace(/is(e|ed|es|ing|ation)$/, "iz$1").replace(/our$/, "or").replace(/eable$/, "able").replace(/re$/, "er");
const commonness = (f) => Math.min(1, Math.max(0, (f.zipf - 2.4) / 3));

function senseWeights(lex, lemma, keys) {
  const tags = keys.map((k) => lex.wn.tagCount.get(`${lemma}|${k}`) || 0);
  const tagTotal = tags.reduce((a, b) => a + b, 0);
  const raw = keys.map((_, i) => 0.6 * (tagTotal ? tags[i] / tagTotal : 0) + 0.4 / (i + 1) ** 0.8);
  const max = Math.max(...raw);
  return raw.map((r) => r / max);
}

export function candidatesFor(lex, lemma, pos, params = DEFAULT_PARAMS) {
  const { wn } = lex;
  const keys = (wn.index.get(`${lemma}|${pos}`) || []).filter((k) => lex.labelOf(lemma, k) !== "brand");
  if (!keys.length) return null;
  const weights = senseWeights(lex, lemma, keys);
  const cands = new Map();
  const add = (word, sim, kind, sense) => {
    word = word.toLowerCase();
    if (word === lemma || !PLAIN.test(word) || !phraseAllowed(word, pos) || word.length > 22 || !wn.index.has(`${word}|${pos}`)) return;
    const c = cands.get(word) || { word, sim: 0, kinds: new Set(), sense: Infinity, senses: new Set() };
    if (kind !== "moby") {
      c.sim = Math.max(c.sim, sim);
      c.senses.add(sense); // which of the headword's senses link to it (Moby links have none)
    }
    c.kinds.add(kind);
    c.sense = Math.min(c.sense, sense);
    cands.set(word, c);
  };
  // WordNet capitalizes proper nouns; skip them and brand-labelled members.
  const wordsOf = (key) => (wn.synsets.get(key)?.words || []).filter((w) => w === w.toLowerCase() && lex.labelOf(w, key) !== "brand");

  keys.forEach((key, i) => {
    if (lex.labelOf(lemma, key) === "offensive") return;
    const w = weights[i];
    for (const word of wordsOf(key)) add(word, w, "syn", i);
    for (const p of wn.synsets.get(key).ptrs) {
      if (p.sym === "&") for (const word of wordsOf(p.target)) add(word, w * params.similarFactor, "similar", i);
      if (p.sym === "$") for (const word of wordsOf(p.target)) add(word, w * params.similarFactor, "similar", i);
      if (p.sym === "^") for (const word of wordsOf(p.target)) add(word, w * 0.4, "related", i);
      if (i < 3 && p.sym === "~") for (const word of wordsOf(p.target)) add(word, w * 0.5, "narrower", i);
      if (i < 3 && p.sym === "@") for (const word of wordsOf(p.target)) add(word, w * 0.45, "broader", i);
    }
  });
  for (const word of lex.moby.get(lemma) || []) if (lex.mobyMutual(lemma, word)) add(word, 0, "moby", 99);

  const base = lex.features(lemma, pos);
  const baseVariant = variantKey(lemma);
  const similarity = similarityTo(lex, lemma, keys, weights);
  const byVariant = new Map();
  for (const c of cands.values()) {
    const info = lex.info(c.word);
    if (info.offensive || info.archaicOnly || LIGHT_WORDS.has(c.word) || DEGREE_PHRASE.test(c.word)) continue;
    if (variantKey(c.word) === baseVariant || lex.isInflectedForm(c.word, pos)) continue;
    const f = lex.features(c.word, pos);
    if (f.zipf < MIN_CANDIDATE_ZIPF) continue;
    const rel = Math.min(1, lex.overlap(lemma, c.word) / 0.35);
    const vec = similarity(c.word) ?? params.vecMissing;
    const k = variantKey(c.word);
    if (!byVariant.has(k) || byVariant.get(k).f.zipf < f.zipf) byVariant.set(k, { ...c, f, rel, vec });
  }
  return { base, cands: [...byVariant.values()], keys, weights };
}

/**
 * How similarly a candidate is used to the headword (GloVe cosine). A
 * phrase has no vector of its own, so it borrows one: the average of its
 * own synonyms' vectors, weighted towards its main meanings — "give up"
 * sits near quit/abandon/surrender, far from "throw up".
 */
function similarityTo(lex, lemma, keys, weights) {
  if (!lemma.includes(" ")) return (word) => lex.vec(lemma, word);
  let anchor = null;
  keys.forEach((key, i) => {
    for (const w of lex.wn.synsets.get(key).words) {
      const v = w.toLowerCase() !== lemma && !w.includes(" ") && lex.vector(w.toLowerCase());
      if (!v) continue;
      anchor ??= new Float32Array(v.length);
      for (let d = 0; d < v.length; d++) anchor[d] += weights[i] * v[d];
    }
  });
  if (!anchor) return () => null;
  const norm = Math.hypot(...anchor) || 1;
  return (word) => {
    const v = !word.includes(" ") && lex.vector(word);
    if (!v) return null;
    let dot = 0;
    for (let d = 0; d < v.length; d++) dot += anchor[d] * v[d];
    return dot / norm;
  };
}

const top = (list, n, score) => list.map((c) => ({ c, s: score(c) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.c.word);

/** @returns {Record<string, string[]> | null} group key -> lemmas, best first */
export function groupsFor(lex, lemma, pos, params = DEFAULT_PARAMS) {
  // A phrase's borrowed vector (see similarityTo) needs a stricter floor.
  if (lemma.includes(" ")) params = { ...params, ...Object.fromEntries(["minVecClose", "minVecPrecise", "minVecAngle"].map((k) => [k, Math.max(params[k], params.minVecPhrase)])) };
  const result = candidatesFor(lex, lemma, pos, params);
  if (!result) return null;
  const { base, cands } = result;
  const wnSyn = (c) => c.kinds.has("syn") || c.kinds.has("similar");
  const confirmed = (c) => c.kinds.has("syn") || c.rel >= params.minSimilarRel || c.vec >= params.similarVecPass;
  const close = (c) => c.vec >= params.minVecClose && ((wnSyn(c) && c.sim >= params.minCloseSim && confirmed(c)) || (c.kinds.has("moby") && c.rel >= params.mobyOnlyRel));
  const closeness = (c) => Math.min(1, c.sim) + params.relWeight * c.rel + (c.kinds.has("moby") ? params.mobyWeight : 0) + params.vecWeight * c.vec;
  const closeSyn = cands.filter(close);
  const g = {};

  g.closest = top(closeSyn, (CAPS.closest + (params.capBonus || 0)), (c) => closeness(c) * (params.commonFloor + (1 - params.commonFloor) * commonness(c.f)));
  // Some words' everyday alternatives aren't WordNet synonyms at all —
  // "stroll" and "stride" are narrower kinds of "walk", "buddy" and "pal"
  // are Moby neighbours of "friend". Top up a thin list from those, but
  // only where Moby confirms they share meaning.
  if (g.closest.length < FALLBACK_TARGET) {
    const taken = new Set(g.closest);
    g.closest.push(...top(cands.filter((c) => !taken.has(c.word) && c.f.zipf >= 3 && c.vec >= params.minVecClose), FALLBACK_TARGET - g.closest.length, (c) => {
      // WordNet must link them somehow: Moby alone mixes senses ("purchase" as grip).
      const fits = ((c.kinds.has("narrower") && c.sense <= 1) || wnSyn(c)) && c.rel >= params.fallbackRel * 0.6;
      return fits ? 0.6 * c.rel + 0.4 * commonness(c.f) : 0;
    }));
  }

  g.simpler = top(closeSyn, (CAPS.simpler + (params.capBonus || 0)), (c) =>
    c.f.zipf >= base.zipf + 0.4 && c.f.syllables <= base.syllables && c.f.zipf >= 3.5 ? closeness(c) + 0.2 * (c.f.zipf - base.zipf) : 0);

  g.formal = top(closeSyn, (CAPS.formal + (params.capBonus || 0)), (c) =>
    c.f.formality >= base.formality + 1 && c.f.zipf >= 2.8 ? closeness(c) + 0.08 * Math.min(c.f.formality - base.formality, 5) : 0);

  g.casual = top(closeSyn, (CAPS.casual + (params.capBonus || 0)), (c) =>
    c.f.formality <= base.formality - 1 && c.f.zipf >= 3.4 ? closeness(c) + 0.08 * Math.min(base.formality - c.f.formality, 5) : 0);

  // Strength comes only from the hand-curated scales: sentiment scores
  // (VADER) were tried and mostly paired different meanings.
  const stronger = [], softer = [];
  for (const { levels, at } of lex.scaleIndex.get(`${lemma}|${pos}`) || []) {
    levels.forEach((level, i) => {
      if (i === at) return;
      // Softer stops two steps down: further away, the meaning drifts
      // ("great" → "okay" is a different judgment, not a gentler one).
      if (i < at - MAX_SOFTER_STEPS) return;
      for (const w of level) if (w !== lemma && lex.wn.index.has(`${w}|${pos}`)) (i > at ? stronger : softer).push({ word: w, rank: Math.abs(i - at) });
    });
  }
  const byRank = (list) => [...new Map(list.sort((a, b) => a.rank - b.rank).map((x) => [x.word, x])).keys()];
  g.stronger = byRank(stronger).slice(0, (CAPS.stronger + (params.capBonus || 0)));
  g.softer = byRank(softer).filter((w) => !g.stronger.includes(w)).slice(0, (CAPS.softer + (params.capBonus || 0)));

  // More precise: narrower words of the main senses (nouns and verbs), or
  // close synonyms that are markedly less general than the headword.
  g.precise = top(cands, (CAPS.precise + (params.capBonus || 0)), (c) => {
    if (c.f.zipf < 3 || c.f.zipf >= base.zipf) return 0;
    if (c.kinds.has("narrower") && c.sense <= 1) return c.vec < params.minVecPrecise ? 0 : (c.sense === 0 ? 1 : 0.7) * (0.5 + 0.5 * commonness(c.f)) + 0.3 * c.rel + params.vecWeight * c.vec;
    if (close(c) && c.vec >= params.minVecPrecise && c.rel >= 0.3 && c.f.generality < base.generality - 1.5) return 0.6 * closeness(c) + 0.2 * commonness(c.f);
    return 0;
  });

  // Another angle: a different framing — the word's other senses, related
  // and broader words, and Moby neighbours that share real meaning.
  const used = new Set(g.closest);
  // A Moby-linked word must also share meaning with the top Closest words,
  // which pins it to the sense being shown ("purchase" as buying, not as
  // grip or leverage). No Closest words, no Moby-based suggestions.
  const anchors = g.closest.slice(0, 3);
  const anchored = (c) => anchors.some((a) => lex.overlap(a, c.word) / 0.35 >= 0.6);
  g.angle = top(cands.filter((c) => !used.has(c.word) && !c.kinds.has("narrower")), (CAPS.angle + (params.capBonus || 0)), (c) => {
    if (c.f.zipf < 3.5 || (c.f.zipf > 6.3 && !wnSyn(c)) || c.vec < params.minVecAngle) return 0;
    const evidence = (wnSyn(c) && c.sense >= 1 && c.rel >= 0.2) || c.kinds.has("related") || (c.kinds.has("broader") && c.rel >= 0.3) || (c.kinds.has("moby") && c.rel >= 0.6 && anchored(c));
    return evidence ? 0.5 * c.rel + 0.3 * Math.min(1, c.sim) + 0.2 * commonness(c.f) + params.vecWeight * c.vec : 0;
  });

  const groups = {};
  for (const [name] of GROUPS) if (g[name]?.length) groups[name] = g[name];
  return Object.keys(groups).length ? groups : null;
}
