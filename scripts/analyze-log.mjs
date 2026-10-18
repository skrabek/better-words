// Turns an exported usage log (toolbar popup → Private usage log → Export)
// into a report: how often lookups found nothing, which words you look up,
// which groups you pick from and how far down the list, and the lookups you
// closed without choosing anything — the likeliest bad suggestions.
//
// Usage: node scripts/analyze-log.mjs better-words-log-YYYY-MM-DD.json [--all]
//        (--all lists every closed-without-choosing lookup, not just 25)
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/analyze-log.mjs <exported log .json> [--all]");
  process.exit(1);
}
const { entries = [] } = JSON.parse(readFileSync(file, "utf8"));
if (!entries.length) {
  console.log("The log is empty.");
  process.exit(0);
}

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "–");
const count = (items) => [...items.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
const list = (pairs, n = 15) => pairs.slice(0, n).map(([k, v]) => `${k} (${v})`).join(", ") || "none";

const first = entries[0].at.slice(0, 10), last = entries.at(-1).at.slice(0, 10);
const found = entries.filter((e) => e.found);
const outcomes = entries.map((e) => e.outcome?.action ?? "no outcome recorded");
const picks = entries.filter((e) => ["replace", "copy", "preview"].includes(e.outcome?.action));

console.log(`${entries.length} lookups, ${first} to ${last} (${list(count(entries.map((e) => e.source)))})\n`);

console.log("## Coverage");
console.log(`Suggestions found: ${pct(found.length, entries.length)}`);
const notFound = entries.filter((e) => !e.found);
console.log(`No suggestions for: ${list(count(notFound.map((e) => e.text.toLowerCase())), 30)}`);
console.log(`(Of those, ${notFound.filter((e) => /function word/.test(e.error || "")).length} were function words like "can" or "the".)\n`);

console.log("## What happened after a lookup");
for (const [action, n] of count(outcomes)) console.log(`${action.padEnd(22)} ${pct(n, entries.length).padStart(6)}  (${n})`);
const withSuggestions = found.length;
console.log(`A word was chosen in ${pct(picks.length, withSuggestions)} of lookups that had suggestions.\n`);

console.log("## Which groups the chosen words came from");
for (const [group, n] of count(picks.map((e) => e.outcome.group || "unknown"))) console.log(`${group.padEnd(22)} ${pct(n, picks.length).padStart(6)}  (${n})`);

// Position of the chosen word in the panel's reading order: how far you
// had to look. Low numbers mean the ranking put good words first.
const positions = picks.map((e) => Object.values(e.shown || {}).flat().indexOf(e.outcome.word) + 1).filter((p) => p > 0);
if (positions.length) {
  const sorted = [...positions].sort((a, b) => a - b);
  console.log(`\nChosen word's position in the panel: median ${sorted[Math.floor(sorted.length / 2)]}, first 3 in ${pct(positions.filter((p) => p <= 3).length, positions.length)} of picks`);
}
console.log(`Part of speech of chosen lookups: ${list(count(picks.map((e) => e.pos || "?")))}\n`);

console.log("## Most looked-up words");
console.log(list(count(entries.map((e) => (e.lemma || e.text).toLowerCase())), 40), "\n");

console.log("## Closed without choosing (worth reviewing: were the suggestions wrong?)");
const closed = entries.filter((e) => e.found && e.outcome?.action === "closed");
for (const e of closed.slice(0, process.argv.includes("--all") ? Infinity : 25)) {
  const words = Object.entries(e.shown).map(([g, ws]) => `${g}: ${ws.join(", ")}`).join(" | ");
  console.log(`- ${e.before.slice(-50)}[${e.text}]${e.after.slice(0, 40)}\n    ${e.lemma} (${e.pos}) → ${words}`);
}
if (closed.length > 25 && !process.argv.includes("--all")) console.log(`… and ${closed.length - 25} more (--all to list them)`);
