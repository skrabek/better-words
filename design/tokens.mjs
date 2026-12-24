// Better Words' colour and type tokens: one source for the panel and the
// toolbar popup (src/ui/results.js), the double-click button
// (src/content/double-click.js), the credits page and the website.
// `npm run tokens` writes the resolved values into each of them, between
// "tokens:start" and "tokens:end" comments; tests/tokens.test.mjs checks
// they're current and that every text pairing passes.
//
// Ramps: design/ramps.json, eleven steps per hue matched on CIE L*, built
// from design/ramps.config.json with the brand-tokens skill's build_ramps.py.
// The brand colours are the icon's two blues: #2b6ef2 (blue/500) and
// #1747b8 (blue/700). Every role uses the brand step wherever that pairing
// passes; states step darker in both modes.
import { readFileSync } from "node:fs";

const { ramps } = JSON.parse(readFileSync(new URL("./ramps.json", import.meta.url), "utf8"));
const PAPER = "#ffffff";

/** "blue/500" → its hex; "paper" → white. */
export function resolve(ref) {
  if (ref === "paper") return PAPER;
  const [hue, step] = ref.split("/");
  const hex = ramps[hue]?.[step];
  if (!hex) throw new Error(`unknown colour ${ref}`);
  return hex;
}

/**
 * Semantic tokens, as CSS custom properties without the "--bw-" prefix.
 * Light and dark have the same names.
 */
export const TOKENS = {
  light: {
    bg: "paper", // the page
    surface: "paper", // panels and cards on it
    chip: "neutral/100", // a suggestion, a key
    "chip-hover": "neutral/200",
    fg: "neutral/950",
    muted: "neutral/600", // labels and hints (500 fails on chips)
    border: "neutral/200",
    accent: "blue/500", // brand: the focused suggestion, the one filled button
    "accent-hover": "blue/600",
    "accent-active": "blue/700", // brand (the icon's deep blue)
    "accent-fg": "paper",
    link: "blue/500", // brand
    focus: "blue/500",
    tint: "blue/100" // a quiet brand surface
  },
  dark: {
    bg: "neutral/950",
    surface: "neutral/900",
    chip: "neutral/800",
    // Can't step darker: neutral/900 is the surface itself (see design/README.md).
    "chip-hover": "neutral/700",
    fg: "neutral/50",
    muted: "neutral/300",
    border: "neutral/800",
    accent: "blue/500",
    "accent-hover": "blue/600",
    "accent-active": "blue/700",
    "accent-fg": "paper",
    // The brand step fails as text here (3.0:1 on the surface); the nearest that passes.
    link: "blue/400",
    focus: "blue/400",
    tint: "blue/950"
  }
};

/** Type: the system's own fonts (no web fonts anywhere). */
export const FONTS = {
  font: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`,
  mono: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
};

/** Text and UI pairings that must pass (WCAG 2): [foreground, background, minimum]. */
export const PAIRS = [
  ["fg", "bg", 4.5], ["fg", "surface", 4.5], ["fg", "chip", 4.5], ["fg", "chip-hover", 4.5],
  ["muted", "bg", 4.5], ["muted", "surface", 4.5], ["muted", "chip", 4.5],
  ["link", "bg", 4.5], ["link", "surface", 4.5],
  ["accent-fg", "accent", 4.5], ["accent-fg", "accent-hover", 4.5], ["accent-fg", "accent-active", 4.5],
  ["focus", "surface", 3], ["focus", "bg", 3]
];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
