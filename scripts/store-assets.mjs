// Renders the Chrome Web Store images into store/: four 1280×800
// screenshots (store/scene.html, with the real popover, index and sentence
// model) and the 440×280 promo tile (store/promo.html). Uses a headless
// Chrome with a throwaway profile and its own copy of the demo server.
//
// Usage: node scripts/store-assets.mjs [path to chrome.exe]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.argv[2] || process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 8795;
const SHOTS = [
  { file: "store/screenshot-1.png", path: "store/scene.html?s=1", width: 1280, height: 800, scheme: "light" },
  { file: "store/screenshot-2.png", path: "store/scene.html?s=2", width: 1280, height: 800, scheme: "light" },
  { file: "store/screenshot-3.png", path: "store/scene.html?s=3", width: 1280, height: 800, scheme: "light" },
  { file: "store/screenshot-4.png", path: "store/scene.html?s=4", width: 1280, height: 800, scheme: "dark" },
  { file: "store/promo-small.png", path: "store/promo.html", width: 440, height: 280, scheme: "light" }
];

const server = spawn(process.execPath, ["scripts/demo-server.mjs"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "bw-store-"));
const chrome = spawn(CHROME, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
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
    message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  toChrome.write(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }) + "\0");
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await wait(800); // the demo server starting
  for (const shot of SHOTS) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Emulation.setDeviceMetricsOverride", { width: shot.width, height: shot.height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: shot.scheme }] }, sessionId);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId); // show the selection
    await send("Page.enable", {}, sessionId);
    await send("Page.navigate", { url: `http://localhost:${PORT}/${shot.path}` }, sessionId);
    const started = Date.now();
    for (;;) {
      const { result } = await send("Runtime.evaluate", { expression: "document.body?.dataset.ready === '1'", returnByValue: true }, sessionId);
      if (result.value) break;
      if (Date.now() - started > 30000) throw new Error(`${shot.path} never got ready`);
      await wait(200);
    }
    const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: shot.width, height: shot.height, scale: 1 } }, sessionId);
    writeFileSync(shot.file, Buffer.from(data, "base64"));
    console.log(`${shot.file} (${shot.width}×${shot.height})`);
    await send("Target.closeTarget", { targetId });
  }
} catch (error) {
  console.error("Failed:", error.message);
  process.exitCode = 1;
} finally {
  chrome.kill();
  server.kill();
  await wait(1000);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
