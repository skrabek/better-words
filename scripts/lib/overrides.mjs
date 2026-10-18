// Hand fixes applied at build time: scripts/data/overrides.txt, plus every
// word judged "bad" in the gold set (scripts/data/gold.txt). The ranking is
// tuned and evaluated without these, so they can't hide ranking problems.
import { readFileSync } from "node:fs";
import { loadGold } from "./gold.mjs";

/**
 * @returns {Map<string, { none: boolean, remove: Set<string>, listed: Set<string>, add: Array<{ word: string, meaning?: string }>, line?: number }>}
 *   "lemma|pos" -> fix; `listed` holds the words removed in overrides.txt
 */
export function loadOverrides(file = "scripts/data/overrides.txt") {
  const fixes = new Map();
  const get = (key) => {
    if (!fixes.has(key)) fixes.set(key, { none: false, remove: new Set(), listed: new Set(), add: [] });
    return fixes.get(key);
  };
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.startsWith("#")) return;
    const m = line.match(/^(.+?) ([nvar])(?: \[(.+?)\])?:\s*(.+)$/);
    if (!m) throw new Error(`${file}:${n + 1}: can't read "${line}"`);
    const [, lemma, pos, meaning, items] = m;
    const fix = get(`${lemma}|${pos}`);
    fix.line = n + 1;
    if (items.trim() === "none") { fix.none = true; return; }
    for (const item of items.split(",").map((s) => s.trim()).filter(Boolean)) {
      const word = item.slice(1).trim();
      if (item.startsWith("+")) fix.add.push({ word, meaning });
      else if (item.startsWith("-") && !meaning) {
        fix.remove.add(word);
        fix.listed.add(word);
      } else throw new Error(`${file}:${n + 1}: "${item}" should start with ${meaning ? '"+"' : '"-" or "+"'}`);
    }
  });
  for (const [key, labels] of loadGold()) for (const [word, bucket] of labels) if (bucket === "bad") get(key).remove.add(word);
  return fixes;
}

/** Entries in overrides.txt that match nothing (probably typos). */
export function staleOverrides(fixes, rawGroupsOf) {
  const stale = [];
  for (const [key, fix] of fixes) {
    if (!fix.line) continue;
    const raw = rawGroupsOf(key);
    if (!raw) { stale.push(`line ${fix.line}: no reading "${key.replace("|", " ")}"`); continue; }
    const shown = new Set(Object.values(raw).flat());
    const missing = [...fix.listed].filter((w) => !shown.has(w));
    if (missing.length) stale.push(`line ${fix.line}: ${key.replace("|", " ")} never shows ${missing.join(", ")}`);
  }
  return stale;
}

/**
 * Applies a fix to one reading's groups; returns null when nothing is left.
 * Added words go at the end of Closest; when the sentence uses their
 * meaning, meaning-in-context moves them to the front.
 */
export function applyOverride(groups, fix) {
  if (!fix) return groups;
  if (fix.none) return null;
  const out = {};
  for (const [name, words] of Object.entries(groups || {})) {
    const kept = words.filter((w) => !fix.remove.has(w));
    if (kept.length) out[name] = kept;
  }
  const shown = new Set(Object.values(out).flat());
  const added = [...new Set(fix.add.map((a) => a.word))].filter((w) => !shown.has(w));
  if (added.length) out.closest = [...(out.closest || []), ...added];
  return Object.keys(out).length ? out : null;
}
