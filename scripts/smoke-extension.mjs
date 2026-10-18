// End-to-end check of the unpacked extension in a real (headless) Chrome
// with a throwaway profile: loads it, asks the service worker for a few
// lookups the way the popover does, and reports whether the sentence model
// answered and how long each lookup took.
//
// Usage: node scripts/smoke-extension.mjs [path to chrome.exe]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHROME = process.argv[2] || process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const CASES = [
  ["The kitchen was ", "bright", " with morning sunlight."],
  ["The kitchen was ", "bright", " with morning sunlight."],
  ["He made a very ", "nice", " distinction between the two ideas."],
  ["What is the ", "point", " of arguing about it now?"],
  ["She decided to ", "run", " for mayor next year."]
];

const profile = mkdtempSync(join(tmpdir(), "bw-smoke-"));
const chrome = spawn(CHROME, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const [, , , toChrome, fromChrome] = chrome.stdio;

// DevTools protocol over the pipe: JSON messages separated by NUL.
let nextId = 1, buffer = "";
const pending = new Map();
fromChrome.on("data", (chunk) => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    const waiter = pending.get(message.id);
    if (!waiter) continue;
    pending.delete(message.id);
    message.error ? waiter.reject(new Error(`${message.error.message} ${message.error.data || ""}`)) : waiter.resolve(message.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  toChrome.write(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }) + "\0");
});
const evaluate = async (sessionId, expression) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
};

try {
  const { id } = await send("Extensions.loadUnpacked", { path: resolve(".") });
  const { targetId } = await send("Target.createTarget", { url: `chrome-extension://${id}/src/popup/popup.html` });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await new Promise((r) => setTimeout(r, 1000));
  for (const [before, text, after] of CASES) {
    const answer = await evaluate(sessionId, `(async () => {
      const t = performance.now();
      const r = await chrome.runtime.sendMessage({ type: "better-words:lookup", text: ${JSON.stringify(text)}, before: ${JSON.stringify(before)}, after: ${JSON.stringify(after)} });
      return { ms: Math.round(performance.now() - t), model: Boolean(r.sentenceModel), error: r.error, words: r.readings?.[0]?.groups.map((g) => g.label + ": " + g.words.join(", ")).join(" | ") };
    })()`);
    console.log(`${before}[${text}]${after}\n  ${answer.ms} ms, sentence model ${answer.model ? "used" : "NOT used"}${answer.error ? `, error: ${answer.error}` : ""}\n  ${answer.words}`);
  }
  const { targetInfos } = await send("Target.getTargets");
  const offscreen = targetInfos.find((t) => t.url.includes("offscreen.html"));
  if (offscreen) {
    const { sessionId: s } = await send("Target.attachToTarget", { targetId: offscreen.targetId, flatten: true });
    console.log(`offscreen document: crossOriginIsolated ${await evaluate(s, "crossOriginIsolated")}`);
  } else console.log("offscreen document: not open");
} catch (error) {
  console.error("Smoke test failed:", error.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
  await new Promise((r) => setTimeout(r, 1000));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
