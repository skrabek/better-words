// Lists words the ranking could show for gold-set headwords that aren't
// judged yet, pooled across a range of settings (so tuning can't reach an
// unjudged word). Paste the output into scripts/data/gold.txt and sort each
// word into a bucket.
//
// Usage: node scripts/gold-pool.mjs [--only word,word]
import { loadLexicon } from "./lib/lexicon.mjs";
import { loadGold } from "./lib/gold.mjs";
import { groupsFor, DEFAULT_PARAMS } from "./lib/ranking.mjs";

export const POOL_SETTINGS = [
  {},
  { vecWeight: 0.5, minVecClose: 0.1, minVecPrecise: 0.1, minVecAngle: 0.15 },
  { vecWeight: 1, minVecClose: 0.2, minVecPrecise: 0.2, minVecAngle: 0.25, relWeight: 0.1, minCloseSim: 0.1 },
  { vecWeight: 2, minVecClose: 0.3, minVecPrecise: 0.25, minVecAngle: 0.3, similarFactor: 0.7, mobyWeight: 0 },
  { vecWeight: 6, minVecClose: 0, minVecPrecise: 0.1, minVecAngle: 0.1, commonFloor: 0.9 }
].map((p) => ({ ...DEFAULT_PARAMS, capBonus: 4, ...p }))
  .concat({ ...DEFAULT_PARAMS, capBonus: 4 }); // whatever is current

const onlyArg = process.argv.indexOf("--only");
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(",")) : null;
const gold = loadGold();
const lex = loadLexicon();
let missing = 0;
for (const [key, labels] of gold) {
  const [lemma, pos] = key.split("|");
  if (only && !only.has(lemma)) continue;
  if (!lex.wn.index.has(`${lemma}|${pos}`)) { console.log(`# ${key}: not in WordNet`); continue; }
  const pool = new Set();
  for (const params of POOL_SETTINGS) for (const words of Object.values(groupsFor(lex, lemma, pos, params) || {})) words.forEach((w) => pool.add(w));
  const unjudged = [...pool].filter((w) => !labels.has(w)).sort();
  if (!unjudged.length) continue;
  missing += unjudged.length;
  console.log(`${lemma} ${pos}\n  ?: ${unjudged.join(", ")}`);
}
console.error(`${missing} unjudged words`);
