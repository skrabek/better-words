// In-page popover. Injected on demand (context menu, keyboard shortcut, or
// the opt-in double-click trigger) into the page that was active. Reads the
// selection, asks the service worker for suggestions, and shows them in a
// closed shadow root so page styles can't reach in (and ours can't leak
// out). Re-injecting simply reopens it.
(() => {
  if (!window.__betterWords) {
    const TEXT_INPUT = /^(text|search|url|email|tel|)$/i;
    // Sentence context sent with a lookup (matches CONTEXT_CHARS in src/tagger.js).
    const BEFORE_CHARS = 100, AFTER_CHARS = 60;
    const BLOCK = "p, li, td, th, dd, dt, h1, h2, h3, h4, h5, h6, blockquote, figcaption, pre, div, section, article, body";
    const UI = BetterWordsUI;
    let host = null;
    let cleanup = null;

    // ---------- reading the selection ----------

    function wordAroundCaret(value, at) {
      let start = at, end = at;
      while (start > 0 && /[\p{L}'’-]/u.test(value[start - 1])) start--;
      while (end < value.length && /[\p{L}'’-]/u.test(value[end])) end++;
      return { start, end };
    }

    const isField = (el) => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && TEXT_INPUT.test(el.type || ""))) && typeof el.selectionStart === "number";

    // A single word selected in a text field (the page selection doesn't see those).
    function isFieldWord() {
      const el = UI.deepActiveElement();
      return isField(el) && /^\p{L}[\p{L}'’-]*$/u.test(el.value.slice(el.selectionStart, el.selectionEnd).trim());
    }

    function captureTarget() {
      // The focus may be inside a web component's shadow root.
      const active = UI.deepActiveElement();
      if (isField(active)) {
        let { selectionStart: start, selectionEnd: end, value } = active;
        ({ start, end } = start === end ? wordAroundCaret(value, start) : UI.trimOffsets(value, start, end));
        if (start === end) return null;
        return { kind: "field", el: active, start, end, text: value.slice(start, end), before: value.slice(Math.max(0, start - BEFORE_CHARS), start), after: value.slice(end, end + AFTER_CHARS) };
      }

      const sel = UI.deepSelection();
      if (!sel || !sel.rangeCount) return null;
      // A caret (keyboard shortcut) means the word under it; a selection is
      // trimmed of surrounding spaces and punctuation so replacing keeps them.
      const range = sel.isCollapsed ? UI.wordRangeAt(sel.getRangeAt(0)) : UI.trimRange(sel.getRangeAt(0));
      if (!range || range.collapsed) return null;
      sel.removeAllRanges();
      sel.addRange(range);
      const text = range.toString();
      const elementOf = (node) => (node.nodeType === 1 ? node : node.parentElement);
      const editable = elementOf(range.commonAncestorContainer)?.closest("[contenteditable]:not([contenteditable='false'])");
      // Context comes from the whole paragraph, across inline markup.
      const root = range.startContainer.getRootNode();
      const block = elementOf(range.startContainer)?.closest(BLOCK) || (root instanceof ShadowRoot ? root : document.body);
      const around = document.createRange();
      around.selectNodeContents(block);
      around.setEnd(range.startContainer, range.startOffset);
      const before = around.toString().slice(-BEFORE_CHARS);
      around.selectNodeContents(block);
      around.setStart(range.endContainer, range.endOffset);
      const after = around.toString().slice(0, AFTER_CHARS);
      return {
        kind: editable ? "editable" : "page",
        el: editable,
        range,
        text,
        before,
        after
      };
    }

    // Caret position inside a text field, via an offscreen mirror element.
    function fieldCaretRect(field, index) {
      const style = getComputedStyle(field);
      const mirror = document.createElement("div");
      for (const p of ["boxSizing", "width", "height", "overflowX", "overflowY", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
        "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize", "lineHeight",
        "fontFamily", "textAlign", "textTransform", "textIndent", "letterSpacing", "wordSpacing", "tabSize"]) mirror.style[p] = style[p];
      mirror.style.position = "absolute";
      mirror.style.visibility = "hidden";
      mirror.style.whiteSpace = field.tagName === "TEXTAREA" ? "pre-wrap" : "pre";
      mirror.style.wordWrap = "break-word";
      mirror.textContent = field.value.slice(0, index);
      const marker = document.createElement("span");
      marker.textContent = field.value.slice(index) || ".";
      mirror.append(marker);
      document.body.append(mirror);
      const box = field.getBoundingClientRect();
      const top = box.top + marker.offsetTop - field.scrollTop + parseFloat(style.borderTopWidth);
      const left = box.left + marker.offsetLeft - field.scrollLeft + parseFloat(style.borderLeftWidth);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3;
      mirror.remove();
      return { top, left, bottom: Math.min(top + lineHeight, box.bottom), right: left };
    }

    function anchorRect(target) {
      if (target.kind === "field") return fieldCaretRect(target.el, target.start);
      const rects = target.range.getClientRects();
      return rects[0] || target.range.getBoundingClientRect();
    }

    // With nothing to look up, the message still opens where the person is
    // working: by the focused text box or editor, else mid-screen.
    function fallbackRect() {
      const active = UI.deepActiveElement();
      if (active && active !== document.body && active !== document.documentElement) {
        const box = active.getBoundingClientRect();
        if (box.width && box.bottom > 0 && box.top < innerHeight) return { top: box.top, bottom: Math.min(box.bottom, box.top + 40), left: box.left };
      }
      return { top: innerHeight / 3, bottom: innerHeight / 3, left: innerWidth / 2 - 160 };
    }

    // ---------- acting on a choice ----------

    async function copy(text, root) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Clipboard API is unavailable on insecure pages; fall back to a
        // temporary selection inside our own shadow root.
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("aria-hidden", "true");
        area.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
        root.append(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
      }
    }

    // `extend`: characters after the selection the choice also replaces (a
    // phrasal verb's particle: "give up" → "quit").
    function replaceInField(target, text, extend = 0) {
      const field = target.el;
      field.focus();
      field.setSelectionRange(target.start, target.end + extend);
      // execCommand keeps the browser's own undo (Ctrl+Z) working.
      if (!document.execCommand("insertText", false, text)) {
        field.setRangeText(text, target.start, target.end + extend, "end");
        field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }

    function replaceInEditable(target, text, extend = 0) {
      const range = extend ? UI.extendRange(target.range, extend) : target.range;
      target.el.focus();
      const sel = UI.deepSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand("insertText", false, text)) {
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
      }
    }

    // Static page text: a visual preview only (reverts on reload), with Undo.
    function replaceOnPage(target, text, extend = 0) {
      const range = extend ? UI.extendRange(target.range, extend) : target.range;
      const original = range.cloneContents();
      const node = document.createTextNode(text);
      range.deleteContents();
      range.insertNode(node);
      range.selectNode(node);
      return () => {
        const at = document.createRange();
        at.selectNode(node);
        at.deleteContents();
        at.insertNode(original);
      };
    }

    // ---------- the popover ----------

    function close({ restoreFocus = true } = {}) {
      cleanup?.();
      cleanup = null;
      host?.remove();
      host = null;
      if (restoreFocus && window.__betterWords.lastTarget?.el) window.__betterWords.lastTarget.el.focus({ preventScroll: true });
    }

    // Below the selection if it fits, otherwise above; always on screen.
    function position(panelHost, panel, rect) {
      const margin = 8;
      const { clientWidth: viewW, clientHeight: viewH } = document.documentElement; // excludes scrollbars
      const box = panel?.getBoundingClientRect() || { width: 340, height: 300 };
      let top = rect.bottom + margin;
      if (top + box.height > viewH - margin && rect.top - margin - box.height > margin) top = rect.top - margin - box.height;
      top = Math.max(margin, Math.min(top, viewH - box.height - margin));
      const left = Math.max(margin, Math.min(rect.left, viewW - box.width - margin));
      panelHost.style.top = `${top + scrollY}px`;
      panelHost.style.left = `${left + scrollX}px`;
    }

    async function open() {
      // Set by the service worker just before injecting us.
      const trigger = window.__betterWordsTrigger;
      window.__betterWordsTrigger = null;
      close({ restoreFocus: false });
      // A double-click that became a triple-click (a whole paragraph) before
      // we got here isn't a request for alternatives.
      if (trigger === "double-click" && !/^\p{L}[\p{L}'’-]*$/u.test(String(UI.deepSelection() || "").trim()) && !isFieldWord()) return;
      const target = captureTarget();
      window.__betterWords.lastTarget = target;
      const rect = target ? anchorRect(target) : fallbackRect();

      host = document.createElement("better-words-popover");
      host.style.cssText = "position:absolute;z-index:2147483647;top:0;left:0;";
      // Match the page under the selection, not just the computer's setting.
      host.dataset.theme = UI.pageTheme(target?.el || target?.range?.startContainer || UI.deepActiveElement());
      const shadow = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = UI.STYLES;
      const mount = document.createElement("div");
      mount.className = "bw-root";
      shadow.append(style, mount);
      document.documentElement.append(host);

      let result;
      try {
        result = target
          ? await chrome.runtime.sendMessage({ type: "better-words:lookup", text: target.text, before: target.before, after: target.after })
          : { error: "Select a word first, then choose “Find better words”." };
      } catch {
        result = null;
      }
      result ??= { error: "Better Words couldn't look that up. Reload the page and try again." };
      if (!host) return; // closed while waiting

      const canReplace = target && (target.kind === "field" || target.kind === "editable");
      const state = { result, readingIndex: 0, canReplace, pageText: target?.kind === "page", showClose: true, status: null };
      let undo = null;

      const draw = (focus = true) => {
        const view = UI.render(mount, state, handlers);
        position(host, mount.firstElementChild, rect);
        if (focus) view.focusFirst();
      };
      const handlers = {
        onReading(i) { state.readingIndex = i; state.status = null; draw(); },
        onClose: () => close(),
        onUndo() { undo?.(); undo = null; close({ restoreFocus: false }); },
        async onPick(word, action) {
          const extend = result.readings?.[state.readingIndex]?.extend || 0;
          if (action === "copy" || (action === "primary" && !canReplace)) {
            const ok = await copy(word, shadow);
            state.status = { text: ok ? `Copied “${word}”` : "Couldn't copy on this page" };
            draw(false);
            const shown = host;
            setTimeout(() => { if (host === shown) close(); }, ok ? 900 : 2000);
            return;
          }
          if (canReplace) {
            close({ restoreFocus: false });
            if (target.kind === "field") replaceInField(target, word, extend);
            else replaceInEditable(target, word, extend);
            return;
          }
          undo = replaceOnPage(target, word, extend);
          state.status = { text: `Replaced with “${word}” (preview only)`, undo: true };
          draw(false);
          /** @type {HTMLElement | null} */ (mount.querySelector(".bw-action"))?.focus();
        }
      };
      draw();

      const onKey = (event) => {
        if (event.key === "Escape") { event.stopPropagation(); close(); }
        if (event.key === "Tab") {
          // Keep focus inside the popover while it's open.
          const focusables = [...mount.querySelectorAll("button:not([tabindex='-1'])")];
          if (!focusables.length) return;
          const i = focusables.indexOf(shadow.activeElement);
          event.preventDefault();
          /** @type {HTMLElement} */ (focusables[(i + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length]).focus();
        }
      };
      const onPointer = (event) => { if (!event.composedPath().includes(host)) close({ restoreFocus: false }); };
      shadow.addEventListener("keydown", onKey);
      document.addEventListener("pointerdown", onPointer, true);
      cleanup = () => document.removeEventListener("pointerdown", onPointer, true);
    }

    window.__betterWords = { open, lastTarget: null };
  }
  window.__betterWords.open();
})();
