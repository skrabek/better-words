// The opt-in double-click trigger (switched on in the toolbar popup; see
// src/double-click.js). Runs on every page while it's on, but only listens
// for double-clicks: when one selects a single word, it asks the service
// worker to open the popover right away. Nothing is read or sent otherwise.
(() => {
  if (window.__betterWordsDoubleClick) return;
  window.__betterWordsDoubleClick = true;

  const WORD = /^\p{L}[\p{L}'’-]{0,39}$/u;

  function selectedText() {
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT") && typeof active.selectionStart === "number") {
      return active.value.slice(active.selectionStart, active.selectionEnd);
    }
    return String(window.getSelection() || "");
  }

  document.addEventListener("dblclick", (event) => {
    if (!event.isTrusted || event.button !== 0 || event.composedPath().some((node) => node.localName === "better-words-popover")) return;
    if (!WORD.test(selectedText().trim())) return;
    // The extension may have been updated or removed since this page loaded.
    try {
      chrome.runtime.sendMessage({ type: "better-words:open" }).catch(() => {});
    } catch {}
  }, true);
})();
