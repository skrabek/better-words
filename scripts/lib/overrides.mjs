// Hand fixes applied at build time: scripts/data/overrides.txt, plus every
// word judged "bad" in the gold set (scripts/data/gold.txt). The ranking is
// tuned and evaluated without these, so they can't hide ranking problems.
import { readFileSync } from "node:fs";
import { loadGold } from "./gold.mjs";

/** @returns {Map<string, { none: boolean, remove: Set<string>, listed: Set<string>, line?: number }>} "lemma|pos" -> fix; `listed` holds the words from overrides.txt */
export function loadOverrides(file = "scripts/data/overrides.txt") {
  const fixes = new Map();
  const get = (key) => {
    if (!fixes.has(key)) fixes.set(key, { none: false, remove: new Set(), listed: new Set() });
    return fixes.get(key);
  };
  readFileSync(file, "utf8").split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.startsWith("#")) return;
    const m = line.match(/^(.+?) ([nvar]):\s*(.+)$/);
    if (!m) throw new Error(`${file}:${n + 1}: can't read "${line}"`);
    const fix = get(`${m[1]}|${m[2]}`);
    fix.line = n + 1;
    if (m[3].trim() === "none") { fix.none = true; return; }
    for (const item of m[3].split(",").map((s) => s.trim()).filter(Boolean)) {
      if (!item.startsWith("-")) throw new Error(`${file}:${n + 1}: "${item}" should start with "-"`);
      fix.remove.add(item.slice(1).trim());
      fix.listed.add(item.slice(1).trim());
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

/** Applies a fix to one reading's groups; returns null when nothing is left. */
export function applyOverride(groups, fix) {
  if (!groups || !fix) return groups;
  if (fix.none) return null;
  const out = {};
  for (const [name, words] of Object.entries(groups)) {
    const kept = words.filter((w) => !fix.remove.has(w));
    if (kept.length) out[name] = kept;
  }
  return Object.keys(out).length ? out : null;
}
