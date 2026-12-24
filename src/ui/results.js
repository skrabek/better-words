// The results panel, shared by the in-page popover (inside a closed shadow
// root) and the toolbar popup. A classic script, not a module, because
// content scripts injected with chrome.scripting can't be modules. Exposes
// globalThis.BetterWordsUI = { STYLES, render, ...selection helpers }.
(() => {
  if (globalThis.BetterWordsUI) return;

  const STYLES = `
/* tokens:start (npm run tokens; source: design/tokens.mjs) */
:host, body.bw-root {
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
  :host(:not([data-theme="light"])), body.bw-root {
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
:host, body.bw-root { --bw-shadow: 0 8px 28px rgba(0, 0, 0, 0.2), 0 1px 3px rgba(0, 0, 0, 0.14); }
.bw {
  all: initial; box-sizing: border-box; display: flex; flex-direction: column;
  width: 320px; max-width: calc(100vw - 16px); max-height: min(400px, calc(100vh - 16px));
  background: var(--bw-surface); color: var(--bw-fg); border: 1px solid var(--bw-border); border-radius: 10px;
  box-shadow: var(--bw-shadow); font: 13px/1.35 var(--bw-font);
}
.bw *, .bw *::before, .bw *::after { box-sizing: border-box; }
.bw-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--bw-border); }
.bw-title { flex: 1; min-width: 0; margin: 0; font-size: 13px; font-weight: 700; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bw-close { all: unset; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; color: var(--bw-muted); cursor: pointer; font-size: 16px; line-height: 1; }
.bw-close:hover { background: var(--bw-chip-hover); color: var(--bw-fg); }
.bw-readings { display: flex; gap: 2px; flex-shrink: 0; }
.bw-reading { all: unset; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--bw-border); color: var(--bw-muted); font-size: 11px; line-height: 16px; cursor: pointer; }
.bw-reading:hover { background: var(--bw-chip); color: var(--bw-fg); }
.bw-reading[aria-pressed="true"] { background: var(--bw-fg); border-color: var(--bw-fg); color: var(--bw-surface); }
.bw-body { overflow-y: auto; padding: 4px 12px 6px; }
.bw-group { display: grid; grid-template-columns: 72px 1fr; gap: 8px; align-items: start; padding: 4px 0; }
.bw-group + .bw-group { border-top: 1px solid var(--bw-chip); }
.bw-group h3 { margin: 0; padding-top: 3px; font-size: 11px; font-weight: 600; line-height: 1.25; color: var(--bw-muted); }
.bw-chips { display: flex; flex-wrap: wrap; gap: 3px; min-width: 0; }
.bw-chip { all: unset; padding: 1px 7px; border-radius: 5px; background: var(--bw-chip); color: var(--bw-fg); font-size: 13px; line-height: 20px; cursor: pointer; }
.bw-chip:hover { background: var(--bw-chip-hover); }
.bw-close:focus-visible, .bw-reading:focus-visible, .bw-chip:focus-visible, .bw-action:focus-visible {
  outline: 2px solid var(--bw-focus); outline-offset: 2px;
}
.bw-chip:focus-visible { background: var(--bw-accent); color: var(--bw-accent-fg); outline-offset: 1px; }
.bw-chip:focus-visible:hover { background: var(--bw-accent-hover); }
.bw-chip:active, .bw-chip:focus-visible:active { background: var(--bw-accent-active); color: var(--bw-accent-fg); }
.bw-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 12px; border-top: 1px solid var(--bw-border); color: var(--bw-muted); font-size: 11px; }
.bw-foot kbd { font: 10px/1 var(--bw-mono); padding: 1px 3px; border: 1px solid var(--bw-border); border-radius: 4px; color: var(--bw-fg); }
.bw-status { color: var(--bw-fg); font-weight: 600; }
.bw-action { all: unset; color: var(--bw-link); cursor: pointer; font-weight: 600; }
.bw-message { margin: 0; padding: 10px 12px; color: var(--bw-muted); }
.bw-message + .bw-group { padding: 0 12px 10px; border: 0; }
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

  // One live region per container, kept across renders: a region that's
  // replaced along with its text isn't reliably announced.
  const liveRegions = new WeakMap();
  function announce(container, text) {
    let live = liveRegions.get(container);
    if (!live) liveRegions.set(container, (live = el("div", { class: "bw-sr", "aria-live": "polite", role: "status" })));
    live.textContent = "";
    if (text) setTimeout(() => { live.textContent = text; }, 50);
    return live;
  }

  /**
   * Renders the panel into `container` (replacing its contents).
   * @param {Element} container
   * @param {{ result: import("../lookup.js").LookupResult & { alternatives?: string[] }, readingIndex: number, canReplace: boolean,
   *   pageText: boolean, showClose: boolean, showTitle?: boolean, status?: { text: string, undo?: boolean } | null }} state
   *   showTitle: false in the popup, where the search box says it; alternatives: "Did you mean" words
   * @param {{ onPick(word: string, action: "primary"|"copy"|"replace"): void, onReading(i: number): void, onClose(): void,
   *   onUndo?(): void, onSearch?(word: string): void }} handlers  onSearch: a "Did you mean" word was chosen
   * @returns {{ focusFirst(): void }}
   */
  function render(container, state, handlers) {
    const { result, readingIndex, canReplace, pageText, showClose, showTitle = true, status } = state;
    const titleId = "bw-title";
    const live = announce(container, status?.text);
    const current = result.readings?.[readingIndex];

    // Part-of-speech switcher sits in the header to save a row.
    const readings = !result.error && result.readings.length > 1
      ? el("div", { class: "bw-readings", role: "group", "aria-label": "Part of speech" }, result.readings.map((r, i) => {
        const name = result.readings.filter((o) => o.posLabel === r.posLabel).length > 1 ? `${r.phrase || r.lemma} (${r.posLabel})` : r.posLabel;
        return el("button", {
          class: "bw-reading", type: "button", "aria-pressed": String(i === readingIndex), "aria-label": name,
          onclick: () => handlers.onReading(i), text: name.replace("adjective", "adj").replace("adverb", "adv")
        });
      }))
      : null;
    // A phrasal verb's reading covers the particle too: "give up".
    const shownAs = current?.phrase || result.original;
    const title = el("h2", { class: showTitle ? "bw-title" : "bw-title bw-sr", id: titleId }, shownAs
      ? [el("span", { class: "bw-sr", text: "Better words for " }), `“${shownAs}”`]
      : ["Better words"]);
    const head = showTitle || readings || showClose
      ? el("div", { class: "bw-head" }, [showTitle ? title : el("span", { style: "flex: 1" }), readings, showClose
        ? el("button", { class: "bw-close", type: "button", "aria-label": "Close", title: "Close (Esc)", onclick: handlers.onClose, text: "×" })
        : null])
      : null;

    const panel = el("div", { class: "bw", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId });
    if (head) panel.append(head);
    if (!showTitle) panel.append(title);

    if (result.error) {
      panel.append(el("p", { class: "bw-message", text: result.error }));
      // A next step, when there is one: "Did you mean …?"
      if (result.alternatives?.length && handlers.onSearch) {
        panel.append(el("section", { class: "bw-group" }, [
          el("h3", { id: "bw-g-alt", text: "Did you mean" }),
          el("div", { class: "bw-chips", role: "group", "aria-labelledby": "bw-g-alt" },
            result.alternatives.map((word) => el("button", { class: "bw-chip", type: "button", onclick: () => handlers.onSearch(word), text: word })))
        ]));
      }
      container.replaceChildren(panel, live);
      return { focusFirst: () => (panel.querySelector(".bw-chip, .bw-close") || panel).focus() };
    }

    const chips = [];
    const body = el("div", { class: "bw-body" });
    current.groups.forEach((group, gi) => {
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
      let next;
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
    panel.append(foot);

    container.replaceChildren(panel, live);
    return { focusFirst: () => (chips[0] || panel.querySelector("button"))?.focus() };
  }

  // ---------- selection helpers (shared by the popover and other hosts) ----------

  const WORD_CHAR = /[\p{L}\p{N}'’-]/u;

  /** The focused element, inside open shadow roots too (web components' own text boxes). */
  function deepActiveElement() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  }

  /** The selection where the focus is: a shadow root's own, when it has one (Chrome). */
  function deepSelection() {
    const root = deepActiveElement()?.getRootNode?.();
    // (ShadowRoot.getSelection is Chrome's own, not yet in the standard.)
    const own = root instanceof ShadowRoot ? /** @type {any} */ (root).getSelection : null;
    return (typeof own === "function" ? own.call(root) : null) || window.getSelection();
  }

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

  /** A copy of `range` that also covers the next `chars` characters of text (a phrasal verb's " up"). */
  function extendRange(range, chars) {
    const out = range.cloneRange();
    let node = out.endContainer, offset = out.endOffset;
    const root = node.getRootNode();
    const walker = document.createTreeWalker(root instanceof Document ? root.body || root : root, NodeFilter.SHOW_TEXT);
    if (node.nodeType !== Node.TEXT_NODE) {
      walker.currentNode = node.childNodes[offset] || node;
      node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode();
      offset = 0;
    } else {
      walker.currentNode = node;
    }
    let left = chars;
    while (node) {
      if (node.length - offset >= left) { out.setEnd(node, offset + left); return out; }
      left -= node.length - offset;
      node = walker.nextNode();
      offset = 0;
    }
    return out;
  }

  /**
   * Whether the page behind `node` is light or dark, from the first opaque
   * background around it (or the page's own color-scheme), so the panel
   * matches the page rather than the computer's setting.
   * @returns {"light" | "dark"}
   */
  function pageTheme(node) {
    for (let at = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement; at; at = at.parentElement || at.getRootNode().host) {
      const rgba = getComputedStyle(at).backgroundColor.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
      if (!rgba || Number(rgba[4] ?? 1) < 0.5) continue;
      const [r, g, b] = rgba.slice(1, 4).map((c) => Number(c) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18 ? "dark" : "light";
    }
    // No background anywhere: the canvas, which is dark only if the page asks for it.
    const scheme = getComputedStyle(document.documentElement).colorScheme || "";
    const dark = scheme.includes("dark") && (!scheme.includes("light") || matchMedia("(prefers-color-scheme: dark)").matches);
    return dark ? "dark" : "light";
  }

  globalThis.BetterWordsUI = { STYLES, render, wordRangeAt, trimRange, trimOffsets, extendRange, deepActiveElement, deepSelection, pageTheme };
})();
