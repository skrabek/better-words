// The hand-judged gold set (scripts/data/gold.txt) and how suggestions are
// scored against it. Format, one headword per block:
//
//   big a
//     same: large, huge, …        can replace it in a common sense
//     narrower: …                 a more specific kind of it
//     related: …                  a different angle on it, not a swap
//     bad: …                      wrong, rare-sense, odd or misleading
//
// Unlisted words are "unjudged": reported, never silently counted.
import { readFileSync } from "node:fs";

const FILE = "scripts/data/gold.txt";
const BUCKETS = ["same", "narrower", "related", "bad"];

/** @returns {Map<string, Map<string, string>>} "lemma|pos" -> word -> bucket */
export function loadGold(file = FILE) {
  const gold = new Map();
  let current = null;
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.trim().startsWith("#")) return;
    const head = line.match(/^(\S.*?) ([nvar])\s*$/);
    if (head) {
      current = new Map();
      gold.set(`${head[1]}|${head[2]}`, current);
      return;
    }
    const m = line.match(/^\s+(\w+):\s*(.*)$/);
    if (!m || !current || !BUCKETS.includes(m[1])) throw new Error(`${file}:${n + 1}: can't read "${line.trim()}"`);
    for (const word of m[2].split(",").map((w) => w.trim()).filter(Boolean)) current.set(word, m[1]);
  });
  return gold;
}

// What each bucket is worth in each group (1 = right, 0 = wrong).
const CREDIT = {
  closest: { same: 1, narrower: 0.5 },
  simpler: { same: 1, narrower: 0.5 },
  formal: { same: 1, narrower: 0.5 },
  casual: { same: 1, narrower: 0.5 },
  stronger: { same: 1, narrower: 1 },
  softer: { same: 1, narrower: 1 },
  precise: { same: 1, narrower: 1 },
  angle: { same: 1, narrower: 1, related: 1 }
};

/** Scores one headword's groups. */
export function judge(groups, labels) {
  const perGroup = {};
  for (const [group, words] of Object.entries(groups || {})) {
    const r = (perGroup[group] = { credit: 0, judged: 0, bad: 0, unjudged: [], marked: [] });
    for (const w of words) {
      const bucket = labels.get(w);
      if (!bucket) { r.unjudged.push(w); r.marked.push(`?${w}`); continue; }
      const credit = CREDIT[group][bucket] || 0;
      r.judged++;
      r.credit += credit;
      if (credit === 0) r.bad++;
      r.marked.push(credit === 1 ? w : credit > 0 ? `~${w}` : `✗${w}`);
    }
  }
  return perGroup;
}

/** Deterministic half split so tuning can be checked on words it never saw. */
export const isHeldOut = (key) => [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 2 === 1;
