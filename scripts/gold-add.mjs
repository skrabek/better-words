// Adds judgments to scripts/data/gold.txt from a small file, one headword
// per line:
//
//   big a | same: large, huge | bad: banging
//
// Words are appended to the named buckets (same, narrower, related, bad),
// creating a bucket line where needed. Pair with gold-pool.mjs, which
// lists what still needs judging.
//
// Usage: node scripts/gold-add.mjs judgments.txt
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "scripts/data/gold.txt";
const ORDER = ["same", "narrower", "related", "bad"];
const lines = readFileSync(FILE, "utf8").split(/\r?\n/);

for (const row of readFileSync(process.argv[2], "utf8").split(/\r?\n/)) {
  if (!row.trim()) continue;
  const [head, ...parts] = row.split("|").map((s) => s.trim());
  const start = lines.indexOf(head);
  if (start < 0) {
    console.warn(`not in gold.txt: "${head}" (add the headword first)`);
    continue;
  }
  for (const part of parts) {
    const [bucket, list] = part.split(":").map((s) => s.trim());
    if (!ORDER.includes(bucket)) throw new Error(`unknown bucket "${bucket}" in: ${row}`);
    const words = list.split(",").map((w) => w.trim()).filter(Boolean);
    let end = start + 1;
    while (end < lines.length && lines[end].startsWith("  ")) end++;
    const at = lines.slice(start + 1, end).findIndex((l) => l.startsWith(`  ${bucket}:`));
    if (at >= 0) {
      lines[start + 1 + at] += `, ${words.join(", ")}`;
    } else {
      let insert = end;
      for (let i = start + 1; i < end; i++) if (ORDER.indexOf(lines[i].trim().split(":")[0]) > ORDER.indexOf(bucket)) { insert = i; break; }
      lines.splice(insert, 0, `  ${bucket}: ${words.join(", ")}`);
    }
  }
}
writeFileSync(FILE, lines.join("\n"));
