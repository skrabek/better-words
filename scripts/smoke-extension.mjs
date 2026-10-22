// End-to-end check of the unpacked extension in a real (headless) Chrome
// with a throwaway profile:
//
// 1. Loads it, checks the toolbar popup's defaults, and asks the service
//    worker for a few lookups the way the popover does: whether the
//    sentence model answered, and how long each lookup took.
// 2. The double-click trigger: loads a copy whose manifest grants access to
//    all sites (headless Chrome can't click Allow on the permission prompt;
//    everything else is the real code), double-clicks words on a web page
//    with the mouse, checks the "Better words" button appears (and the panel
//    doesn't open by itself), clicks it, and times how long the panel takes.
//    Also checks that a word with no suggestions gets no button, that
//    clicking elsewhere dismisses it, and that a triple-click (selecting a
//    paragraph) shows nothing.
//
// Usage: node scripts/smoke-extension.mjs [--package] [path to chrome.exe]
//        --package tests the Web Store upload (dist/better-words-<version>.zip,
//        from npm run package) instead of this folder
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { launchChrome, DEFAULT_CHROME } from "./lib/chrome.mjs";

const args = process.argv.slice(2);
const CHROME = args.find((a) => !a.startsWith("--")) || DEFAULT_CHROME;
const PORT = 8797;
const CASES = [
  ["The kitchen was ", "bright", " with morning sunlight."],
  ["The kitchen was ", "bright", " with morning sunlight."],
  ["He made a very ", "nice", " distinction between the two ideas."],
  ["What is the ", "point", " of arguing about it now?"],
  ["She decided to ", "run", " for mayor next year."]
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Extracts a zip (stored or deflated entries, as scripts/package.mjs writes them). */
function unzip(file, dir) {
  const zip = readFileSync(file);
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  let at = zip.readUInt32LE(end + 16);
  const count = zip.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + size);
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), method === 8 ? inflateRawSync(body) : body);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return count;
}

// What to test: this folder, or the packaged upload unpacked into a temporary one.
let ROOT = resolve(".");
if (args.includes("--package")) {
  const zip = `dist/better-words-${JSON.parse(readFileSync("manifest.json", "utf8")).version}.zip`;
  ROOT = mkdtempSync(join(tmpdir(), "bw-package-"));
  console.log(`Testing the package ${zip} (${unzip(zip, ROOT)} files)`);
}

async function lookups() {
  const browser = await launchChrome({ chrome: CHROME, extensions: true });
  try {
    const { id } = await browser.send("Extensions.loadUnpacked", { path: ROOT });
    const { targetId } = await browser.send("Target.createTarget", { url: `chrome-extension://${id}/src/popup/popup.html` });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    await wait(1000);
    const settings = await browser.evaluate(sessionId, `({ doubleClick: document.getElementById("dblclick-on").checked, model: document.getElementById("lm-on").checked })`);
    console.log(`Popup: double-click ${settings.doubleClick ? "on" : "off"} (off by default), sentence model ${settings.model ? "on" : "off"}`);
    for (const [i, [before, text, after]] of CASES.entries()) {
      if (i === 1) await wait(2500); // the first lookup starts loading the sentence model
      const answer = await browser.evaluate(sessionId, `(async () => {
        const t = performance.now();
        const r = await chrome.runtime.sendMessage({ type: "better-words:lookup", text: ${JSON.stringify(text)}, before: ${JSON.stringify(before)}, after: ${JSON.stringify(after)} });
        return { ms: Math.round(performance.now() - t), model: Boolean(r.sentenceModel), error: r.error, words: r.readings?.[0]?.groups.map((g) => g.label + ": " + g.words.join(", ")).join(" | ") };
      })()`);
      console.log(`${before}[${text}]${after}\n  ${answer.ms} ms, sentence model ${answer.model ? "used" : "not used"}${answer.error ? `, error: ${answer.error}` : ""}\n  ${answer.words}`);
    }
  } finally {
    await browser.close();
  }
}

async function doubleClick() {
  // A copy of the extension with site access granted up front.
  const copy = mkdtempSync(join(tmpdir(), "bw-granted-"));
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  manifest.host_permissions = manifest.optional_host_permissions;
  writeFileSync(join(copy, "manifest.json"), JSON.stringify(manifest));
  // Real copies: Chrome won't load page scripts through a link that leads
  // outside the extension's folder. The big model folder is linked; only
  // the offscreen page reads it.
  for (const dir of ["src", "data", "icons"]) cpSync(join(ROOT, dir), join(copy, dir), { recursive: true });
  symlinkSync(join(ROOT, "lm"), join(copy, "lm"), "junction");
  for (const file of ["LICENSE", "DATA-LICENSES.md"]) copyFileSync(join(ROOT, file), join(copy, file));
  const server = spawn(process.execPath, ["scripts/demo-server.mjs"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
  const browser = await launchChrome({ chrome: CHROME, extensions: true });
  try {
    await browser.send("Extensions.loadUnpacked", { path: copy });
    await wait(1500); // the service worker registers the page script
    // The private usage log records whether each lookup used the sentence model.
    const worker = (await browser.send("Target.getTargets")).targetInfos.find((t) => t.type === "service_worker" && t.url.endsWith("/src/background.js"));
    const { sessionId: workerSession } = await browser.send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
    await browser.evaluate(workerSession, `chrome.storage.local.set({ "usageLog.enabled": true })`);
    const { targetId } = await browser.send("Target.createTarget", { url: `http://localhost:${PORT}/site/privacy.html` });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    await wait(1500);
    const at = (word) => browser.evaluate(sessionId, `(() => {
      const walker = document.createTreeWalker(document.querySelector("main") || document.body, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const i = node.textContent.search(/\\b${word}\\b/);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + ${word.length});
        const r = range.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    })()`);
    const click = async ({ x, y }, count) => {
      await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sessionId);
      for (let n = 1; n <= count; n++) {
        await browser.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: n }, sessionId);
        await browser.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: n }, sessionId);
      }
    };
    const popoverShown = () => browser.evaluate(sessionId, `(() => { const h = document.querySelector("better-words-popover"); return Boolean(h && h.getBoundingClientRect().height > 0); })()`);
    const dismiss = async () => { await click({ x: 5, y: 5 }, 1); await wait(300); };
    // The "Better words" button a double-click shows; null when there isn't one.
    const chipAt = () => browser.evaluate(sessionId, `(() => { const c = document.querySelector("better-words-chip"); if (!c) return null; const r = c.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);

    // The first opens before the sentence model has loaded; the last, after.
    for (const word of ["alternative", "computer", "entirely", "pause", "built"]) {
      if (word === "pause") { await wait(2500); continue; }
      await click(await at(word), 2);
      await wait(150);
      const chip = await chipAt();
      const opened = await popoverShown();
      if (!chip || opened) {
        console.log(`Double-click "${word}": ${!chip ? "no button appeared" : "the panel opened by itself (it shouldn't)"}`);
        await dismiss();
        continue;
      }
      const start = Date.now();
      await click(chip, 1);
      let ms = null;
      while (Date.now() - start < 4000) {
        if (await popoverShown()) { ms = Date.now() - start; break; }
        await wait(15);
      }
      const selected = await browser.evaluate(sessionId, "String(getSelection())");
      await wait(100);
      const entries = await browser.evaluate(workerSession, `chrome.storage.local.get("usageLog.entries").then((r) => r["usageLog.entries"] || [])`);
      const model = entries.at(-1)?.text === selected.trim() ? (entries.at(-1).sentenceModel ? ", with the sentence model" : ", without the sentence model") : "";
      console.log(`Double-click "${word}" shows the button; clicking it ${ms === null ? "did NOT open the panel" : `opened the panel on "${selected}" after ${ms} ms${model}`}`);
      await dismiss();
    }

    // A word with no suggestions gets no button.
    await click(await at("Chrome"), 2);
    await wait(300);
    console.log(`Double-click "Chrome" (no suggestions): ${(await chipAt()) ? "button shown (unexpected)" : "no button, as expected"}`);
    await dismiss();

    // Ignoring the button: clicking elsewhere removes it, and nothing opens.
    await click(await at("computer"), 2);
    await wait(150);
    const shown = Boolean(await chipAt());
    await click({ x: 5, y: 5 }, 1);
    await wait(300);
    console.log(`Double-click then click elsewhere: button ${shown ? "appeared, then" : "never appeared, and"} ${(await chipAt()) ? "stayed (unexpected)" : "went away"}; panel ${(await popoverShown()) ? "opened (unexpected)" : "didn't open"}`);

    await click(await at("suggests"), 3);
    await wait(500);
    console.log(`Triple-click (selects the paragraph): ${(await chipAt()) || (await popoverShown()) ? "button or panel showing (unexpected)" : "no button, no panel, as expected"}`);
  } finally {
    await browser.close();
    server.kill();
    rmSync(copy, { recursive: true, force: true });
  }
}

try {
  await lookups();
  await doubleClick();
} catch (error) {
  console.error("Smoke test failed:", error.message);
  process.exitCode = 1;
} finally {
  if (ROOT !== resolve(".")) rmSync(ROOT, { recursive: true, force: true });
}
