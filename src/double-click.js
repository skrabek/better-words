// The opt-in double-click button: double-click a word on any page and a
// button to open the popover appears. That needs a small script on every page
// (src/content/double-click.js), so the trigger is on exactly when Better
// Words has access to all sites, which the toolbar popup asks for when the
// user switches it on, and gives back when they switch it off.
//
// The service worker registers and removes the page script when that access
// changes (chrome.permissions.onAdded/onRemoved), not the popup: Chrome's
// permission prompt closes the popup before it could finish.

const SCRIPT_ID = "better-words-double-click";
// The page script uses the panel's selection helpers (src/ui/results.js).
const SCRIPT_FILES = ["src/ui/results.js", "src/content/double-click.js"];
const ALL_SITES = { origins: ["<all_urls>"] };

export function isDoubleClickOn() {
  return chrome.permissions.contains(ALL_SITES);
}

/**
 * From the popup's checkbox: asks for access to all sites (so call it
 * straight from the click), or gives it back. Resolves to whether the
 * trigger is on afterwards.
 */
export async function setDoubleClick(on) {
  if (on) return chrome.permissions.request(ALL_SITES);
  await chrome.permissions.remove(ALL_SITES);
  return false;
}

/**
 * Registers or removes the page script to match the access Better Words
 * has. With `addToOpenTabs`, pages that are already open get it too, so it
 * works without reloading them.
 */
export async function syncDoubleClick({ addToOpenTabs = false } = {}) {
  const on = await isDoubleClickOn();
  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  /** @type {chrome.scripting.RegisteredContentScript} */
  const script = { id: SCRIPT_ID, js: SCRIPT_FILES, matches: ["<all_urls>"], allFrames: true, runAt: "document_idle", persistAcrossSessions: true };
  if (on && !registered) {
    await chrome.scripting.registerContentScripts([script]);
  } else if (on && registered.js?.join() !== SCRIPT_FILES.join()) {
    // Registered by an earlier version with other files.
    await chrome.scripting.updateContentScripts([script]);
  } else if (!on && registered) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  }
  if (on && addToOpenTabs) {
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map((tab) => chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: SCRIPT_FILES }).catch(() => {})));
  }
}
