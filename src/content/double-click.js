// The opt-in double-click trigger (switched on in the toolbar popup; see
// src/double-click.js). Runs on every page while it's on, but only listens
// for double-clicks. When one selects a single word that Better Words has
// suggestions for, a small "Better words" button appears by the cursor;
// clicking it opens the panel. Ignoring it is free: any other click, key
// press or scroll, or a few seconds, and it's gone, so ordinary
// double-clicks (to select or copy a word) aren't interrupted. Only the
// double-clicked word is checked (against the bundled index, on this
// computer); the sentence is read only when the button is clicked.
// Registered together with src/ui/results.js, whose selection helpers it uses.
(() => {
  if (window.__betterWordsDoubleClick) return;
  window.__betterWordsDoubleClick = true;

  const WORD = /^\p{L}[\p{L}'’-]{0,39}$/u;
  const SHOW_MS = 3000; // how long the button waits to be used (paused while hovered)
  const UI = globalThis.BetterWordsUI;
  const STYLES = `
/* tokens:start (npm run tokens; source: design/tokens.mjs) */
:host {
  --bw-bg: #ffffff; /* paper */
  --bw-surface: #ffffff; /* paper */
  --bw-chip: #e9edf2; /* neutral/100 */
  --bw-chip-hover: #d7dae0; /* neutral/200 */
  --bw-fg: #1f2125; /* neutral/950 */
  --bw-muted: #606368; /* neutral/600 */
  --bw-border: #d7dae0; /* neutral/200 */
  --bw-accent: #2b6ef2; /* blue/500 */
  --bw-accent-hover: #1758e1; /* blue/600 */
  --bw-accent-active: #1747b8; /* blue/700 */
  --bw-accent-fg: #ffffff; /* paper */
  --bw-link: #2b6ef2; /* blue/500 */
  --bw-focus: #2b6ef2; /* blue/500 */
  --bw-tint: #e7ecf7; /* blue/100 */
  --bw-font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bw-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :host(:not([data-theme="light"])) {
    --bw-bg: #1f2125; /* neutral/950 */
    --bw-surface: #2c2e33; /* neutral/900 */
    --bw-chip: #3b3e42; /* neutral/800 */
    --bw-chip-hover: #4e5155; /* neutral/700 */
    --bw-fg: #f3f7fc; /* neutral/50 */
    --bw-muted: #bcbec4; /* neutral/300 */
    --bw-border: #3b3e42; /* neutral/800 */
    --bw-accent: #2b6ef2; /* blue/500 */
    --bw-accent-hover: #1758e1; /* blue/600 */
    --bw-accent-active: #1747b8; /* blue/700 */
    --bw-accent-fg: #ffffff; /* paper */
    --bw-link: #6d9af3; /* blue/400 */
    --bw-focus: #6d9af3; /* blue/400 */
    --bw-tint: #14223b; /* blue/950 */
  }
}
:host([data-theme="dark"]) {
  --bw-bg: #1f2125; /* neutral/950 */
  --bw-surface: #2c2e33; /* neutral/900 */
  --bw-chip: #3b3e42; /* neutral/800 */
  --bw-chip-hover: #4e5155; /* neutral/700 */
  --bw-fg: #f3f7fc; /* neutral/50 */
  --bw-muted: #bcbec4; /* neutral/300 */
  --bw-border: #3b3e42; /* neutral/800 */
  --bw-accent: #2b6ef2; /* blue/500 */
  --bw-accent-hover: #1758e1; /* blue/600 */
  --bw-accent-active: #1747b8; /* blue/700 */
  --bw-accent-fg: #ffffff; /* paper */
  --bw-link: #6d9af3; /* blue/400 */
  --bw-focus: #6d9af3; /* blue/400 */
  --bw-tint: #14223b; /* blue/950 */
}
/* tokens:end */
:host { all: initial; position: fixed; z-index: 2147483647; }
button {
  all: unset; display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 6px; border-radius: 999px; cursor: pointer;
  background: var(--bw-surface); color: var(--bw-fg); border: 1px solid var(--bw-border); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
  font: 600 12px/18px var(--bw-font); white-space: nowrap;
}
button:hover { background: var(--bw-chip); }
button:active { background: var(--bw-chip-hover); }
button:focus-visible { outline: 2px solid var(--bw-focus); outline-offset: 2px; }
svg { width: 18px; height: 18px; flex: none; }
@media (prefers-reduced-motion: no-preference) { button { animation: in 120ms ease-out; } }
@keyframes in { from { opacity: 0; transform: translateY(-3px); } }
`;
  // The extension's icon (icons/icon.svg, written here by scripts/make-icons.mjs).
  // icon:start (npm run icons)
  const ICON = `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="bw-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b6ef2"/><stop offset="1" stop-color="#1747b8"/></linearGradient></defs><rect width="128" height="128" rx="28" fill="url(#bw-bg)"/><rect x="20" y="50" width="70" height="30" rx="10" fill="#fff"/><rect x="20" y="92" width="88" height="11" rx="5.5" fill="#fff" opacity=".5"/><path d="M95 15C98.5 33.5 98.5 33.5 117 37C98.5 40.5 98.5 40.5 95 59C91.5 40.5 91.5 40.5 73 37C91.5 33.5 91.5 33.5 95 15Z" fill="#fff"/></svg>`;

  let chip = null;
  let timer = null;

  function selectedText() {
    // The focus may be inside a web component's shadow root.
    const active = UI.deepActiveElement();
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT") && typeof active.selectionStart === "number") {
      return active.value.slice(active.selectionStart, active.selectionEnd);
    }
    return String(UI.deepSelection() || "");
  }

  function hide() {
    clearTimeout(timer);
    chip?.remove();
    chip = null;
  }

  function show(x, y) {
    hide();
    chip = document.createElement("better-words-chip");
    chip.dataset.theme = UI.pageTheme(UI.deepSelection()?.anchorNode || UI.deepActiveElement());
    const shadow = chip.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Find better words (Alt+Shift+W)";
    button.innerHTML = `${ICON}<span>Better words</span>`;
    // Keep the selection and the text box's focus: the panel needs them.
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      hide();
      try {
        chrome.runtime.sendMessage({ type: "better-words:open" }).catch(() => {});
      } catch {} // the extension was updated or removed since this page loaded
    });
    button.addEventListener("pointerenter", () => clearTimeout(timer));
    button.addEventListener("pointerleave", () => { timer = setTimeout(hide, SHOW_MS); });
    shadow.append(style, button);
    document.documentElement.append(chip);
    // Just below and right of the cursor, kept on screen.
    const { width, height } = button.getBoundingClientRect();
    chip.style.left = `${Math.max(4, Math.min(x + 10, innerWidth - width - 8))}px`;
    chip.style.top = `${y + height + 22 > innerHeight ? Math.max(4, y - height - 14) : y + 14}px`;
    timer = setTimeout(hide, SHOW_MS);
  }

  const fromChip = (event) => event.composedPath().some((node) => node === chip);

  // Bumped by anything the user does, so an answer that arrives after they've
  // moved on doesn't show a stale button.
  let moves = 0;

  document.addEventListener("dblclick", async (event) => {
    if (!event.isTrusted || event.button !== 0 || fromChip(event) || event.composedPath().some((node) => node instanceof Element && node.localName === "better-words-popover")) return;
    hide();
    const word = selectedText().trim();
    if (!WORD.test(word)) return;
    // Only offer the button when there's something to show: the service
    // worker checks the word against the bundled index (a few milliseconds).
    const asked = moves;
    let has = false;
    try {
      has = await chrome.runtime.sendMessage({ type: "better-words:has-suggestions", text: word });
    } catch {} // the extension was updated or removed since this page loaded
    if (has && asked === moves && selectedText().trim() === word) show(event.clientX, event.clientY);
  }, true);

  // Anything else the user does means they've moved on.
  const movedOn = () => { moves++; if (chip) hide(); };
  document.addEventListener("pointerdown", (event) => { if (!fromChip(event)) movedOn(); }, true);
  document.addEventListener("keydown", movedOn, true);
  addEventListener("scroll", movedOn, { capture: true, passive: true });
  addEventListener("blur", movedOn);
})();
