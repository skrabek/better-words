// Measures meaning-in-context (src/senses.js) on hand-judged sentences:
// - how often the right meaning is picked (context-gold.txt and the larger,
//   meaning-only sense-gold.txt), and
// - with and without picking a meaning, how many shown suggestions fit the
//   sentence (context-gold.txt, where every suggestion is judged).
//
//   node scripts/evaluate-context.mjs            compare off / on
//   node scripts/evaluate-context.mjs --words    also each sentence, ✗ = judged wrong, ? = unjudged
//   node scripts/evaluate-context.mjs --pool     list suggestions not judged yet
//   node scripts/evaluate-context.mjs --tune     search the runtime settings
//   add --lm to any of these to include the sentence model (npm run fetch-lm first)
import { readFileSync } from "node:fs";
import { lookup } from "../src/lookup.js";
import { SENSE_SETTINGS, contextVector, senseProbabilities } from "../src/senses.js";
import { sentenceTokens } from "../src/tagger.js";
import { lemmaCandidates, inflect } from "../src/morph.js";
import { shardOf } from "../src/shared.js";
import { loaders as baseLoaders } from "./lib/node-loaders.mjs";
import { LM_SETTINGS, modelJudge, senseFits } from "./lib/sentence-model.mjs";

const useLm = process.argv.includes("--lm");
const lm = useLm ? await import("./lib/node-lm.mjs") : null;
// With --lm, the sentence model judges the suggestions (scripts/lib/sentence-model.mjs).
const judgeWith = (settings = LM_SETTINGS) => ({ ...baseLoaders, ...(lm && { judge: modelJudge(lm.scoreFit, settings) }) });
const loaders = judgeWith();

const WRONG_COST = 2;
const TOP = 5;

function loadCases(file = "scripts/data/context-gold.txt") {
  const cases = [];
  let head = null, current = null;
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.trim().startsWith("#")) return;
    const h = line.match(/^(\S.*) ([nvar])\s*$/);
    if (h) { head = { lemma: h[1], pos: h[2] }; return; }
    const s = line.match(/^ {2}(?! )(.*\[(.+?)\].*)$/);
    if (s) {
      const [before, after] = s[1].split(/\[.+?\]/);
      current = { ...head, sentence: s[1], word: s[2], before, after, right: new Set(), wrong: new Set() };
      cases.push(current);
      return;
    }
    const j = line.match(/^ {4}(right|wrong):\s*(.*)$/);
    if (!j || !current) throw new Error(`${file}:${n + 1}: can't read "${line.trim()}"`);
    for (const w of j[2].split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) current[j[1]].add(w);
  });
  return cases;
}

// Meaning-only sentences: "word pos | sentence with [word] | words that fit".
function loadSenseCases(file = "scripts/data/sense-gold.txt") {
  const out = [];
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.startsWith("#")) return;
    const m = line.match(/^(.+?) ([nvar]) \| (.*\[(.+?)\].*) \| (.+)$/);
    if (!m) throw new Error(`${file}:${n + 1}: can't read "${line.trim()}"`);
    const [before, after] = m[3].split(/\[.+?\]/);
    out.push({ lemma: m[1], pos: m[2], sentence: m[3], word: m[4], before, after, right: new Set(m[5].split(",").map((w) => w.trim())), wrong: new Set(), meaningOnly: true });
  });
  return out;
}

const judged = loadCases();
const cases = [...judged, ...loadSenseCases()];
const heldOut = (c) => cases.indexOf(c) % 2 === 1;
const space = await loaders.loadSpace();

// Did we pick the meaning that the right suggestions belong to? Only
// sentences where some meaning's own suggestions include a right one count.
async function senseAccuracy(settings, subset = () => true) {
  let hits = 0, prior = 0, n = 0;
  for (const c of cases) {
    if (!subset(c)) continue;
    const reading = (await loaders.loadShard(shardOf(c.lemma)))[c.lemma]?.find((r) => r.pos === c.pos);
    if (!reading?.senses) continue;
    const counts = reading.senses.map((_, k) => Object.entries(reading.tags).filter(([w, m]) => m & (1 << k) && c.right.has(w)).length);
    const best = Math.max(...counts);
    if (!best) continue;
    const { left, right } = sentenceTokens(c.before, c.word, c.after);
    const ctx = contextVector(space, left, right, c.word.toLowerCase(), (w) => lemmaCandidates(w).map((x) => x.lemma), settings);
    let fits = null;
    if (lm) {
      const form = lemmaCandidates(c.word.toLowerCase()).find((x) => x.lemma === c.lemma && x.pos === c.pos)?.form ?? "base";
      const shown = (w) => inflect(w, c.pos, form).toLowerCase();
      const scores = await lm.scoreFit({ before: c.before, word: c.word, after: c.after, candidates: Object.keys(reading.tags).map(shown) });
      fits = senseFits(reading, (w) => scores[shown(w)]);
    }
    const extra = fits?.map((x) => (settings.lmWeight ?? LM_SETTINGS.weight) * x) ?? null;
    const probs = ctx || extra ? senseProbabilities(reading.senses, ctx, settings, extra) : reading.senses.map((s) => s.p);
    const pick = probs.indexOf(Math.max(...probs));
    const common = reading.senses.map((s) => s.p).indexOf(Math.max(...reading.senses.map((s) => s.p)));
    n++;
    hits += counts[pick] === best;
    prior += counts[common] === best;
  }
  return { accuracy: hits / n, prior: prior / n, n };
}

async function shown(c, senses, from = loaders) {
  const result = await lookup(c.word, { before: c.before, after: c.after }, from, { senses });
  const reading = result.readings?.find((r) => r.lemma === c.lemma && r.pos === c.pos);
  return reading ? reading.groups.flatMap((g) => g.words.map((w) => w.toLowerCase())) : [];
}

async function score(senses, verbose = false, subset = () => true, from = loaders) {
  let right = 0, wrong = 0, unjudged = 0, topRight = 0, topJudged = 0, n = 0;
  for (const c of judged) {
    if (!subset(c)) continue;
    n++;
    const words = await shown(c, senses, from);
    const r = words.filter((w) => c.right.has(w)).length, x = words.filter((w) => c.wrong.has(w)).length;
    right += r;
    wrong += x;
    // The first few words people see (the panel lists groups in order).
    const top = words.filter((w) => c.right.has(w) || c.wrong.has(w)).slice(0, TOP);
    topRight += top.filter((w) => c.right.has(w)).length;
    topJudged += top.length;
    unjudged += words.length - r - x;
    if (verbose) console.log(`  ${c.sentence}\n    ${words.map((w) => (c.right.has(w) ? w : c.wrong.has(w) ? `✗${w}` : `?${w}`)).join(", ")}`);
  }
  return { right, wrong, unjudged, precision: right / Math.max(1, right + wrong), score: right - WRONG_COST * wrong, top: topRight / Math.max(1, topJudged), empty: n * TOP - topJudged };
}

const line = (label, s) => console.log(`${label.padEnd(34)} ${(100 * s.precision).toFixed(1)}% right   ${s.right} right, ${s.wrong} wrong shown   score ${s.score}   first ${TOP}: ${(100 * s.top).toFixed(1)}% right${s.unjudged ? `   ${s.unjudged} unjudged` : ""}`);

if (process.argv.includes("--pool")) {
  let total = 0;
  let last = null;
  for (const c of judged) {
    const missing = [...new Set(await shown(c, false))].filter((w) => !c.right.has(w) && !c.wrong.has(w));
    if (!missing.length) continue;
    total += missing.length;
    if (last !== c.lemma) console.log(`${c.lemma} ${c.pos}`);
    last = c.lemma;
    console.log(`  ${c.sentence}\n    ?: ${missing.join(", ")}`);
  }
  console.error(`${total} unjudged`);
} else if (process.argv.includes("--tune")) {
  // Meaning choice is tuned on even sentences and checked on odd ones.
  const tuneSet = (c) => !heldOut(c);
  let best = { ...SENSE_SETTINGS, ...(lm && { lmWeight: LM_SETTINGS.weight }) }, bestAcc = (await senseAccuracy(best, tuneSet)).accuracy;
  const SEARCH = { temperature: [0.02, 0.03, 0.05, 0.08, 0.12, 0.2], priorWeight: [0, 0.25, 0.5, 1, 1.5, 2], window: [3, 4, 6, 8, 12, 20], ...(lm && { lmWeight: [0.25, 0.5, 1, 1.5, 2, 3, 5] }) };
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (const [k, values] of Object.entries(SEARCH)) for (const v of values) {
      if (best[k] === v) continue;
      const a = (await senseAccuracy({ ...best, [k]: v }, tuneSet)).accuracy;
      if (a > bestAcc + 1e-9) { bestAcc = a; best = { ...best, [k]: v }; improved = true; console.log(`${k} = ${v} → ${(100 * a).toFixed(1)}%`); }
    }
    if (!improved) break;
  }
  console.log(JSON.stringify(best));
  for (const [label, settings] of [["Current", SENSE_SETTINGS], ["Tuned", best]]) {
    const t = await senseAccuracy(settings, tuneSet), h = await senseAccuracy(settings, heldOut);
    console.log(`${label.padEnd(8)} meaning picked right: tuning ${(100 * t.accuracy).toFixed(1)}% (of ${t.n}), held-out ${(100 * h.accuracy).toFixed(1)}% (of ${h.n}); most common meaning: ${(100 * t.prior).toFixed(1)}% / ${(100 * h.prior).toFixed(1)}%`);
  }
  line("Off", await score(false));
  for (const drop of [0.05, 0.1, 0.15, 0.2, 0.3]) line(`  current, drop < ${drop}`, await score({ ...SENSE_SETTINGS, drop }));
  if (lm) {
    for (const drop of [-Infinity, -12, -10, -9, -8, -7]) line(`  current, fit < ${drop}`, await score(SENSE_SETTINGS, false, () => true, judgeWith({ ...LM_SETTINGS, drop })));
  } else if (await loaders.loadFitBasis()) {
    // The fit fingerprints' cutoff: tuned on even sentences, checked on odd ones.
    const tuneSet = (c) => judged.indexOf(c) % 2 === 0, held = (c) => judged.indexOf(c) % 2 === 1;
    for (const fitDrop of [-Infinity, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2]) {
      line(`  fingerprint < ${fitDrop}, tuning`, await score({ ...SENSE_SETTINGS, fitDrop }, false, tuneSet));
      line(`  fingerprint < ${fitDrop}, held-out`, await score({ ...SENSE_SETTINGS, fitDrop }, false, held));
    }
  }
} else {
  const verbose = process.argv.includes("--words");
  const acc = await senseAccuracy(SENSE_SETTINGS);
  console.log(`${cases.length} sentences (${judged.length} fully judged); meaning picked right in ${(100 * acc.accuracy).toFixed(1)}% of ${acc.n} (most common meaning: ${(100 * acc.prior).toFixed(1)}%)`);
  line("Off (all suggestions)", await score(false));
  line("Meaning from context", await score(SENSE_SETTINGS, verbose));
}
lm?.saveCache();
