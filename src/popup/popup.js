// Toolbar popup: look up a typed word. Reads the index directly (no service
// worker round trip) and offers copy only — there's no selection to replace.
import { lookup } from "../lookup.js";
import { isLogging, setLogging, getEntries, clearEntries, logLookup, logOutcome } from "../usage-log.js";
import { isSentenceModelOn, setSentenceModel } from "../lm/settings.js";
import { isDoubleClickOn, setDoubleClick } from "../double-click.js";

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
      const reading = state.result.readings?.[state.readingIndex];
      state.logId ??= await logLookup({ text: input.value, source: "popup" }, state.result);
      await logOutcome(state.logId, { action: "copy", word, group: reading?.groups.find((g) => g.words.includes(word))?.keys.join("+"), reading: reading && `${reading.lemma}|${reading.pos}` });
      refreshLog();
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
document.getElementById("search").addEventListener("submit", async (event) => {
  event.preventDefault();
  clearTimeout(timer);
  await search(input.value, true);
  // Only deliberate searches are logged, not every keystroke.
  if (state) { state.logId = await logLookup({ text: input.value, source: "popup" }, state.result); refreshLog(); }
});
// Down arrow from the box jumps into the results.
input.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); results.querySelector(".bw-chip[tabindex='0']")?.focus(); }
});

// ---------- double-click to open ----------

const dblclickOn = document.getElementById("dblclick-on");
isDoubleClickOn().then((on) => (dblclickOn.checked = on));
// Asking for site access must happen straight from the click. Chrome's
// prompt may close this popup; the service worker finishes the setup.
dblclickOn.addEventListener("change", () => {
  setDoubleClick(dblclickOn.checked).then((on) => (dblclickOn.checked = on), () => (dblclickOn.checked = !dblclickOn.checked));
});

// ---------- sentence model ----------

const lmOn = document.getElementById("lm-on");
isSentenceModelOn().then((on) => (lmOn.checked = on));
lmOn.addEventListener("change", () => setSentenceModel(lmOn.checked));

// ---------- private usage log ----------

const logOn = document.getElementById("log-on");
const logCount = document.getElementById("log-count");
const exportButton = document.getElementById("log-export");
const clearButton = document.getElementById("log-clear");

async function refreshLog() {
  const [on, entries] = await Promise.all([isLogging(), getEntries()]);
  logOn.checked = on;
  logCount.textContent = `${entries.length} ${entries.length === 1 ? "lookup" : "lookups"} logged`;
  exportButton.disabled = clearButton.disabled = entries.length === 0;
}

logOn.addEventListener("change", async () => { await setLogging(logOn.checked); refreshLog(); });

exportButton.addEventListener("click", async () => {
  const entries = await getEntries();
  const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), version: chrome.runtime.getManifest().version, entries }, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `better-words-log-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
});

clearButton.addEventListener("click", async () => {
  if (!confirm("Delete every logged lookup? This can't be undone.")) return;
  await clearEntries();
  refreshLog();
});

refreshLog();
