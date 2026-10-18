// Toolbar popup: look up a typed word. Reads the index directly (no service
// worker round trip) and offers copy only — there's no selection to replace.
import { lookup } from "../lookup.js";

const style = document.createElement("style");
style.textContent = BetterWordsUI.STYLES;
document.head.append(style);

const input = document.getElementById("word");
const results = document.getElementById("results");
const loadShard = (id) => fetch(`../../data/index/${id.toString(16).padStart(2, "0")}.json`).then((r) => r.json());

globalThis.chrome?.commands?.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === "find-better-words")?.shortcut;
  if (shortcut) document.getElementById("shortcut").textContent = shortcut;
});

let state = null;
let request = 0;

function draw(focus = false) {
  if (!state) return results.replaceChildren();
  const view = BetterWordsUI.render(results, state, {
    onReading(i) { state.readingIndex = i; state.status = null; draw(true); },
    onClose() {},
    async onPick(word) {
      await navigator.clipboard.writeText(word);
      state.status = { text: `Copied “${word}”` };
      draw();
      results.querySelector(".bw-chip")?.focus();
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
  const result = await lookup(text, {}, { loadShard });
  if (id !== request) return; // a newer search finished first
  state = { result, readingIndex: 0, canReplace: false, pageText: false, showClose: false, status: null };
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
  if (event.key === "ArrowDown") { event.preventDefault(); results.querySelector(".bw-chip[tabindex='0']")?.focus(); }
});
