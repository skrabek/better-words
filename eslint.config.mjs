// Lint (npm run lint): ESLint's recommended rules, with the right globals
// for each kind of file.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["data/**", "data-src/**", "dist/**", "lm/**", "node_modules/**"] },
  js.configs.recommended,
  {
    // The extension: pages, the service worker and content scripts.
    files: ["src/**/*.js", "demo/**/*.js"],
    languageOptions: { globals: { ...globals.browser, ...globals.webextensions, BetterWordsUI: "readonly" } }
  },
  {
    // Build, evaluation and test scripts, in Node.
    files: ["scripts/**/*.mjs", "tests/**/*.mjs", "design/**/*.mjs", "*.mjs"],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    rules: {
      // Unused arguments document a callback's shape; unused variables are mistakes.
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
      // `catch {}` around calls that may fail on some pages is deliberate.
      "no-empty": ["error", { allowEmptyCatch: true }]
    }
  }
];
