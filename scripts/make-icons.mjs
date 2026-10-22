// Renders the extension's icon from its one master file, icons/icon.svg:
//   icons/icon-16/32/48/128.png   toolbar, menus, extensions page, Web Store
//   src/content/double-click.js   the same SVG, inline, in the double-click button
// The website and store images use icons/icon-*.png too, so everything shows
// the same mark. Draws with a headless Chrome (scripts/lib/chrome.mjs).
// Run: npm run icons
import { readFileSync, writeFileSync } from "node:fs";
import { launchChrome } from "./lib/chrome.mjs";

const SIZES = [16, 32, 48, 128];
const svg = readFileSync("icons/icon.svg", "utf8");
const browser = await launchChrome();
try {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  await browser.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
  for (const size of SIZES) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width: size, height: size, deviceScaleFactor: 1, mobile: false }, sessionId);
    const page = `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
    await browser.send("Page.navigate", { url: `data:text/html;base64,${Buffer.from(page).toString("base64")}` }, sessionId);
    await new Promise((r) => setTimeout(r, 300));
    const { data } = await browser.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: size, height: size, scale: 1 } }, sessionId);
    writeFileSync(`icons/icon-${size}.png`, Buffer.from(data, "base64"));
    console.log(`icons/icon-${size}.png`);
  }
} finally {
  await browser.close();
}

// The double-click button draws the icon inline (a page can't load the
// extension's files without exposing them to every site).
const file = "src/content/double-click.js";
const inline = svg.replace(/<!--[\s\S]*?-->/g, "").replace(/\s*\n\s*/g, "").replace("<svg ", '<svg aria-hidden="true" ');
const source = readFileSync(file, "utf8");
const updated = source.replace(/(\/\/ icon:start \(npm run icons\)\n\s*const ICON = )`[^`]*`;/, (_, head) => `${head}\`${inline}\`;`);
if (updated === source && !source.includes(inline)) throw new Error(`${file}: icon markers not found`);
writeFileSync(file, updated);
console.log(`${file} (inline icon)`);
