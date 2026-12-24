// GloVe word vectors (Stanford, public domain under the ODC PDDL), used at
// build time only: cosine similarity is independent evidence that two words
// are used the same way, which catches WordNet's sense mix-ups ("problem" →
// "job"). Nothing from here ships in the extension.
//
// The archive is 860 MB; we fetch just the 300-dimension member with HTTP
// range requests, stream-decompress it, and keep only the words WordNet
// knows, normalised and quantised to int8 (about 20 MB in data-src/).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";
const SRC = "data-src"; // (not imported from lexicon.mjs, which imports this module)

export const VECTORS = {
  name: "GloVe 6B 300d (Wikipedia 2014 + Gigaword 5)",
  license: "ODC PDDL (public domain), Stanford NLP",
  urls: ["https://nlp.stanford.edu/data/glove.6B.zip", "https://huggingface.co/stanfordnlp/glove/resolve/main/glove.6B.zip"],
  member: "glove.6B.300d.txt",
  dims: 300
};
const WORDS_FILE = `${SRC}/glove-300d.words.txt`;
const DATA_FILE = `${SRC}/glove-300d.i8`;

async function fetchRange(url, range) {
  const res = await fetch(url, { headers: { range } });
  if (res.status !== 206) throw new Error(`${url}: expected a partial response, got HTTP ${res.status}`);
  return res;
}

// Finds a member in a remote zip from its central directory.
async function locateMember(url, name) {
  const tail = await fetchRange(url, "bytes=-65536");
  const total = Number(tail.headers.get("content-range").split("/")[1]);
  const buf = Buffer.from(await tail.arrayBuffer());
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.length - (total - buf.readUInt32LE(eocd + 16));
  for (let i = 0; i < count; i++) {
    const nameLength = buf.readUInt16LE(p + 28);
    const entry = { method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), offset: buf.readUInt32LE(p + 42) };
    if (buf.toString("utf8", p + 46, p + 46 + nameLength) === name) {
      const local = Buffer.from(await (await fetchRange(url, `bytes=${entry.offset}-${entry.offset + 29}`)).arrayBuffer());
      entry.start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      return entry;
    }
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  throw new Error(`${name} not found in ${url}`);
}

/** Downloads and trims the vectors if needed. Returns the sha256 of the trimmed file. */
export async function ensureVectors(vocabulary) {
  if (!existsSync(DATA_FILE) || !existsSync(WORDS_FILE)) {
    let lastError;
    for (const url of VECTORS.urls) {
      try {
        await download(url, vocabulary);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        console.warn(`  ${error.message}; trying the next mirror`);
      }
    }
    if (lastError) throw lastError;
  }
  return createHash("sha256").update(readFileSync(DATA_FILE)).digest("hex");
}

async function download(url, vocabulary) {
  const member = await locateMember(url, VECTORS.member);
  console.log(`downloading ${VECTORS.member} (${(member.size / 1e6).toFixed(0)} MB, once)…`);
  const res = await fetchRange(url, `bytes=${member.start}-${member.start + member.size - 1}`);
  const words = [];
  const chunks = [];
  let received = 0, reported = 0, rest = "";
  const keep = (line) => {
    const space = line.indexOf(" ");
    const word = line.slice(0, space);
    if (!vocabulary.has(word)) return;
    const values = line.slice(space + 1).split(" ").map(Number);
    if (values.length !== VECTORS.dims) return;
    // Per-vector scaling: cosine ignores length, so only direction is kept.
    const scale = 127 / (Math.max(...values.map(Math.abs)) || 1);
    chunks.push(Int8Array.from(values, (v) => Math.round(v * scale)));
    words.push(word);
  };
  const inflate = Readable.fromWeb(res.body).on("data", (c) => {
    received += c.length;
    if (received - reported > 40e6) { reported = received; console.log(`  ${Math.round((100 * received) / member.size)}%`); }
  }).pipe(createInflateRaw());
  for await (const chunk of inflate) {
    const lines = (rest + chunk.toString("utf8")).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(keep);
  }
  if (rest) keep(rest);
  if (words.length < 1000) throw new Error(`only ${words.length} vectors read from ${url}`);
  const data = new Int8Array(words.length * VECTORS.dims);
  chunks.forEach((v, i) => data.set(v, i * VECTORS.dims));
  writeFileSync(DATA_FILE, data);
  writeFileSync(WORDS_FILE, words.join("\n"));
  console.log(`  kept ${words.length} vectors`);
}

/** @returns {(a: string, b: string) => number | null} cosine similarity, or null if either word has no vector */
export function loadVectors() {
  const words = readFileSync(WORDS_FILE, "utf8").split(/\r?\n/);
  const data = new Int8Array(readFileSync(DATA_FILE).buffer.slice(0));
  const index = new Map(words.map((w, i) => [w, i]));
  const { dims } = VECTORS;
  const norms = new Float32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    let s = 0;
    for (let d = i * dims; d < (i + 1) * dims; d++) s += data[d] * data[d];
    norms[i] = Math.sqrt(s) || 1;
  }
  const cache = new Map();
  return (a, b) => {
    const i = index.get(a), j = index.get(b);
    if (i === undefined || j === undefined) return null;
    const key = i < j ? i * 1e6 + j : j * 1e6 + i;
    let value = cache.get(key);
    if (value === undefined) {
      let s = 0;
      for (let d = 0; d < dims; d++) s += data[i * dims + d] * data[j * dims + d];
      value = s / (norms[i] * norms[j]);
      cache.set(key, value);
    }
    return value;
  };
}

/**
 * The trimmed vectors as a table, in GloVe's order (most frequent first).
 * @returns {{ words: string[], index: Map<string, number>, dims: number, get(word: string): Float32Array | null }}
 */
export function loadVectorTable() {
  const words = readFileSync(WORDS_FILE, "utf8").split(/\r?\n/);
  const data = new Int8Array(readFileSync(DATA_FILE).buffer.slice(0));
  const index = new Map(words.map((w, i) => [w, i]));
  const { dims } = VECTORS;
  return {
    words, index, dims,
    get(word) {
      const i = index.get(word);
      if (i === undefined) return null;
      const v = Float32Array.from(data.subarray(i * dims, (i + 1) * dims));
      const norm = Math.hypot(...v) || 1;
      for (let d = 0; d < dims; d++) v[d] /= norm;
      return v;
    }
  };
}
