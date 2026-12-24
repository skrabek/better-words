// Toolbar popup: look up a typed word. Reads the index directly (no service
// worker round trip) and offers copy only — there's no selection to replace.
import { lookup } from "../lookup.js";
import { isDoubleClickOn, setDoubleClick } from "../double-click.js";

const style = document.createElement("style");
style.textContent = BetterWordsUI.STYLES;
document.head.append(style);

const input = /** @type {HTMLInputElement} */ (document.getElementById("word"));
const results = document.getElementById("results");
const help = document.getElementById("help");
const loadShard = (id) => fetch(`../../data/index/${id.toString(16).padStart(2, "0")}.json`).then((r) => r.json());

globalThis.chrome?.commands?.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === "find-better-words")?.shortcut;
  if (shortcut) document.getElementById("shortcut").textContent = shortcut;
});

// ---------- "Did you mean …?" ----------

// The 40,000 most common words (most common first), loaded on the first
// search that finds nothing.
let common = null;
const commonWords = () => (common ??= fetch("../../data/context-words.txt").then((r) => r.text()).then((t) => new Map(t.split(/\r?\n/).map((w, i) => [w, i]))));

/** Every word one edit away (a letter deleted, swapped, changed or added). */
function edits(word) {
  const out = new Set();
  const letters = "abcdefghijklmnopqrstuvwxyz";
  for (let i = 0; i <= word.length; i++) {
    const [a, b] = [word.slice(0, i), word.slice(i)];
    if (b) out.add(a + b.slice(1));
    if (b.length > 1) out.add(a + b[1] + b[0] + b.slice(2));
    for (const c of letters) {
      if (b) out.add(a + c + b.slice(1));
      out.add(a + c + b);
    }
  }
  out.delete(word);
  return out;
}

/** Common words spelled almost like `text` that have suggestions, most common first. */
async function spellings(text) {
  const word = text.trim().toLowerCase();
  if (!/^[a-z]{3,}$/.test(word)) return [];
  const rank = await commonWords();
  const known = (set) => [...set].filter((w) => rank.has(w)).sort((a, b) => rank.get(a) - rank.get(b));
  let found = known(edits(word));
  if (!found.length && word.length >= 5) found = known(new Set([...edits(word)].flatMap((w) => [...edits(w)])));
  const out = [];
  for (const w of found.slice(0, 12)) {
    if (!(await lookup(w, {}, { loadShard })).error) out.push(w);
    if (out.length === 4) break;
  }
  return out;
}

// ---------- results ----------

let state = null;
let request = 0;

function draw(focus = false) {
  help.hidden = Boolean(state);
  if (!state) return results.replaceChildren();
  const view = BetterWordsUI.render(results, state, {
    onReading(i) { state.readingIndex = i; state.status = null; draw(true); },
    onClose() {},
    onSearch(word) { input.value = word; search(word, true); },
    async onPick(word) {
      try {
        await navigator.clipboard.writeText(word);
        state.status = { text: `Copied “${word}”` };
      } catch {
        state.status = { text: `Couldn't copy “${word}”` };
      }
      draw();
      /** @type {HTMLElement | null} */ (results.querySelector(".bw-chip"))?.focus();
    }
  });
  // The popup isn't a dialog; the panel is just a results region here.
  const panel = results.firstElementChild;
  panel.setAttribute("role", "region");
  panel.removeAttribute("aria-modal");
  if (focus) view.focusFirst();
}

async function search(text, focusResults) {
  const id = ++request;
  if (!text.trim()) { state = null; return draw(); }
  let result;
  try {
    result = await lookup(text, {}, { loadShard });
    if (result.error && /^No suggestions/.test(result.error)) result.alternatives = await spellings(text);
  } catch {
    result = { error: "Couldn't load suggestions. Close this and try again.", original: text.trim() };
  }
  if (id !== request) return; // a newer search finished first
  state = { result, readingIndex: 0, canReplace: false, pageText: false, showClose: false, showTitle: false, status: null };
  draw(focusResults);
}

let timer;
input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => search(input.value, false), 120);
});
document.getElementById("search").addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(timer);
  search(input.value, true);
});
// Down arrow from the box jumps into the results.
input.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); /** @type {HTMLElement | null} */ (results.querySelector(".bw-chip[tabindex='0'], .bw-chip"))?.focus(); }
});

// ---------- double-click to open ----------

const dblclickOn = /** @type {HTMLInputElement} */ (document.getElementById("dblclick-on"));
isDoubleClickOn().then((on) => (dblclickOn.checked = on));
// Asking for site access must happen straight from the click. Chrome's
// prompt may close this popup; the service worker finishes the setup.
dblclickOn.addEventListener("change", () => {
  setDoubleClick(dblclickOn.checked).then((on) => (dblclickOn.checked = on), () => (dblclickOn.checked = !dblclickOn.checked));
});
