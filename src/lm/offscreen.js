// The hidden page that runs the sentence model for the service worker
// (src/background.js), which can't run it itself. It loads the model on the
// first request and closes itself after a while without lookups, giving its
// memory back; the next lookup opens it again.
//
// While the model is loading (about a second), requests are answered at
// once with { loading: true }, so lookups go ahead without it instead of
// waiting. ONNX Runtime runs in a worker (proxy), so loading never blocks
// this page from answering.
import { loadEngine } from "./engine.js";

const IDLE_CLOSE_MS = 10 * 60 * 1000;
let engine = null; // the loading or loaded engine
let ready = null; // the loaded engine
let idleTimer = null;

function load() {
  engine ??= loadEngine({ proxy: true }).then(
    (e) => (ready = e),
    (error) => {
      engine = null; // try loading again next time
      throw error;
    }
  );
  return engine;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "better-words:fit") return false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => close(), IDLE_CLOSE_MS);
  if (!ready) {
    load().catch((error) => console.info("Better Words: sentence model didn't load:", error.message));
    sendResponse({ loading: true });
    return false;
  }
  ready.fit(message.request).then(sendResponse, (error) => sendResponse({ error: error.message }));
  return true; // respond asynchronously
});
