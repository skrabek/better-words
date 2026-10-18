// Prints the built groups for some words, for eyeballing ranking quality.
// Usage: node scripts/inspect.mjs big use happy walk
import { readFileSync } from "node:fs";
import { shardOf, GROUPS } from "../src/shared.js";

for (const word of process.argv.slice(2)) {
  const shard = JSON.parse(readFileSync(`data/index/${shardOf(word).toString(16).padStart(2, "0")}.json`, "utf8"));
  const entry = shard[word];
  if (!entry) { console.log(`\n${word}: (no entry)`); continue; }
  for (const reading of entry) {
    console.log(`\n${word} (${reading.pos}, zipf ${reading.zipf})`);
    for (const [key, label] of GROUPS) if (reading[key]) console.log(`  ${label.padEnd(14)} ${reading[key].join(", ")}`);
  }
}
