// Service worker: the context menu, the keyboard shortcut, and lookups.
// Everything is answered from the bundled index and model — no network,
// nothing about the page or selection leaves the browser.
import { lookup } from "./lookup.js";
import { makeSpace } from "./senses.js";
import { logLookup, logOutcome } from "./usage-log.js";
import { isSentenceModelOn } from "./lm/settings.js";

const MENU_ID = "better-words";
const CONTENT_FILES = ["src/ui/results.js", "src/content/popover.js"];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: "Find better words", contexts: ["selection", "editable"] });
});

// Shards are small (≤ ~31 KB); keep the ones we've read while the worker lives.
const shardCache = new Map();
function loadShard(id) {
  if (!shardCache.has(id)) {
    const url = chrome.runtime.getURL(`data/index/${id.toString(16).padStart(2, "0")}.json`);
    const pending = fetch(url).then((r) => r.json());
    pending.catch(() => shardCache.delete(id));
    shardCache.set(id, pending);
  }
  return shardCache.get(id);
}

// The part-of-speech model (about 1 MB), loaded on the first lookup with context.
let tagger = null;
function loadTagger() {
  tagger ??= fetch(chrome.runtime.getURL("data/tagger.json")).then((r) => r.json());
  tagger.catch(() => (tagger = null));
  return tagger;
}

// Context vectors for picking a word's meaning (about 12 MB, loaded once).
let space = null;
function loadSpace() {
  space ??= Promise.all([
    fetch(chrome.runtime.getURL("data/context-words.txt")).then((r) => r.text()),
    fetch(chrome.runtime.getURL("data/context-vectors.bin")).then((r) => r.arrayBuffer())
  ]).then(([words, vectors]) => makeSpace(words, vectors));
  space.catch(() => (space = null));
  return space;
}

// The sentence model (src/lm/) runs in an offscreen document, since a
// service worker can't. A lookup waits at most FIT_WAIT_MS for it — the
// first one also loads it, about a second — and otherwise goes ahead
// without it.
const OFFSCREEN_URL = "src/lm/offscreen.html";
const FIT_WAIT_MS = 2500;
let opening = null;
async function openOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  opening ??= chrome.offscreen
    .createDocument({ url: OFFSCREEN_URL, reasons: ["WORKERS"], justification: "Runs Better Words' bundled language model, which checks which suggestions fit the sentence, on this computer." })
    .finally(() => (opening = null));
  await opening;
}

async function scoreFit(request) {
  if (!(await isSentenceModelOn())) return null;
  try {
    await openOffscreen();
    const answer = await Promise.race([
      chrome.runtime.sendMessage({ type: "better-words:fit", request }),
      new Promise((resolve) => setTimeout(resolve, FIT_WAIT_MS, null))
    ]);
    return answer && !answer.error ? answer : null;
  } catch (error) {
    console.info("Better Words: sentence model unavailable:", error.message);
    return null;
  }
}

async function openPopover(tabId, frameIds) {
  try {
    await chrome.scripting.executeScript({ target: frameIds ? { tabId, frameIds } : { tabId }, files: CONTENT_FILES });
  } catch (error) {
    // Browser pages (chrome://, the Web Store, PDFs) don't allow scripts.
    console.info("Better Words can't run on this page:", error.message);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID && tab?.id !== undefined) openPopover(tab.id, [info.frameId ?? 0]);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "find-better-words") return;
  tab ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  // The shortcut doesn't say which frame has focus; the top frame covers
  // almost every case (the context menu handles frames precisely).
  if (tab?.id !== undefined) openPopover(tab.id, [0]);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "better-words:outcome") {
    logOutcome(message.id, message.outcome);
    return false;
  }
  if (message?.type !== "better-words:lookup") return false;
  lookup(message.text, { before: message.before, after: message.after }, { loadShard, loadTagger, loadSpace, scoreFit })
    // The private usage log (off unless turned on in the popup).
    .then(async (result) => ({ ...result, logId: await logLookup({ ...message, source: "page" }, result) }))
    .then(sendResponse, (error) => sendResponse({ error: `Lookup failed: ${error.message}` }));
  return true; // respond asynchronously
});
