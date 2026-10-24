// Service worker: the context menu, the keyboard shortcut, the opt-in
// double-click trigger, and lookups.
// Everything is answered from the bundled index — no network,
// nothing about the page or selection leaves the browser.
import { lookup } from "./lookup.js";
import { makeSpace } from "./senses.js";
import { logLookup, logOutcome } from "./usage-log.js";
import { isDoubleClickOn, syncDoubleClick } from "./double-click.js";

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

// The projection for the fit fingerprints in the index (77 KB, loaded once).
let fitBasis = null;
function loadFitBasis() {
  fitBasis ??= fetch(chrome.runtime.getURL("data/fit-basis.bin")).then((r) => r.arrayBuffer()).then((b) => new Float32Array(b));
  fitBasis.catch(() => (fitBasis = null));
  return fitBasis;
}

// Starts loading what a lookup needs while the popover is being injected.
function warmUp() {
  loadTagger().catch(() => {});
  loadSpace().catch(() => {});
  loadFitBasis().catch(() => {});
}

/** @param {string} [trigger] how it was opened, for the popover ("double-click") */
async function openPopover(tabId, frameIds, trigger = null) {
  warmUp();
  const target = frameIds ? { tabId, frameIds } : { tabId };
  try {
    await chrome.scripting.executeScript({ target, func: (how) => { window.__betterWordsTrigger = how; }, args: [trigger] });
    await chrome.scripting.executeScript({ target, files: CONTENT_FILES });
  } catch (error) {
    // Browser pages (chrome://, the Web Store, PDFs) don't allow scripts.
    console.info("Better Words can't run on this page:", error.message);
  }
}

// The double-click trigger's page script follows the site access the user
// grants or takes back (src/double-click.js).
syncDoubleClick().catch((error) => console.info("Better Words: double-click trigger:", error.message));
chrome.permissions.onAdded.addListener(() => syncDoubleClick({ addToOpenTabs: true }).catch(() => {}));
chrome.permissions.onRemoved.addListener(() => syncDoubleClick().catch(() => {}));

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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "better-words:has-suggestions") {
    // From the double-click trigger, before it shows its button: just the
    // word, checked against the index (no sentence, no model).
    lookup(message.text, {}, { loadShard }).then((result) => sendResponse(!result.error), () => sendResponse(false));
    return true;
  }
  if (message?.type === "better-words:open") {
    // From the double-click trigger: open in the frame the word is in.
    if (sender.tab?.id !== undefined) isDoubleClickOn().then((on) => on && openPopover(sender.tab.id, [sender.frameId ?? 0], "double-click"));
    return false;
  }
  if (message?.type === "better-words:outcome") {
    logOutcome(message.id, message.outcome);
    return false;
  }
  if (message?.type !== "better-words:lookup") return false;
  lookup(message.text, { before: message.before, after: message.after }, { loadShard, loadTagger, loadSpace, loadFitBasis })
    // The private usage log (off unless turned on in the popup).
    .then(async (result) => ({ ...result, logId: await logLookup({ ...message, source: "page" }, result) }))
    .then(sendResponse, (error) => sendResponse({ error: `Lookup failed: ${error.message}` }));
  return true; // respond asynchronously
});
