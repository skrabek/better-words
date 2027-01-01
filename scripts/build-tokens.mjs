// Writes the design tokens (design/tokens.mjs) into every place that styles
// Better Words, between "tokens:start" and "tokens:end" comments, so the
// panel, the popup, the double-click button and the credits page share one
// set of colours.
//
// Usage: npm run tokens            update the files
//        node scripts/build-tokens.mjs --check   exit 1 if any is out of date (tests run this)
//        --also <file.css>       include a stylesheet kept somewhere else, such as the website's
import { readFileSync, writeFileSync } from "node:fs";
import { TOKENS, FONTS, resolve } from "../design/tokens.mjs";

// Where the tokens go, and which selectors carry them. Pages follow the
// system's light or dark mode; the in-page panel and button can also be
// told the page's own (data-theme="dark" | "light" on their host).
const TARGETS = [
  { file: "src/ui/results.js", light: ":host, body.bw-root", dark: `:host(:not([data-theme="light"])), body.bw-root`, forced: `:host([data-theme="dark"])` },
  { file: "src/content/double-click.js", light: ":host", dark: `:host(:not([data-theme="light"]))`, forced: `:host([data-theme="dark"])` },
  { file: "src/popup/popup.css", light: ":root", dark: ":root" },
  { file: "src/credits/credits.css", light: ":root", dark: ":root" }
];
const also = process.argv.indexOf("--also");
if (also > 0) TARGETS.push({ file: process.argv[also + 1], light: ":root", dark: ":root" });
const START = "/* tokens:start (npm run tokens; source: design/tokens.mjs) */";
const END = "/* tokens:end */";

const vars = (mode, indent) => Object.entries(TOKENS[mode]).map(([name, ref]) => `${indent}--bw-${name}: ${resolve(ref)}; /* ${ref} */`).join("\n");

function block({ light, dark, forced }) {
  return [
    START,
    `${light} {`,
    vars("light", "  "),
    ...Object.entries(FONTS).map(([name, value]) => `  --bw-${name}: ${value};`),
    "  color-scheme: light dark;",
    "}",
    "@media (prefers-color-scheme: dark) {",
    `  ${dark} {`,
    vars("dark", "    "),
    "  }",
    "}",
    ...(forced ? [`${forced} {`, vars("dark", "  "), "}"] : []),
    END
  ].join("\n");
}

const check = process.argv.includes("--check");
const stale = [];
for (const target of TARGETS) {
  const text = readFileSync(target.file, "utf8");
  const from = text.indexOf("/* tokens:start"), to = text.indexOf(END);
  if (from < 0 || to < 0) throw new Error(`${target.file}: no tokens:start / tokens:end comments`);
  const next = text.slice(0, from) + block(target) + text.slice(to + END.length);
  if (next === text) continue;
  stale.push(target.file);
  if (!check) writeFileSync(target.file, next);
}
if (check && stale.length) {
  console.error(`Tokens out of date in ${stale.join(", ")}: run npm run tokens`);
  process.exitCode = 1;
} else {
  console.log(stale.length ? `Updated ${stale.join(", ")}` : "Tokens are up to date.");
}
