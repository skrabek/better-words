// Loads every build-time source into one Lexicon: WordNet, Moby, the two
// frequency lists, VADER, GloVe vectors, and the curated intensity scales — plus the
// per-word features ranking uses. Shared by build-data.mjs, evaluate.mjs,
// and the ranking tests.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadWordNet } from "./wordnet.mjs";
import { loadVectors } from "./vectors.mjs";
import { allForms, countSyllables, lemmaCandidates } from "../../src/morph.js";

export const SRC = "data-src";
export const SOURCES = [
  { file: "mthesaur.txt", url: "https://www.gutenberg.org/files/3202/files/mthesaur.txt", name: "Moby Thesaurus II", license: "public domain (Grady Ward)" },
  { file: "subtitles_en_50k.txt", url: "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt", name: "OpenSubtitles 2018 word frequency", license: "CC BY-SA 4.0 (hermitdave/FrequencyWords)" },
  { file: "enwiki-2023-04-13.txt", url: "https://raw.githubusercontent.com/IlyaSemenov/wikipedia-word-frequency/master/results/enwiki-2023-04-13.txt", name: "English Wikipedia word frequency (2023-04-13)", license: "CC BY-SA, derived from Wikipedia text (IlyaSemenov/wikipedia-word-frequency)" },
  { file: "vader_lexicon.txt", url: "https://raw.githubusercontent.com/cjhutto/vaderSentiment/master/vaderSentiment/vader_lexicon.txt", name: "VADER sentiment lexicon", license: "MIT (cjhutto/vaderSentiment)" }
];

export async function ensureSources(sources = SOURCES) {
  mkdirSync(SRC, { recursive: true });
  for (const { file, url } of sources) {
    if (existsSync(`${SRC}/${file}`)) continue;
    console.log(`downloading ${file}…`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(`${SRC}/${file}`, Buffer.from(await res.arrayBuffer()));
  }
  return Object.fromEntries(sources.map(({ file }) => [file, createHash("sha256").update(readFileSync(`${SRC}/${file}`)).digest("hex")]));
}

function loadCounts(file) {
  const counts = new Map();
  let total = 0;
  for (const line of readFileSync(`${SRC}/${file}`, "utf8").split("\n")) {
    const [word, count] = line.trim().split(" ");
    if (!word || !count) continue;
    const key = word.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + Number(count));
    total += Number(count);
  }
  return { counts, total };
}

/** Single-word WordNet lemmas: the vocabulary we keep vectors for. */
export function vectorVocabulary(wn) {
  return new Set([...wn.index.keys()].map((k) => k.split("|")[0]).filter((w) => /^[a-z][a-z'-]*$/.test(w)));
}

export function loadLexicon() {
  const wn = loadWordNet();
  const spoken = loadCounts("subtitles_en_50k.txt");
  const written = loadCounts("enwiki-2023-04-13.txt");
  // The subtitle list stops at its 50,000th word; anything missing is rarer.
  const spokenFloor = Math.min(...spoken.counts.values()) / 2;

  const moby = new Map();
  const mobyDegree = new Map();
  for (const line of readFileSync(`${SRC}/mthesaur.txt`, "latin1").split(/\r?\n/)) {
    if (!line) continue;
    const [root, ...terms] = line.toLowerCase().split(",");
    moby.set(root, new Set(terms));
    for (const t of terms) mobyDegree.set(t, (mobyDegree.get(t) || 0) + 1);
  }

  const valence = new Map();
  for (const line of readFileSync(`${SRC}/vader_lexicon.txt`, "utf8").split("\n")) {
    const [token, mean] = line.split("\t");
    if (/^[a-z][a-z'-]*$/.test(token)) valence.set(token, Number(mean));
  }

  const scales = []; // { pos, levels: string[][] }, softest level first
  for (const line of readFileSync("scripts/data/intensity-scales.txt", "utf8").split("\n")) {
    const m = line.match(/^\s*([nvar])\s*:\s*(.+)$/);
    if (m) scales.push({ pos: m[1], levels: m[2].split(",").map((l) => l.split("|").map((w) => w.trim()).filter(Boolean)).filter((l) => l.length) });
  }
  const scaleIndex = new Map();
  for (const s of scales) {
    s.levels.forEach((level, at) => {
      for (const w of level) {
        const k = `${w}|${s.pos}`;
        if (!scaleIndex.has(k)) scaleIndex.set(k, []);
        scaleIndex.get(k).push({ levels: s.levels, at });
      }
    });
  }

  // WordNet usage labels, per word within a synset (or for the whole synset).
  const DOMAIN = new Map();
  for (const [key, s] of wn.synsets) {
    const names = s.words.map((w) => w.toLowerCase());
    if (names.includes("colloquialism") || names.includes("slang")) DOMAIN.set(key, "casual");
    else if (names.includes("archaism")) DOMAIN.set(key, "archaic");
    else if (names.includes("disparagement") || names.includes("obscenity") || names.includes("ethnic slur")) DOMAIN.set(key, "offensive");
    else if (names.includes("trade name") || names.includes("trademark")) DOMAIN.set(key, "brand");
  }
  const labels = new Map();
  for (const [key, s] of wn.synsets) {
    for (const p of s.ptrs) {
      const label = p.sym === ";u" && DOMAIN.get(p.target);
      if (!label) continue;
      labels.set(p.source === 0 ? `*|${key}` : `${s.words[p.source - 1].toLowerCase()}|${key}`, label);
    }
  }
  const labelOf = (word, key) => labels.get(`${word}|${key}`) || labels.get(`*|${key}`);

  const infoCache = new Map();
  function info(word) {
    if (infoCache.has(word)) return infoCache.get(word);
    let senses = 0, casual = 0, archaic = 0, offensive = false;
    for (const pos of ["n", "v", "a", "r"]) {
      for (const key of wn.index.get(`${word}|${pos}`) || []) {
        senses++;
        const label = labelOf(word, key);
        if (label === "casual") casual++;
        if (label === "archaic") archaic++;
        if (label === "offensive") offensive = true;
      }
    }
    const result = { offensive, archaicOnly: senses > 0 && archaic === senses, casualShare: senses ? casual / senses : 0 };
    infoCache.set(word, result);
    return result;
  }

  const rateOf = (corpus, forms) => forms.reduce((sum, f) => sum + (corpus.counts.get(f) || 0), 0) / corpus.total;
  const featureCache = new Map();
  function features(word, pos) {
    const key = `${word}|${pos}`;
    if (featureCache.has(key)) return featureCache.get(key);
    const parts = word.split(" ");
    let zipf, formality;
    if (parts.length === 1) {
      const forms = allForms(word, pos);
      const w = rateOf(written, forms);
      const s = rateOf(spoken, forms);
      zipf = Math.log10(((w + s) / 2) * 1e9);
      formality = Math.log2((w + 1e-9) / (s || spokenFloor / spoken.total));
    } else {
      // Phrases aren't in unigram lists: estimate from their parts, with a
      // penalty; phrasal verbs ("look into") read as casual.
      const partFeatures = parts.map((p, i) => features(p, i === 0 ? pos : "r"));
      zipf = Math.min(...partFeatures.map((f) => f.zipf)) - 1.2;
      formality = pos === "v" ? -2.5 : Math.min(...partFeatures.map((f) => f.formality));
    }
    if (!Number.isFinite(zipf)) zipf = 0;
    if (!Number.isFinite(formality)) formality = 0;
    formality -= info(word).casualShare * 4;
    if (parts.length === 1 && /(tion|sion|ment|ity|ance|ence|ize|ise|ate|ous|ive|ial|ible|able)$/.test(word)) formality += 0.4;
    const f = { zipf, formality, syllables: countSyllables(word), generality: Math.log2((mobyDegree.get(word) || 0) + 1), valence: valence.get(word) };
    featureCache.set(key, f);
    return f;
  }

  // Cosine overlap of two words' Moby neighbour lists.
  const overlapCache = new Map();
  function overlap(a, b) {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (overlapCache.has(key)) return overlapCache.get(key);
    const A = moby.get(a), B = moby.get(b);
    let value = 0;
    if (A && B) {
      const [small, large] = A.size < B.size ? [A, B] : [B, A];
      let shared = 0;
      for (const t of small) if (large.has(t)) shared++;
      value = shared / Math.sqrt(A.size * B.size);
    }
    overlapCache.set(key, value);
    return value;
  }

  const isInflectedForm = (word, pos) =>
    lemmaCandidates(word).some((c) => c.form !== "base" && c.pos === pos && c.lemma !== word && wn.index.has(`${c.lemma}|${pos}`));

  return {
    wn, moby, scaleIndex, labelOf, info, features, overlap, isInflectedForm,
    vec: loadVectors(),
    mobyMutual: (a, b) => moby.get(a)?.has(b) && moby.get(b)?.has(a)
  };
}
