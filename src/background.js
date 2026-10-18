// Service worker: the context menu, the keyboard shortcut, and lookups.
// Everything is answered from the bundled index — no network, no storage,
// nothing about the page or selection leaves the browser.
import { lookup } from "./lookup.js";
import { makeSpace } from "./senses.js";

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
  if (message?.type !== "better-words:lookup") return false;
  lookup(message.text, { before: message.before, after: message.after }, { loadShard, loadTagger, loadSpace })
    .then(sendResponse, (error) => sendResponse({ error: `Lookup failed: ${error.message}` }));
  return true; // respond asynchronously
});
