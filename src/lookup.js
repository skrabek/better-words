// Runtime lookup: selection text -> ready-to-show suggestions, inflected to
// fit the sentence. Pure apart from the loaders, which the caller provides
// (fetch in the extension, fs in tests), so this runs anywhere.
import { lemmaCandidates, inflect, matchCase, isGradable, pastIsParticiple } from "./morph.js";
import { shardOf, GROUPS, POS_LABELS } from "./shared.js";
import { posProbabilities, sentenceTokens } from "./tagger.js";
import { contextVector, senseProbabilities, applySenses, projectContext, fitScore, SENSE_SETTINGS } from "./senses.js";

// How strongly the tagger's reading of the sentence outweighs how common
// each reading is. Tuned with scripts/evaluate-pos.mjs.
export const TAGGER_WEIGHT = 6;
const MAX_PHRASE_WORDS = 3;
// Below this share of noun/verb/adjective/adverb, the selection is taken to
// be a function word in its sentence.
const FUNCTION_WORD_BELOW = 0.2;
// How sure the tagger must be that a capitalized word is a name ("I met
// Bill"): more so at the start of a sentence, where every word is capitalized.
const NAME_ABOVE = 0.5, NAME_AT_START_ABOVE = 0.9;
// A verb followed by one of these may be a phrasal verb ("give up"); if the
// index has the phrase, it's offered first, ahead of the verb alone.
export const PARTICLES = new Set("about across after along around at away back by down for forth in into off on out over through to together under up with".split(" "));
const PHRASE_BONUS = 0.5;

// Which group keeps a word that qualifies for several. Strength scales and
// Simpler are the most reliable signals; the best few Closest matches come
// next, so the top of the list is never drained; then the other intents.
const OWNERSHIP = ["stronger", "softer", "simpler", "closest:top", "formal", "casual", "precise", "closest", "angle"];
const CLOSEST_TOP = 3;
const DETERMINERS = new Set("a an the this that these those my your his her its our their some any no every each another which what whose".split(" "));
const VERB_CUES = new Set("to will would can could shall should may might must do does did don't doesn't didn't can't won't wouldn't couldn't shouldn't i you we they he she it".split(" "));
const ADJ_CUES = new Set("very so too quite rather really extremely more most less least pretty fairly is are was were be been being am seems seemed looks looked feels felt become became remain remained".split(" "));
// Words before an "-ed" form that make it a participle: "was smashed",
// "has said", "the broken window" (not "that", which can start a clause:
// "the storm that smashed it").
const PARTICIPLE_CUES = new Set("have has had having 've 'd am is are was were be been being 's 're 'm get gets got gotten getting the a an this these those my your his her its our their".split(" "));
const PARTICIPLE_SKIP = new Set("not n't never just already also still ever recently once newly all".split(" "));
// "it's", "let's", "there's": the "'s" belongs to a small word, not a noun.
const CONTRACTION_HOSTS = new Set("it he she that what who where when how why there here this let everyone everybody someone somebody nobody".split(" "));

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
 * A possessive ("dog's", "dogs’") is looked up without its ending, which
 * is kept as `suffix` and added back to every suggestion: "puppy's".
 * @returns {{ word: string, original: string, core: string, suffix: string } | { error: string, original?: string }}
 */
export function normalizeSelection(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  const [, core = "", suffix = ""] = text.match(/^[^\p{L}]*(.*?)(['’]s?)?[^\p{L}]*$/iu) || [];
  const original = core + suffix;
  if (!core) return { error: "Select a word to find alternatives." };
  // Up to three words: phrases like "give up" or "point of view".
  if (core.split(" ").length > MAX_PHRASE_WORDS) return { error: "Select a word or a short phrase (up to three words) to find alternatives." };
  if (core.length > 40) return { error: "That selection is too long to look up." };
  const word = core.toLowerCase().replace(/’/g, "'");
  if (/^['’]s/i.test(suffix) && CONTRACTION_HOSTS.has(word)) return { error: `No alternatives for “${original}”.`, original };
  return { word, original, core, suffix };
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

/** Whether the words before an "-ed" form make it a participle ("was smashed"), skipping adverbs ("has already said"). */
function participleContext(left) {
  for (let i = left.length - 1, seen = 0; i >= 0 && seen < 4; i--, seen++) {
    const w = left[i].toLowerCase().replace(/’/g, "'");
    if (PARTICIPLE_CUES.has(w)) return true;
    if (!PARTICIPLE_SKIP.has(w) && !/ly$/.test(w)) return false;
  }
  return false;
}

/**
 * A capitalized word the tagger takes for a name, on its own: next to
 * another capitalized word it's part of a longer name or title ("Customer
 * Service", "Upper Egypt"), and in a Title Case line every word is.
 */
function looksLikeName(core, probs, tokens) {
  if (!probs || !/^\p{Lu}\p{Ll}/u.test(core)) return false;
  const words = (list) => list.filter((t) => /^\p{L}/u.test(t));
  const left = words(tokens.left), right = words(tokens.right);
  const capitalized = (t) => /^\p{Lu}/u.test(t);
  // (The first word of a sentence is capitalized anyway: "Thanks Mark".)
  if ((left.length > 1 && capitalized(left.at(-1))) || (right.length && capitalized(right[0]))) return false;
  // A heading or fragment with no lowercase words ("Cotton Candy") isn't a sentence to judge.
  if (![...left, ...right].some((t) => /^\p{Ll}/u.test(t))) return false;
  const neighbours = [...left.slice(1).slice(-3), ...right.slice(0, 3)].filter((t) => t.length > 3);
  if (neighbours.length && neighbours.filter(capitalized).length * 2 >= neighbours.length) return false;
  return probs.name > (left.length ? NAME_ABOVE : NAME_AT_START_ABOVE);
}

/**
 * @typedef {{ key: string, keys: string[], label: string, words: string[] }} Group a row of the panel
 * @typedef {{ lemma: string, pos: string, posLabel: string, form: string, phrase?: string, extend?: number, groups: Group[] }} Reading
 *   `extend`: how many characters after the selection the reading also replaces (a phrasal verb's
 *   particle: " up" in "give up"); `phrase`: what it covers
 * @typedef {{ original: string, readings: Reading[], error?: undefined }
 *   | { error: string, original?: string, readings?: undefined }} LookupResult
 *
 * @typedef {object} Loaders
 * @property {(shardId: number) => Promise<Record<string, object[]>>} loadShard
 * @property {() => Promise<object>} [loadTagger] the part-of-speech model; without it, simple word rules decide
 * @property {() => Promise<object>} [loadSpace] the context vectors (src/senses.js); without them, no meaning is picked
 * @property {() => Promise<Float32Array | null>} [loadFitBasis] the projection for fit fingerprints
 *   (data/fit-basis.bin); without it, suggestions aren't checked against the sentence
 * @property {(request: object) => Promise<object | null>} [judge] build-time scripts only: something that
 *   judges the suggestions instead of the fingerprints (scripts/lib/sentence-model.mjs)
 */

/**
 * @param {string} rawSelection
 * @param {{ before?: string, after?: string }} context text around the selection
 * @param {Loaders} loaders
 * @param {{ taggerWeight?: number, senses?: typeof SENSE_SETTINGS | false }} [options] for tuning
 * @returns {Promise<LookupResult>}
 */
export async function lookup(rawSelection, context = {}, loaders, options = {}) {
  const { loadShard, loadTagger, loadSpace, loadFitBasis, judge } = loaders;
  const { taggerWeight = TAGGER_WEIGHT, senses: senseSettings = SENSE_SETTINGS } = options;
  // (With meanings off, nothing below reads these: there's no context vector.)
  const settings = senseSettings || SENSE_SETTINGS;
  const selection = normalizeSelection(rawSelection);
  if ("error" in selection) return { error: selection.error, original: selection.original };
  const { word, original, core, suffix } = selection;

  const hasContext = Boolean(context.before?.trim() || context.after?.trim());
  // The sentence keeps the selection's "'s", so "dog's bowl" reads as a noun.
  const tokens = hasContext ? sentenceTokens(context.before || "", original, context.after || "") : null;

  // A phrasal verb: the selected verb and the particle after it ("give" in "give up").
  const particle = !word.includes(" ") && !suffix && tokens?.right[0]?.toLowerCase();
  const particleText = PARTICLES.has(particle) ? (context.after || "").match(new RegExp(`^\\s+${particle}(?![\\p{L}'’-])`, "iu"))?.[0] : null;
  const candidates = [...lemmaCandidates(word), ...(particleText ? lemmaCandidates(`${word} ${particle}`).filter((c) => c.pos === "v").map((c) => ({ ...c, extend: particleText.length })) : [])];
  const shards = new Map();
  await Promise.all([...new Set(candidates.map((c) => shardOf(c.lemma)))].map(async (id) => shards.set(id, await loadShard(id))));

  const [tagger, space, fitBasis] = hasContext ? await Promise.all([loadTagger?.(), senseSettings && loadSpace?.(), senseSettings && !judge && loadFitBasis?.()]) : [];
  const probs = tagger && posProbabilities(tagger, tokens);
  const coreTokens = tokens && sentenceTokens("", core, "").target;
  // "can" in "I can go" or "the" in "the dog": nothing to suggest.
  // (Phrases are judged as a whole, not by their first word: "of course".)
  if (probs && coreTokens.length === 1 && probs.n + probs.v + probs.a + probs.r < FUNCTION_WORD_BELOW) return { error: `No alternatives for “${original}” here: it's a function word.`, original };
  if (coreTokens?.length === 1 && looksLikeName(core, probs, tokens)) return { error: `No alternatives for “${original}”: it looks like a name.`, original };
  const contextScore = (pos, form) => (probs ? taggerWeight * probs[pos] : contextBoost(pos, form, context));
  const baseForms = (w) => lemmaCandidates(w).map((c) => c.lemma);
  const ctx = space && contextVector(space, tokens.left, tokens.right, word, baseForms, settings);
  const participle = tokens && participleContext(tokens.left);

  const found = new Map(); // "lemma|pos" -> best reading
  for (const cand of candidates) {
    const entry = shards.get(shardOf(cand.lemma))?.[cand.lemma];
    if (!entry) continue;
    // "-ed" forms are past or participle: "was smashed" → "broken", not "broke".
    const form = cand.pos === "v" && cand.form === "past" && participle && pastIsParticiple(cand.lemma.split(" ")[0]) ? "pp" : cand.form;
    entry.forEach((reading, order) => {
      if (reading.pos !== cand.pos) return;
      // "'s" and "s'" only follow nouns here (possessive, or "the dog's barking").
      if (suffix && reading.pos !== "n") return;
      // Prefer the reading the dictionary ranks first, the more common word,
      // the exact word over an inflection, and whatever the context suggests.
      const score = reading.zipf - order * 0.8 + (form === "base" ? 0.4 : 0) + contextScore(cand.pos, form);
      const key = `${cand.lemma}|${cand.pos}`;
      if (!found.has(key) || found.get(key).score < score) found.set(key, { ...cand, form, reading, score });
    });
  }
  // A phrasal verb opens first when the word is read as a verb at all.
  for (const r of found.values()) {
    if (!r.extend) continue;
    const verb = found.get(`${r.lemma.split(" ")[0]}|v`);
    r.score = verb ? verb.score + PHRASE_BONUS : -Infinity;
    if (!verb) found.delete(`${r.lemma}|${r.pos}`);
  }
  const shown = (suggestion, pos, form) => inflect(suggestion, pos, form).toLowerCase();
  // A reading whose only suggestion is the word itself has nothing to offer
  // ("run for" → "run"); left in, it would take first place, and with it the
  // fingerprints, from the reading that does.
  const offers = ({ pos, form, reading }) => GROUPS.some(([key]) => (reading[key] || []).some((s) => shown(s, pos, form) !== word));
  let ranked = [...found.values()].filter(offers).sort((a, b) => b.score - a.score);
  if (!ranked.length) return { error: `No suggestions for “${original}”.`, original };
  // A build-time judge (the sentence model) can re-rank the readings and
  // score the likeliest one's suggestions; the extension uses the fit
  // fingerprints for that instead.
  const judged = judge && hasContext && senseSettings
    ? await judge({ before: context.before || "", word: original, after: context.after || "", readings: ranked, shown }).catch(() => null)
    : null;
  if (judged?.ranked) ranked = judged.ranked;
  const projected = !judged && ctx && fitBasis ? projectContext(fitBasis, ctx) : null;

  const readings = ranked.map(({ lemma, pos, form, reading, extend }, n) => {
    const prints = n === 0 && projected && reading.fits;
    const fitOf = n === 0 && judged ? judged.fitOf(ranked[0]) : prints ? (w) => (Object.hasOwn(prints, w) ? fitScore(prints[w], projected) : undefined) : null;
    const dropAt = judged ? judged.dropAt : settings.fitDrop;
    // Follow the meaning the sentence is using, when the word has several.
    const meaningScores = n === 0 && judged?.meaningScores && reading.senses ? judged.meaningScores(reading, fitOf) : null;
    const meaning = (ctx || meaningScores) && reading.senses ? senseProbabilities(reading.senses, ctx, settings, meaningScores) : null;
    const kept = Object.fromEntries(GROUPS.map(([key]) => [key, meaning ? applySenses(reading[key] || [], reading.tags, meaning, settings) : reading[key] || []]));
    // Drop what the fingerprints (or a judge) say can't go in the sentence,
    // but always keep the best-fitting one (keepBest), so a reading is never
    // emptied (and replaced by a less likely one). Reordering by fit was
    // measured too; it didn't help.
    let floor = -Infinity;
    if (fitOf) {
      const best = [...new Set(Object.values(kept).flat())].map(fitOf).filter((f) => f !== undefined).sort((a, b) => b - a);
      floor = settings.keepBest > 0 ? Math.min(dropAt, best[settings.keepBest - 1] ?? -Infinity) : dropAt;
    }
    // "the best day" → "the greatest day", not "the most superb day".
    const compares = pos === "a" && (form === "cmp" || form === "sup");
    const lists = {};
    for (const [key] of GROUPS) {
      lists[key] = [];
      const suggestions = fitOf ? kept[key].filter((w) => !(fitOf(w) < floor)) : kept[key];
      for (const suggestion of suggestions) {
        if (compares && !isGradable(suggestion)) continue;
        const inflected = matchCase(core, inflect(suggestion, pos, form));
        const text = inflected + suffix;
        if (inflected.toLowerCase().replace(/’/g, "'") !== word && !lists[key].includes(text)) lists[key].push(text);
      }
    }
    const groups = arrangeGroups(lists);
    return { lemma, pos, posLabel: POS_LABELS[pos], form, ...(extend && { extend, phrase: original + (context.after || "").slice(0, extend) }), groups };
  }).filter((r) => r.groups.length);

  return readings.length ? { original, readings } : { error: `No suggestions for “${original}”.`, original };
}
