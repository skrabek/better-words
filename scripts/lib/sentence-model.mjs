// The sentence model as lookup()'s judge, for build-time scripts
// (evaluation, and labelling what the fit fingerprints are distilled from).
// The extension doesn't use it: it ships the fingerprints instead.
//
//   const loaders = { ...baseLoaders, judge: modelJudge(scoreFit) };
//
// scoreFit is scripts/lib/node-lm.mjs's (fill-in-the-blank scores from
// scripts/lib/fit.mjs) or a stand-in in tests.
import { GROUPS } from "../../src/shared.js";
import { UNFIT } from "./fit.mjs";

/** Tuned with scripts/evaluate-context.mjs --lm --tune and scripts/evaluate-pos.mjs --lm --search. */
export const LM_SETTINGS = {
  weight: 1.5, // how much the model's scores count toward which meaning is picked
  drop: -9, // suggestions it scores below this (log-probability per piece) are dropped
  readingWeight: 1, // how much the fit of a reading's best few words counts toward which reading opens first
  readings: 3, // how many of the likeliest readings it judges
  readingFitWords: 3
};

/**
 * How well each meaning fits the sentence by the model: the best score
 * among the suggestions tagged with that meaning. Null when none was scored.
 * @param {(word: string) => number | undefined} fitOf
 * @returns {number[] | null}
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
 * lookup()'s `judge` loader: the model scores the likeliest readings'
 * suggestions as they'd appear in the sentence ("ran" → "sprinted"). How
 * well each reading's best few fit counts toward which reading opens first
 * (in "we went to the fair", carnival fits and reasonable doesn't); the
 * first reading's suggestions are then dropped below `drop`, and its
 * meaning is picked with the model's help.
 * @param {(request: { before: string, word: string, after: string, candidates: string[] }) => Promise<Record<string, number> | null>} scoreFit
 */
export function modelJudge(scoreFit, settings = LM_SETTINGS) {
  return async ({ before, word, after, readings, shown }) => {
    const judged = readings.slice(0, settings.readings);
    const wordsOf = ({ pos, form, reading }) => [...new Set(GROUPS.flatMap(([key]) => reading[key] || []))].map((w) => shown(w, pos, form));
    const fits = await scoreFit({ before, word, after, candidates: [...new Set(judged.flatMap(wordsOf))] });
    if (!fits) return null;
    let ranked = readings;
    if (judged.length > 1 && settings.readingWeight) {
      for (const r of judged) {
        const best = wordsOf(r).map((w) => fits[w]).filter((f) => f !== undefined).sort((a, b) => b - a).slice(0, settings.readingFitWords);
        r.score += settings.readingWeight * (best.length ? best.reduce((s, f) => s + f, 0) / best.length : UNFIT);
      }
      ranked = [...judged.sort((a, b) => b.score - a.score), ...readings.slice(settings.readings)];
    }
    return {
      ranked,
      dropAt: settings.drop,
      fitOf: ({ pos, form }) => (w) => fits[shown(w, pos, form)],
      meaningScores: (reading, fitOf) => senseFits(reading, fitOf)?.map((x) => settings.weight * x) ?? null
    };
  };
}
