// Serves the project folder so demo/index.html can run the real popover
// and index outside the extension (for UI work and quick checks).
// Run: npm run demo, then open http://localhost:8792/demo/
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT) || 8792;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".md": "text/plain; charset=utf-8", "": "text/plain; charset=utf-8" };

createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  if (path.startsWith("..")) return res.writeHead(403).end();
  if (await stat(join(ROOT, path)).then((s) => s.isDirectory(), () => false)) path = join(path, "index.html");
  try {
    const body = await readFile(join(ROOT, path));
    // Cross-origin isolation lets the sentence model use threads, as in the extension.
    res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" }).end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(PORT, () => console.log(`Better Words demo: http://localhost:${PORT}/demo/`));
