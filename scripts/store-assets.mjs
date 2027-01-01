// Renders the launch images with the real popover, index and sentence model
// in a headless Chrome (scripts/lib/chrome.mjs) and its own copy of the
// demo server:
//   store/screenshot-1…4.png   Chrome Web Store screenshots, 1280×800 (store/scene.html)
//   store/promo-small.png      Web Store small promo tile, 440×280 (store/promo.html)
//   dist/website/shot-email.png  the first scene without its caption (the website's hero)
//   dist/website/zoom-*.png    close-ups in a narrow window, at 2× (feature rows, and the hero on phones)
//   dist/website/og.png        the website's link-preview image, 1200×630 (store/og.html)
//   store/promo-marquee.png    Web Store marquee promo tile, 1400×560 (store/marquee.html)
// The website is kept elsewhere, so its images only go to dist/website/, to be copied from there.
//
// Usage: node scripts/store-assets.mjs [path to chrome.exe]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { launchChrome, DEFAULT_CHROME } from "./lib/chrome.mjs";

const CHROME = process.argv[2] || DEFAULT_CHROME;
const PORT = 8795;
const SCENES = ["email", "article", "message", "feedback"]; // store/scene.html?s=1…4
const SHOTS = [
  ...SCENES.map((_, i) => ({ file: `store/screenshot-${i + 1}.png`, path: `store/scene.html?s=${i + 1}`, width: 1280, height: 800, scheme: i === 3 ? "dark" : "light" })),
  { file: "store/promo-small.png", path: "store/promo.html", width: 440, height: 280, scheme: "light" },
  // The window starts near the top without a caption; 640 px tall keeps the popover.
  { file: "dist/website/shot-email.png", path: "store/scene.html?s=1&bare=1", width: 1280, height: 640, scheme: "light" },
  ...SCENES.map((name, i) => ({ file: `dist/website/zoom-${name}.png`, path: `store/scene.html?s=${i + 1}&bare=1&narrow=1`, width: 1280, height: 800, scheme: i === 3 ? "dark" : "light", zoom: true })),
  { file: "dist/website/og.png", path: "store/og.html", width: 1200, height: 630, scheme: "light" },
  { file: "store/promo-marquee.png", path: "store/marquee.html", width: 1400, height: 560, scheme: "light" }
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync("dist/website", { recursive: true });
const server = spawn(process.execPath, ["scripts/demo-server.mjs"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
const browser = await launchChrome({ chrome: CHROME });
try {
  await wait(800); // the demo server starting
  for (const shot of SHOTS) {
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    await browser.send("Emulation.setDeviceMetricsOverride", { width: shot.width, height: shot.height, deviceScaleFactor: shot.zoom ? 2 : 1, mobile: false }, sessionId);
    await browser.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: shot.scheme }] }, sessionId);
    await browser.send("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId); // show the selection
    await browser.send("Page.enable", {}, sessionId);
    await browser.send("Page.navigate", { url: `http://localhost:${PORT}/${shot.path}` }, sessionId);
    const started = Date.now();
    while (!(await browser.evaluate(sessionId, "document.body?.dataset.ready === '1'"))) {
      if (Date.now() - started > 30000) throw new Error(`${shot.path} never got ready`);
      await wait(200);
    }
    // A close-up: the narrow window and the panel, with a margin of background.
    const clip = shot.zoom
      ? await browser.evaluate(sessionId, `(() => {
          const win = document.querySelector(".window").getBoundingClientRect();
          const panel = document.querySelector("better-words-popover").getBoundingClientRect();
          const right = Math.max(win.right, panel.right) + 32, bottom = Math.max(win.bottom, panel.bottom) + 32;
          return { x: 0, y: 0, width: right, height: bottom, scale: 1 };
        })()`)
      : { x: 0, y: 0, width: shot.width, height: shot.height, scale: 1 };
    const { data } = await browser.send("Page.captureScreenshot", { format: "png", clip }, sessionId);
    writeFileSync(shot.file, Buffer.from(data, "base64"));
    console.log(`${shot.file} (${Math.round(clip.width)}×${Math.round(clip.height)}${shot.zoom ? " at 2×" : ""})`);
    await browser.send("Target.closeTarget", { targetId });
  }
} catch (error) {
  console.error("Failed:", error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
