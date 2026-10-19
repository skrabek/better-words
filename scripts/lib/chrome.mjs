// A headless Chrome with a throwaway profile, driven over the DevTools
// protocol through a pipe. Shared by the smoke tests and the store images.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const DEFAULT_CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

/**
 * @param {{ chrome?: string, extensions?: boolean, headless?: boolean }} [options]
 *   extensions: allow Extensions.loadUnpacked; headless: false opens a real
 *   window (off screen), which extension page scripts need
 * @returns {Promise<{ send(method: string, params?: object, sessionId?: string): Promise<any>, events: object[],
 *   evaluate(sessionId: string, expression: string): Promise<any>, close(): Promise<void> }>}
 */
export async function launchChrome({ chrome: path = DEFAULT_CHROME, extensions = false, headless = true } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "bw-chrome-"));
  const args = [headless ? "--headless=new" : "--window-position=-32000,-32000", `--user-data-dir=${profile}`, "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars"];
  if (extensions) args.push("--enable-unsafe-extension-debugging");
  const chrome = spawn(path, [...args, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , toChrome, fromChrome] = chrome.stdio;

  // Messages are JSON separated by NUL.
  let nextId = 1, buffer = "";
  const pending = new Map();
  const events = []; // protocol events (after the domain is enabled)
  fromChrome.on("data", (chunk) => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf("\0")) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id === undefined) { events.push(message); continue; }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      message.error ? waiter.reject(new Error(`${message.error.message} ${message.error.data || ""}`.trim())) : waiter.resolve(message.result);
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
  const close = async () => {
    chrome.kill();
    await new Promise((r) => setTimeout(r, 1000));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  return { send, evaluate, close, events };
}
