// Which frame of a tab has the keyboard focus, for the keyboard shortcut
// (it doesn't say, and editors often live in an iframe).

/**
 * Every document up the chain from a focused frame has focus too, so it's
 * the one whose own focused element isn't a frame. Frames Better Words
 * can't reach are skipped; the top frame (0) is the fallback.
 * @returns {Promise<number>} the frame id
 */
export async function focusedFrame(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => document.hasFocus() && !["IFRAME", "FRAME"].includes(document.activeElement?.tagName)
  }).catch(() => []);
  return results.find((r) => r.result === true)?.frameId ?? 0;
}
