// SemCor 3.0: about 37,000 sentences of the Brown Corpus with each word
// tagged by its WordNet sense (Princeton; WordNet 3.0 mapping by Rada
// Mihalcea, UNT). Used at build time to learn what the words around each
// meaning look like (scripts/lib/senses.mjs). Fetched once from the NLTK
// data repository into data-src/.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export const SEMCOR = {
  name: "SemCor 3.0",
  license: "WordNet License (Princeton University); WordNet 3.0 mapping by Rada Mihalcea, UNT",
  url: "https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/semcor.zip",
  file: "data-src/semcor.zip"
};

export async function ensureSemcor() {
  if (!existsSync(SEMCOR.file)) {
    console.log("downloading SemCor (4 MB, once)…");
    const res = await fetch(SEMCOR.url);
    if (!res.ok) throw new Error(`${SEMCOR.url}: HTTP ${res.status}`);
    writeFileSync(SEMCOR.file, Buffer.from(await res.arrayBuffer()));
  }
  return createHash("sha256").update(readFileSync(SEMCOR.file)).digest("hex");
}

/** Reads every entry of a local zip file. */
function* zipEntries(buffer) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buffer.readUInt32LE(eocd + 16);
  for (let i = buffer.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = buffer.readUInt16LE(p + 10), size = buffer.readUInt32LE(p + 20);
    const nameLength = buffer.readUInt16LE(p + 28), offset = buffer.readUInt32LE(p + 42);
    const name = buffer.toString("utf8", p + 46, p + 46 + nameLength);
    p += 46 + nameLength + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32);
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    const data = buffer.subarray(start, start + size);
    yield { name, data: method === 8 ? inflateRawSync(data) : data };
  }
}

/** WordNet 3.1 sense keys ("bank%1:14:00::") → synset keys ("n:08437235"). */
function senseKeyIndex() {
  const require = createRequire(import.meta.url);
  const file = join(dirname(require.resolve("wordnet-db/package.json")), "dict", "index.sense");
  const index = new Map();
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const [key, offset] = line.split(" ");
    if (key) index.set(key, `${{ 1: "n", 2: "v", 3: "a", 4: "r", 5: "a" }[key.split("%")[1][0]]}:${offset}`);
  }
  return index;
}

/**
 * Every sense-tagged sentence.
 * @returns {Array<{ words: string[], tags: Array<{ at: number, length: number, lemma: string, synset: string }> }>}
 */
export function readSemcor() {
  const keys = senseKeyIndex();
  const sentences = [];
  for (const { name, data } of zipEntries(readFileSync(SEMCOR.file))) {
    if (!/\/tagfiles\/br-/.test(name)) continue;
    for (const s of data.toString("utf8").split("</s>")) {
      const words = [], tags = [];
      for (const m of s.matchAll(/<(wf|punc)([^>]*)>([^<]*)</g)) {
        const attrs = Object.fromEntries([...m[2].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
        const lemma = attrs.lemma?.toLowerCase().replace(/_/g, " ");
        const synset = attrs.lexsn && keys.get(`${attrs.lemma.toLowerCase()}%${attrs.lexsn.split(";")[0]}`);
        const parts = m[3].split(/[_\s]+/).filter(Boolean); // "took_place" is one tagged unit
        if (lemma && synset) tags.push({ at: words.length, length: parts.length, lemma, synset });
        words.push(...parts);
      }
      if (tags.length) sentences.push({ words, tags });
    }
  }
  return sentences;
}
