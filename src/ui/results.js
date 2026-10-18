// The results panel, shared by the in-page popover (inside a closed shadow
// root) and the toolbar popup. A classic script, not a module, because
// content scripts injected with chrome.scripting can't be modules. Exposes
// globalThis.BetterWordsUI = { STYLES, render }.
(() => {
  if (globalThis.BetterWordsUI) return;

  const STYLES = `
:host, body.bw-root {
  --bw-bg: #ffffff; --bw-fg: #1f2328; --bw-muted: #59636e; --bw-border: #d1d9e0;
  --bw-chip: #f6f8fa; --bw-chip-hover: #eaeef2; --bw-accent: #0969da; --bw-accent-fg: #ffffff;
  --bw-shadow: 0 8px 28px rgba(31, 35, 40, 0.18), 0 1px 3px rgba(31, 35, 40, 0.12);
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :host, body.bw-root {
    --bw-bg: #1c2128; --bw-fg: #e6edf3; --bw-muted: #9198a1; --bw-border: #3d444d;
    --bw-chip: #262c36; --bw-chip-hover: #2f3742; --bw-accent: #4493f8; --bw-accent-fg: #0d1117;
    --bw-shadow: 0 8px 28px rgba(0, 0, 0, 0.55), 0 1px 3px rgba(0, 0, 0, 0.4);
  }
}
.bw {
  all: initial; box-sizing: border-box; display: flex; flex-direction: column;
  width: 320px; max-width: calc(100vw - 16px); max-height: min(400px, calc(100vh - 16px));
  background: var(--bw-bg); color: var(--bw-fg); border: 1px solid var(--bw-border); border-radius: 10px;
  box-shadow: var(--bw-shadow); font: 13px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.bw *, .bw *::before, .bw *::after { box-sizing: border-box; }
.bw-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--bw-border); }
.bw-title { flex: 1; min-width: 0; margin: 0; font-size: 13px; font-weight: 700; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bw-close { all: unset; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; color: var(--bw-muted); cursor: pointer; font-size: 16px; line-height: 1; }
.bw-close:hover { background: var(--bw-chip-hover); color: var(--bw-fg); }
.bw-readings { display: flex; gap: 2px; flex-shrink: 0; }
.bw-reading { all: unset; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--bw-border); color: var(--bw-muted); font-size: 11px; line-height: 16px; cursor: pointer; }
.bw-reading[aria-pressed="true"] { background: var(--bw-fg); border-color: var(--bw-fg); color: var(--bw-bg); }
.bw-body { overflow-y: auto; padding: 4px 12px 6px; }
.bw-group { display: grid; grid-template-columns: 72px 1fr; gap: 8px; align-items: start; padding: 4px 0; }
.bw-group + .bw-group { border-top: 1px solid var(--bw-chip); }
.bw-group h3 { margin: 0; padding-top: 3px; font-size: 11px; font-weight: 600; line-height: 1.25; color: var(--bw-muted); }
.bw-chips { display: flex; flex-wrap: wrap; gap: 3px; min-width: 0; }
.bw-chip { all: unset; padding: 1px 7px; border-radius: 5px; background: var(--bw-chip); color: var(--bw-fg); font-size: 13px; line-height: 20px; cursor: pointer; }
.bw-chip:hover { background: var(--bw-chip-hover); }
.bw-close:focus-visible, .bw-reading:focus-visible, .bw-chip:focus-visible, .bw-action:focus-visible {
  outline: 2px solid var(--bw-accent); outline-offset: 2px;
}
.bw-chip:focus-visible { background: var(--bw-accent); color: var(--bw-accent-fg); outline-offset: 1px; }
.bw-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 12px; border-top: 1px solid var(--bw-border); color: var(--bw-muted); font-size: 11px; }
.bw-foot kbd { font: 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace; padding: 1px 3px; border: 1px solid var(--bw-border); border-radius: 4px; color: var(--bw-fg); }
.bw-status { color: var(--bw-fg); font-weight: 600; }
.bw-action { all: unset; color: var(--bw-accent); cursor: pointer; font-weight: 600; }
.bw-message { margin: 0; padding: 10px 12px; color: var(--bw-muted); }
.bw-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: no-preference) { .bw { animation: bw-in 90ms ease-out; } }
@keyframes bw-in { from { opacity: 0; transform: translateY(-4px); } }
`;

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const child of children) if (child) node.append(child);
    return node;
  };

  /**
   * Renders the panel into `container` (replacing its contents).
   * @param {Element} container
   * @param {{ result: object, readingIndex: number, canReplace: boolean, pageText: boolean, showClose: boolean, status?: object }} state
   * @param {{ onPick(word: string, action: "primary"|"copy"|"replace"): void, onReading(i: number): void, onClose(): void, onUndo?(): void }} handlers
   * @returns {{ focusFirst(): void }}
   */
  function render(container, state, handlers) {
    const { result, readingIndex, canReplace, pageText, showClose, status } = state;
    const titleId = "bw-title";
    const live = el("div", { class: "bw-sr", "aria-live": "polite", role: "status" });
    if (status) live.textContent = status.text;

    // Part-of-speech switcher sits in the header to save a row.
    const readings = !result.error && result.readings.length > 1
      ? el("div", { class: "bw-readings", role: "group", "aria-label": "Part of speech" }, result.readings.map((r, i) => {
        const name = result.readings.filter((o) => o.posLabel === r.posLabel).length > 1 ? `${r.lemma} (${r.posLabel})` : r.posLabel;
        return el("button", {
          class: "bw-reading", type: "button", "aria-pressed": String(i === readingIndex), "aria-label": name,
          onclick: () => handlers.onReading(i), text: name.replace("adjective", "adj").replace("adverb", "adv")
        });
      }))
      : null;
    const head = el("div", { class: "bw-head" }, [
      el("h2", { class: "bw-title", id: titleId }, result.original
        ? [el("span", { class: "bw-sr", text: "Better words for " }), `“${result.original}”`]
        : ["Better words"]),
      readings,
      showClose ? el("button", { class: "bw-close", type: "button", "aria-label": "Close", title: "Close (Esc)", onclick: handlers.onClose, text: "×" }) : null
    ]);

    const panel = el("div", { class: "bw", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId });
    panel.append(head);

    if (result.error) {
      panel.append(el("p", { class: "bw-message", text: result.error }), live);
      container.replaceChildren(panel);
      return { focusFirst: () => (panel.querySelector(".bw-close") || panel).focus() };
    }

    const reading = result.readings[readingIndex];
    const chips = [];
    const body = el("div", { class: "bw-body" });
    reading.groups.forEach((group, gi) => {
      const headingId = `bw-g-${group.key}`;
      const row = el("div", { class: "bw-chips", role: "group", "aria-labelledby": headingId });
      group.words.forEach((word, wi) => {
        const chip = el("button", { class: "bw-chip", type: "button", tabindex: "-1", "data-group": gi, "data-index": wi, onclick: () => handlers.onPick(word, "primary"), text: word });
        chips.push(chip);
        row.append(chip);
      });
      body.append(el("section", { class: "bw-group" }, [el("h3", { id: headingId, text: group.label }), row]));
    });
    if (chips[0]) chips[0].tabIndex = 0;

    // One tab stop for all the words; arrows move between them.
    body.addEventListener("keydown", (event) => {
      const current = event.target.closest?.(".bw-chip");
      if (!current) return;
      const at = chips.indexOf(current);
      const g = Number(current.dataset.group), i = Number(current.dataset.index);
      const inGroup = (gg) => chips.filter((c) => Number(c.dataset.group) === gg);
      let next = null;
      switch (event.key) {
        case "ArrowRight": next = chips[at + 1]; break;
        case "ArrowLeft": next = chips[at - 1]; break;
        case "ArrowDown": { const row = inGroup(g + 1); next = row[Math.min(i, row.length - 1)]; break; }
        case "ArrowUp": { const row = inGroup(g - 1); next = row[Math.min(i, row.length - 1)]; break; }
        case "Home": next = chips[0]; break;
        case "End": next = chips[chips.length - 1]; break;
        case "c": case "C":
          if (!event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); handlers.onPick(current.textContent, "copy"); }
          return;
        case "r": case "R":
          if (pageText && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); handlers.onPick(current.textContent, "replace"); }
          return;
        default: return;
      }
      event.preventDefault();
      if (next) {
        current.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
        next.scrollIntoView?.({ block: "nearest" });
      }
    });
    panel.append(body);

    const hint = canReplace
      ? [el("kbd", { text: "Enter" }), " replace · ", el("kbd", { text: "C" }), " copy"]
      : pageText
        ? [el("kbd", { text: "Enter" }), " copy · ", el("kbd", { text: "R" }), " replace on page"]
        : [el("kbd", { text: "Enter" }), " copy"];
    const foot = el("div", { class: "bw-foot" }, status
      ? [el("span", { class: "bw-status", text: status.text }), status.undo ? el("button", { class: "bw-action", type: "button", onclick: handlers.onUndo, text: "Undo" }) : null]
      : [el("span", {}, hint), showClose ? el("span", {}, [el("kbd", { text: "Esc" }), " close"]) : null]);
    panel.append(foot, live);

    container.replaceChildren(panel);
    return { focusFirst: () => (chips[0] || panel.querySelector("button"))?.focus() };
  }

  // ---------- selection helpers (shared by the popover and other hosts) ----------

  const WORD_CHAR = /[\p{L}\p{N}'’-]/u;

  /**
   * The word around a collapsed range (a caret), found by scanning the text
   * itself — "move by word" differs between platforms (Windows includes the
   * trailing space). Returns null when the caret isn't inside a word.
   * @param {Range} caret @returns {Range | null}
   */
  function wordRangeAt(caret) {
    const node = caret.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent;
    let start = caret.startOffset, end = start;
    while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
    while (end < text.length && WORD_CHAR.test(text[end])) end++;
    if (start === end) return null;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return range;
  }

  /**
   * Shrinks a selection so it doesn't include surrounding spaces or
   * punctuation ("big, " → "big"), so replacing it keeps them.
   * @param {Range} range @returns {Range}
   */
  function trimRange(range) {
    const out = range.cloneRange();
    const { startContainer: s, endContainer: e } = out;
    if (s.nodeType === Node.TEXT_NODE) {
      let i = out.startOffset;
      const limit = s === e ? out.endOffset : s.textContent.length;
      while (i < limit && !WORD_CHAR.test(s.textContent[i])) i++;
      out.setStart(s, i);
    }
    if (e.nodeType === Node.TEXT_NODE) {
      let j = out.endOffset;
      const limit = s === e ? out.startOffset : 0;
      while (j > limit && !WORD_CHAR.test(e.textContent[j - 1])) j--;
      out.setEnd(e, j);
    }
    return out;
  }

  /** The same trimming for a text field's [start, end). */
  function trimOffsets(value, start, end) {
    while (start < end && !WORD_CHAR.test(value[start])) start++;
    while (end > start && !WORD_CHAR.test(value[end - 1])) end--;
    return { start, end };
  }

  globalThis.BetterWordsUI = { STYLES, render, wordRangeAt, trimRange, trimOffsets };
})();
