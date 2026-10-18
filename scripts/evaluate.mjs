// Measures suggestion quality against the hand-judged gold set
// (scripts/data/gold.txt), on exactly the rows the panel would show.
//
//   node scripts/evaluate.mjs              summary per group, tuning and held-out halves
//   node scripts/evaluate.mjs --words      also every headword, with ✗ wrong, ~ partly right, ? unjudged
//   node scripts/evaluate.mjs --tune       search the ranking parameters on the tuning half
//   node scripts/evaluate.mjs --fixes      include the hand fixes (overrides.txt and gold "bad"
//                                          words); by default only the ranking itself is measured
//
// Score = right − 2 × wrong: a word is worth showing only if it's right at
// least two times in three.
import { loadLexicon } from "./lib/lexicon.mjs";
import { loadGold, judge, isHeldOut } from "./lib/gold.mjs";
import { groupsFor, DEFAULT_PARAMS } from "./lib/ranking.mjs";
import { loadOverrides, applyOverride } from "./lib/overrides.mjs";
import { arrangeGroups } from "../src/lookup.js";
import { GROUPS } from "../src/shared.js";

const WRONG_COST = 2;
const gold = loadGold();
const lex = loadLexicon();
const entries = [...gold].filter(([key]) => lex.wn.index.has(key));
const fixes = process.argv.includes("--fixes") ? loadOverrides() : new Map();

function evaluate(params, subset = () => true) {
  const byGroup = Object.fromEntries(GROUPS.map(([key]) => [key, { credit: 0, judged: 0, bad: 0, shown: 0, unjudged: 0 }]));
  const rows = [];
  let empty = 0;
  for (const [key, labels] of entries) {
    if (!subset(key)) continue;
    const [lemma, pos] = key.split("|");
    const shown = Object.fromEntries(arrangeGroups(applyOverride(groupsFor(lex, lemma, pos, params), fixes.get(key)) || {}).map((g) => [g.key, g.words]));
    if (!Object.keys(shown).length) empty++;
    const judged = judge(shown, labels);
    for (const [group, r] of Object.entries(judged)) {
      const t = byGroup[group];
      t.credit += r.credit;
      t.judged += r.judged;
      t.bad += r.bad;
      t.shown += r.judged + r.unjudged.length;
      t.unjudged += r.unjudged.length;
    }
    rows.push({ key, judged });
  }
  const total = Object.values(byGroup).reduce((a, t) => ({ credit: a.credit + t.credit, judged: a.judged + t.judged, bad: a.bad + t.bad, unjudged: a.unjudged + t.unjudged }), { credit: 0, judged: 0, bad: 0, unjudged: 0 });
  return { byGroup, total, rows, empty, score: total.credit - WRONG_COST * total.bad };
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "  –  ");
function report(label, result) {
  const { total } = result;
  const n = result.rows.length;
  console.log(`\n${label}: ${n} words, precision ${pct(total.credit, total.judged)}, ${(total.credit / n).toFixed(1)} right and ${(total.bad / n).toFixed(1)} wrong per word, score ${result.score.toFixed(0)}${total.unjudged ? `, ${total.unjudged} unjudged` : ""}${result.empty ? `, ${result.empty} with no suggestions` : ""}`);
  for (const [key, name] of GROUPS) {
    const t = result.byGroup[key];
    if (t.shown) console.log(`  ${name.padEnd(14)} ${pct(t.credit, t.judged).padStart(6)}  (${t.shown} shown, ${t.bad} wrong)`);
  }
}

function summarize(params) {
  const tune = evaluate(params, (k) => !isHeldOut(k));
  const held = evaluate(params, isHeldOut);
  report("Tuning half", tune);
  report("Held-out half", held);
  return { tune, held };
}

// Coordinate search: improve one parameter at a time, a few rounds.
const SEARCH = {
  vecWeight: [0, 1, 2, 3, 4, 5, 6, 8],
  minVecClose: [-1, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3],
  minVecPrecise: [-1, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35],
  minVecAngle: [-1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45],
  minSimilarRel: [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4],
  similarVecPass: [2, 0.6, 0.5, 0.45, 0.4, 0.35],
  vecMissing: [0, 0.2, 0.3, 0.4],
  minCloseSim: [0.1, 0.2, 0.3, 0.45],
  relWeight: [0, 0.15, 0.3, 0.6],
  similarFactor: [0.25, 0.4, 0.55, 0.7],
  commonFloor: [0.2, 0.35, 0.5, 0.7],
  fallbackRel: [0.5, 0.8, 1.2]
};

if (process.argv.includes("--tune")) {
  let best = { ...DEFAULT_PARAMS };
  let bestScore = evaluate(best, (k) => !isHeldOut(k)).score;
  console.log(`start: ${bestScore.toFixed(1)}`);
  for (let round = 1; round <= 3; round++) {
    let improved = false;
    for (const [name, values] of Object.entries(SEARCH)) {
      for (const value of values) {
        if (value === best[name]) continue;
        const trial = { ...best, [name]: value };
        const score = evaluate(trial, (k) => !isHeldOut(k)).score;
        if (score > bestScore + 0.25) {
          bestScore = score;
          best = trial;
          improved = true;
          console.log(`round ${round}: ${name} = ${value} → ${score.toFixed(1)}`);
        }
      }
    }
    if (!improved) break;
  }
  const changed = Object.fromEntries(Object.entries(best).filter(([k, v]) => DEFAULT_PARAMS[k] !== v));
  console.log(`\nBest settings (vs DEFAULT_PARAMS): ${JSON.stringify(changed)}`);
  console.log("\n=== Current DEFAULT_PARAMS ===");
  summarize(DEFAULT_PARAMS);
  console.log("\n=== Tuned ===");
  summarize(best);
} else {
  const { tune, held } = summarize(DEFAULT_PARAMS);
  if (process.argv.includes("--words")) {
    for (const { key, judged } of [...tune.rows, ...held.rows].sort((a, b) => a.key.localeCompare(b.key))) {
      console.log(`\n${key}`);
      for (const [group, r] of Object.entries(judged)) console.log(`  ${group.padEnd(9)} ${r.marked.join(", ")}`);
    }
  }
}
