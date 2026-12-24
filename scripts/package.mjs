// Builds the Chrome Web Store upload: dist/better-words-<version>.zip with
// only what the extension needs at runtime (no scripts, tests, demo or raw
// source downloads). Before zipping it checks that every file the manifest
// names exists and that every import between the shipped scripts resolves
// inside the package, so a missing file fails here rather than in review.
//
// Usage: npm run package
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, posix } from "node:path";
import { deflateRawSync } from "node:zlib";

// What ships. Directories are included recursively.
const INCLUDE = ["manifest.json", "LICENSE", "DATA-LICENSES.md", "icons", "src", "data"];
for (const [path, how] of [["data", "npm run build-data"]]) {
  if (!existsSync(path)) {
    console.error(`${path}/ is missing: run ${how} first`);
    process.exit(1);
  }
}

const files = [];
const walk = (path) => {
  if (statSync(path).isDirectory()) for (const name of readdirSync(path).sort()) walk(posix.join(path, name));
  else if (!path.endsWith(".d.ts")) files.push(path); // types for the type check only
};
INCLUDE.forEach(walk);
const shipped = new Set(files);

// ---------- checks ----------

const problems = [];
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const named = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {})
].filter(Boolean);
for (const path of named) if (!shipped.has(path)) problems.push(`manifest.json names ${path}, which isn't in the package`);
// The Web Store rejects uploads over these lengths.
if (manifest.name.length > 75) problems.push(`manifest.json name is ${manifest.name.length} characters (75 at most)`);
if (manifest.description.length > 132) problems.push(`manifest.json description is ${manifest.description.length} characters (132 at most)`);

// Relative imports and script/link references in shipped JS and HTML.
for (const file of files.filter((f) => /\.(m?js|html)$/.test(f))) {
  const text = readFileSync(file, "utf8");
  const refs = [
    ...text.matchAll(/\bimport\s[^'"]*?from\s*["'](\.{1,2}\/[^"']+)["']/g),
    ...text.matchAll(/\bimport\s*["'](\.{1,2}\/[^"']+)["']/g),
    ...text.matchAll(/\bimport\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g),
    ...text.matchAll(/<(?:script|link)[^>]+(?:src|href)="(\.{0,2}\/?[^":#]+\.(?:js|mjs|css))"/g)
  ].map((m) => m[1]);
  for (const ref of refs) {
    const target = posix.normalize(posix.join(posix.dirname(file), ref));
    if (!shipped.has(target)) problems.push(`${file} refers to ${ref}, which isn't in the package`);
  }
  // Pages opened by their path in the package ("src/popup/popup.html").
  for (const [, path] of text.matchAll(/["'](src\/[^"'\s]+\.html)["']/g)) if (!shipped.has(path)) problems.push(`${file} opens ${path}, which isn't in the package`);
}
// Manifest V3 forbids remotely hosted code, and the Web Store's review flags
// any remote script address in shipped code, even one that's never used.
// Shipped scripts may contain no http(s) addresses at all (the SVG namespace
// is a name, not a download); pages may only link out with <a href>.
for (const file of files.filter((f) => /\.m?js$/.test(f))) {
  for (const [url] of readFileSync(file, "utf8").matchAll(/https?:\/\/[^\s"'`)]+/g)) {
    if (!url.startsWith("http://www.w3.org/")) problems.push(`${file} contains a remote address: ${url}`);
  }
}
for (const file of files.filter((f) => f.endsWith(".html"))) {
  const text = readFileSync(file, "utf8");
  for (const [, ref] of text.matchAll(/<(?:script|link|img|iframe)[^>]+(?:src|href)="(https?:[^"]+)"/g)) problems.push(`${file} loads from another site: ${ref}`);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

// ---------- zip ----------

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
};

const parts = [];
const central = [];
let offset = 0;
for (const path of files) {
  const data = readFileSync(path);
  const packed = deflateRawSync(data, { level: 9 });
  const useDeflate = packed.length < data.length;
  const body = useDeflate ? packed : data;
  const name = Buffer.from(path, "utf8");
  const crc = crc32(data);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4); // version needed
  header.writeUInt16LE(0x0800, 6); // UTF-8 names
  header.writeUInt16LE(useDeflate ? 8 : 0, 8);
  header.writeUInt32LE(0x00210000, 10); // fixed date (1980-01-01) for reproducible zips
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(body.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26);
  parts.push(header, name, body);

  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  entry.writeUInt16LE(0x0800, 8);
  entry.writeUInt16LE(useDeflate ? 8 : 0, 10);
  entry.writeUInt32LE(0x00210000, 12);
  entry.writeUInt32LE(crc, 16);
  entry.writeUInt32LE(body.length, 20);
  entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(name.length, 28);
  entry.writeUInt32LE(offset, 42);
  central.push(entry, name);
  offset += header.length + name.length + body.length;
}
const centralSize = central.reduce((s, b) => s + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

const out = `dist/better-words-${manifest.version}.zip`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([...parts, ...central, end]));
const unpacked = files.reduce((s, f) => s + statSync(f).size, 0);
console.log(`${out}: ${files.length} files, ${(unpacked / 1e6).toFixed(1)} MB unpacked, ${(statSync(out).size / 1e6).toFixed(1)} MB zipped`);
