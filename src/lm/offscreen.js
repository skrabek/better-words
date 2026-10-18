// The hidden page that runs the sentence model for the service worker
// (src/background.js), which can't run it itself. It loads the model on the
// first request and closes itself after a while without lookups, giving its
// memory back; the next lookup opens it again.
import { loadEngine } from "./engine.js";

const IDLE_CLOSE_MS = 10 * 60 * 1000;
let engine = null;
let idleTimer = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "better-words:fit") return false;
  clearTimeout(idleTimer);
  engine ??= loadEngine();
  engine
    .then((e) => e.fit(message.request))
    .then(sendResponse, (error) => {
      engine = null; // try loading again next time
      sendResponse({ error: error.message });
    })
    .finally(() => (idleTimer = setTimeout(() => close(), IDLE_CLOSE_MS)));
  return true; // respond asynchronously
});
