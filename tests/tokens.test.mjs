// The design tokens (design/tokens.mjs): every place that uses them has the
// current values, and every text pairing passes in light and dark.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { TOKENS, PAIRS, contrast, resolve } from "../design/tokens.mjs";

test("the panel, popup, button, credits page and website have the current tokens", () => {
  // Exits non-zero (and throws here) when any file is out of date: run npm run tokens.
  execFileSync(process.execPath, ["scripts/build-tokens.mjs", "--check"], { stdio: "pipe" });
});

test("light and dark name the same tokens", () => {
  assert.deepEqual(Object.keys(TOKENS.dark).sort(), Object.keys(TOKENS.light).sort());
});

for (const mode of ["light", "dark"]) {
  test(`${mode}: text and focus pairings pass WCAG`, () => {
    const color = (name) => resolve(TOKENS[mode][name]);
    for (const [fg, bg, min] of PAIRS) {
      const ratio = contrast(color(fg), color(bg));
      assert.ok(ratio >= min, `${fg} on ${bg}: ${ratio.toFixed(2)}:1, needs ${min}:1`);
    }
  });
}

test("the accent's states step darker, in both modes", () => {
  const luminance = (hex) => contrast(hex, "#000000");
  for (const mode of ["light", "dark"]) {
    const [fill, hover, active] = ["accent", "accent-hover", "accent-active"].map((n) => luminance(resolve(TOKENS[mode][n])));
    assert.ok(fill > hover && hover > active, mode);
  }
});
