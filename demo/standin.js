// Stand-in for the extension runtime on plain pages (the demo and the store
// screenshot scenes): answers the popover's lookups from the real index,
// and the sentence model (lm/, npm run fetch-lm) unless the URL has ?lm=0.
// Double-clicking a word opens it too, like the extension's opt-in trigger.
import { lookup } from "../src/lookup.js";
import { makeSpace } from "../src/senses.js";
import { loadEngine } from "../src/lm/engine.js";

const ROOT = new URL("../", import.meta.url);
const get = (path) => fetch(new URL(path, ROOT));

let engine, tagger, space;
const scoreFit = new URLSearchParams(location.search).get("lm") === "0" ? undefined : (request) => (engine ??= loadEngine()).then((e) => e.fit(request));
const loaders = {
  loadShard: (id) => get(`data/index/${id.toString(16).padStart(2, "0")}.json`).then((r) => r.json()),
  loadTagger: () => (tagger ??= get("data/tagger.json").then((r) => r.json())),
  loadSpace: () => (space ??= Promise.all([get("data/context-words.txt").then((r) => r.text()), get("data/context-vectors.bin").then((r) => r.arrayBuffer())]).then(([w, v]) => makeSpace(w, v))),
  scoreFit
};

/** The latest lookup's promise, for pages that wait for the popover (window.betterWordsLookup). */
window.chrome = {
  runtime: {
    sendMessage(m) {
      if (m.type === "better-words:lookup") return (window.betterWordsLookup = lookup(m.text, { before: m.before, after: m.after }, loaders));
      if (m.type === "better-words:has-suggestions") return lookup(m.text, {}, loaders).then((r) => !r.error);
      if (m.type === "better-words:open") {
        window.__betterWordsTrigger = "double-click";
        window.openBetterWords();
      }
      return Promise.resolve();
    }
  }
};

/** Opens the popover on the current selection, as the context menu does. */
window.openBetterWords = () => {
  for (const src of ["src/ui/results.js", "src/content/popover.js"]) {
    const s = document.createElement("script");
    s.src = `${new URL(src, ROOT).href}?${Date.now()}`;
    s.async = false;
    document.body.append(s);
  }
};

// Alt+Shift+W, like the extension's shortcut.
document.addEventListener("keydown", (e) => {
  if (e.altKey && e.shiftKey && e.code === "KeyW") {
    e.preventDefault();
    window.openBetterWords();
  }
});

// The double-click trigger, as a page script.
const trigger = document.createElement("script");
trigger.src = `${new URL("src/content/double-click.js", ROOT).href}?${Date.now()}`;
document.head.append(trigger);
