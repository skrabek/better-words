// Runtime lookup: selection text -> ready-to-show suggestions, inflected to
// fit the sentence. Pure apart from the loaders, which the caller provides
// (fetch in the extension, fs in tests), so this runs anywhere.
import { lemmaCandidates, inflect, matchCase } from "./morph.js";
import { shardOf, GROUPS, POS_LABELS } from "./shared.js";
import { posProbabilities, sentenceTokens } from "./tagger.js";
import { contextVector, senseProbabilities, senseFits, applySenses, projectContext, fitScore, SENSE_SETTINGS } from "./senses.js";

// How strongly the tagger's reading of the sentence outweighs how common
// each reading is. Tuned with scripts/evaluate-pos.mjs.
export const TAGGER_WEIGHT = 6;
// How much the sentence model's fit counts toward which reading opens first
// (per point of average log-probability of a reading's best few words), and
// how many readings it judges. Tuned with scripts/evaluate-pos.mjs --lm.
export const LM_READING_WEIGHT = 1;
// The score for a suggestion the model couldn't judge (matches scripts/lib/fit.mjs).
const UNFIT = -20;
const LM_READINGS = 3;
const READING_FIT_WORDS = 3;
const MAX_PHRASE_WORDS = 3;
// Below this share of noun/verb/adjective/adverb, the selection is taken to
// be a function word in its sentence.
const FUNCTION_WORD_BELOW = 0.2;

// Which group keeps a word that qualifies for several. Strength scales and
// Simpler are the most reliable signals; the best few Closest matches come
// next, so the top of the list is never drained; then the other intents.
const OWNERSHIP = ["stronger", "softer", "simpler", "closest:top", "formal", "casual", "precise", "closest", "angle"];
const CLOSEST_TOP = 3;
const DETERMINERS = new Set("a an the this that these those my your his her its our their some any no every each another which what whose".split(" "));
const VERB_CUES = new Set("to will would can could shall should may might must do does did don't doesn't didn't can't won't wouldn't couldn't shouldn't i you we they he she it".split(" "));
const ADJ_CUES = new Set("very so too quite rather really extremely more most less least pretty fairly is are was were be been being am seems seemed looks looked feels felt become became remain remained".split(" "));

/**
 * Turns per-intent word lists into the rows the panel shows. Each word
 * appears once, in its most specific group (a word that is both a close
 * synonym and simpler shows under Simpler), and an intent with exactly the
 * same words as another shares its row ("Simpler · More casual").
 * Shared with scripts/evaluate.mjs, so quality is measured on what people see.
 * @param {Record<string, string[]>} lists group key -> words, best first
 * @returns {Array<{ key: string, keys: string[], label: string, words: string[] }>}
 */
export function arrangeGroups(lists) {
  const listOf = (key) => lists[key] || [];
  const owner = new Map();
  for (const entry of OWNERSHIP) {
    const [key, part] = entry.split(":");
    for (const w of part === "top" ? listOf(key).slice(0, CLOSEST_TOP) : listOf(key)) if (!owner.has(w)) owner.set(w, key);
  }
  const groups = GROUPS.map(([key, label]) => ({ key, keys: [key], label, words: listOf(key).filter((w) => owner.get(w) === key) }))
    .filter((g) => g.words.length);
  for (const [key, label] of GROUPS) {
    if (key === "closest" || key === "angle" || !listOf(key).length || groups.some((g) => g.key === key)) continue;
    const host = groups.find((g) => g.key !== "closest" && g.key !== "angle" && g.words.length === listOf(key).length && g.words.every((w) => listOf(key).includes(w)));
    if (host) {
      host.keys.push(key);
      host.label += ` · ${label}`;
    }
  }
  return groups;
}

/**
 * Cleans a raw selection down to the word to look up, or explains why not.
 * @returns {{ word: string, original: string } | { error: string }}
 */
export function normalizeSelection(raw) {
  const original = String(raw || "").replace(/\s+/g, " ").trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/['’]s$/i, "");
  if (!original) return { error: "Select a word to find alternatives." };
  // Up to three words: phrases like "give up" or "point of view".
  if (original.split(" ").length > MAX_PHRASE_WORDS) return { error: "Select a word or a short phrase (up to three words) to find alternatives." };
  if (original.length > 40) return { error: "That selection is too long to look up." };
  return { word: original.toLowerCase().replace(/’/g, "'"), original };
}

function contextBoost(pos, form, { before = "", after = "" } = {}) {
  const prev = before.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z']/g, "") || "";
  let boost = 0;
  if (DETERMINERS.has(prev) && (pos === "n" || pos === "a")) boost += pos === "n" ? 2 : 1.5;
  if (VERB_CUES.has(prev) && pos === "v") boost += 2;
  if (ADJ_CUES.has(prev) && (pos === "a" || pos === "r" || (pos === "v" && (form === "ing" || form === "pp" || form === "past")))) boost += 1.5;
  if (!prev && pos === "v" && form === "base") boost += 0.3; // sentence-initial imperative ("Buy now")
  if (/^[,.;:!?]/.test(after.trim()) && pos === "n") boost += 0.2;
  return boost;
}

/**
 * @param {string} rawSelection
 * @param {{ before?: string, after?: string }} context text around the selection
 * @param {{
 *   loadShard: (shardId: number) => Promise<Record<string, object[]>>,
 *   loadTagger?: () => Promise<object>,   the part-of-speech model; without it, simple word rules decide
 *   loadSpace?: () => Promise<object>     the context vectors (src/senses.js); without them, no meaning is picked
 *   loadFitBasis?: () => Promise<Float32Array>  the projection for fit fingerprints (data/fit-basis.bin);
 *                                         without it, suggestions aren't checked against the sentence
 *   scoreFit?: (request: { before, word, after, candidates: string[] }) => Promise<Record<string, number> | null>
 *                                         a sentence model's fill-in-the-blank scores (scripts/lib/fit.mjs);
 *                                         only the build-time scripts pass one, the extension doesn't
 * }} loaders
 * @param {{ taggerWeight?: number, lmReadingWeight?: number, senses?: typeof SENSE_SETTINGS | false }} [options] for tuning
 * @returns {Promise<{ original: string, sentenceModel?: true, readings: Array<{ lemma: string, pos: string, posLabel: string, form: string,
 *   groups: Array<{ key: string, keys: string[], label: string, words: string[] }> }> } | { error: string }>}
 */
export async function lookup(rawSelection, context = {}, loaders, options = {}) {
  const { loadShard, loadTagger, loadSpace, loadFitBasis, scoreFit } = loaders;
  const { taggerWeight = TAGGER_WEIGHT, lmReadingWeight = LM_READING_WEIGHT, senses: senseSettings = SENSE_SETTINGS } = options;
  const selection = normalizeSelection(rawSelection);
  if (selection.error) return selection;
  const { word, original } = selection;

  const candidates = lemmaCandidates(word);
  const shards = new Map();
  await Promise.all([...new Set(candidates.map((c) => shardOf(c.lemma)))].map(async (id) => shards.set(id, await loadShard(id))));

  const hasContext = Boolean(context.before?.trim() || context.after?.trim());
  const tokens = hasContext ? sentenceTokens(context.before || "", original, context.after || "") : null;
  const [tagger, space, fitBasis] = hasContext ? await Promise.all([loadTagger?.(), senseSettings && loadSpace?.(), senseSettings && !scoreFit && loadFitBasis?.()]) : [];
  const probs = tagger && posProbabilities(tagger, tokens);
  // "can" in "I can go" or "the" in "the dog": nothing to suggest.
  // (Phrases are judged as a whole, not by their first word: "of course".)
  if (probs && tokens.target.length === 1 && probs.n + probs.v + probs.a + probs.r < FUNCTION_WORD_BELOW) return { error: `No alternatives for “${original}” here: it's a function word.`, original };
  const contextScore = (pos, form) => (probs ? taggerWeight * probs[pos] : contextBoost(pos, form, context));
  const baseForms = (w) => lemmaCandidates(w).map((c) => c.lemma);
  const ctx = space && contextVector(space, tokens.left, tokens.right, word, baseForms, senseSettings);

  const found = new Map(); // "lemma|pos" -> best reading
  for (const cand of candidates) {
    const entry = shards.get(shardOf(cand.lemma))?.[cand.lemma];
    if (!entry) continue;
    entry.forEach((reading, order) => {
      if (reading.pos !== cand.pos) return;
      // Prefer the reading the dictionary ranks first, the more common word,
      // the exact word over an inflection, and whatever the context suggests.
      const score = reading.zipf - order * 0.8 + (cand.form === "base" ? 0.4 : 0) + contextScore(cand.pos, cand.form);
      const key = `${cand.lemma}|${cand.pos}`;
      if (!found.has(key) || found.get(key).score < score) found.set(key, { ...cand, reading, score });
    });
  }
  if (!found.size) return { error: `No suggestions for “${original}”.`, original };

  let ranked = [...found.values()].sort((a, b) => b.score - a.score);
  const shown = (suggestion, pos, form) => inflect(suggestion, pos, form).toLowerCase();
  const wordsOf = ({ pos, form, reading }) => [...new Set(GROUPS.flatMap(([key]) => reading[key] || []))].map((w) => shown(w, pos, form));
  // The sentence model judges the likeliest readings' suggestions, as they'd
  // appear in the sentence ("ran" → "sprinted"). How well each reading's
  // best few fit also counts toward which reading opens first: in "we went
  // to the fair", carnival fits and reasonable doesn't.
  let fits = null;
  if (scoreFit && hasContext && senseSettings) {
    const judged = ranked.slice(0, LM_READINGS);
    const candidates = [...new Set(judged.flatMap(wordsOf))];
    fits = await scoreFit({ before: context.before || "", word: original, after: context.after || "", candidates }).catch(() => null);
    if (fits && judged.length > 1 && lmReadingWeight) {
      for (const r of judged) {
        const best = wordsOf(r).map((w) => fits[w]).filter((f) => f !== undefined).sort((a, b) => b - a).slice(0, READING_FIT_WORDS);
        r.score += lmReadingWeight * (best.length ? best.reduce((s, f) => s + f, 0) / best.length : UNFIT);
      }
      ranked = [...judged.sort((a, b) => b.score - a.score), ...ranked.slice(LM_READINGS)];
    }
  }

  // Without a model (the extension), the likeliest reading's fit
  // fingerprints judge its suggestions instead: the same idea, distilled.
  const projected = !fits && ctx && fitBasis ? projectContext(fitBasis, ctx) : null;
  const readings = ranked.map(({ lemma, pos, form, reading }, n) => {
    const prints = n === 0 && projected && reading.fits;
    const fitOf = n === 0 && fits ? (w) => fits[shown(w, pos, form)] : prints ? (w) => (Object.hasOwn(prints, w) ? fitScore(prints[w], projected) : undefined) : null;
    const dropAt = fits ? senseSettings.lmDrop : senseSettings.fitDrop;
    // Follow the meaning the sentence is using, when the word has several.
    const meaningFits = fits && fitOf && reading.senses ? senseFits(reading, fitOf) : null;
    const meaning = (ctx || meaningFits) && reading.senses ? senseProbabilities(reading.senses, ctx, senseSettings, meaningFits) : null;
    const kept = Object.fromEntries(GROUPS.map(([key]) => [key, meaning ? applySenses(reading[key] || [], reading.tags, meaning, senseSettings) : reading[key] || []]));
    // Drop what the sentence model (or its fingerprints) says can't go in the sentence, but always
    // keep the best-fitting one (lmKeep), so a reading is never emptied (and replaced
    // by a less likely one). Reordering by fit was measured too; it didn't help.
    let floor = -Infinity;
    if (fitOf) {
      const best = [...new Set(Object.values(kept).flat())].map(fitOf).filter((f) => f !== undefined).sort((a, b) => b - a);
      floor = senseSettings.lmKeep > 0 ? Math.min(dropAt, best[senseSettings.lmKeep - 1] ?? -Infinity) : dropAt;
    }
    const lists = {};
    for (const [key] of GROUPS) {
      lists[key] = [];
      const suggestions = fitOf ? kept[key].filter((w) => !(fitOf(w) < floor)) : kept[key];
      for (const suggestion of suggestions) {
        const text = matchCase(original, inflect(suggestion, pos, form));
        if (text.toLowerCase() !== word && !lists[key].includes(text)) lists[key].push(text);
      }
    }
    const groups = arrangeGroups(lists);
    return { lemma, pos, posLabel: POS_LABELS[pos], form, groups };
  }).filter((r) => r.groups.length);

  return readings.length ? { original, readings, ...(fits && { sentenceModel: true }) } : { error: `No suggestions for “${original}”.`, original };
}
