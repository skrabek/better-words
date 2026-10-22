// The opt-in double-click trigger (switched on in the toolbar popup; see
// src/double-click.js). Runs on every page while it's on, but only listens
// for double-clicks. When one selects a single word that Better Words has
// suggestions for, a small "Better words" button appears by the cursor;
// clicking it opens the panel. Ignoring it is free: any other click, key
// press or scroll, or a few seconds, and it's gone, so ordinary
// double-clicks (to select or copy a word) aren't interrupted. Only the
// double-clicked word is checked (against the bundled index, on this
// computer); the sentence is read only when the button is clicked.
(() => {
  if (window.__betterWordsDoubleClick) return;
  window.__betterWordsDoubleClick = true;

  const WORD = /^\p{L}[\p{L}'’-]{0,39}$/u;
  const SHOW_MS = 3000; // how long the button waits to be used (paused while hovered)
  const STYLES = `
:host { all: initial; position: fixed; z-index: 2147483647; }
button {
  all: unset; display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 6px; border-radius: 999px; cursor: pointer;
  background: #ffffff; color: #1f2328; border: 1px solid #d1d9e0; box-shadow: 0 4px 14px rgba(31, 35, 40, 0.18);
  font: 600 12px/18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; white-space: nowrap;
}
button:hover { background: #f3f6fb; }
button:focus-visible { outline: 2px solid #0969da; outline-offset: 2px; }
svg { width: 18px; height: 18px; flex: none; }
@media (prefers-color-scheme: dark) {
  button { background: #1c2128; color: #e6edf3; border-color: #3d444d; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5); }
  button:hover { background: #262c36; }
}
@media (prefers-reduced-motion: no-preference) { button { animation: in 120ms ease-out; } }
@keyframes in { from { opacity: 0; transform: translateY(-3px); } }
`;
  // The extension's icon, drawn small.
  const ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#1f5fe0"/><path d="M6 8h9M6 12h7M6 16h9" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M16 9l3 3-3 3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  let chip = null;
  let timer = null;

  function selectedText() {
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT") && typeof active.selectionStart === "number") {
      return active.value.slice(active.selectionStart, active.selectionEnd);
    }
    return String(window.getSelection() || "");
  }

  function hide() {
    clearTimeout(timer);
    chip?.remove();
    chip = null;
  }

  function show(x, y) {
    hide();
    chip = document.createElement("better-words-chip");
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
    if (!event.isTrusted || event.button !== 0 || fromChip(event) || event.composedPath().some((node) => node.localName === "better-words-popover")) return;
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
