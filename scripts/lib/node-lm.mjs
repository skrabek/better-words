// The sentence model for scripts: the same files the extension ships (lm/,
// from npm run fetch-lm), run with transformers.js in Node. Scores are
// cached in data-src/lm-cache-<dtype>.json, since tuning re-asks the same
// questions. LM_DTYPE=fp32 (etc.) tries another build of the model.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fitScores, MODEL_ID } from "../../src/lm/fit.js";
import { DTYPE } from "../../src/lm/engine.js";

const ROOT = new URL("../../", import.meta.url);
const dtype = process.env.LM_DTYPE || DTYPE;
const CACHE = fileURLToPath(new URL(`data-src/lm-cache-${dtype}.json`, ROOT));
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
let lm = null, dirty = false;

async function load() {
  if (!existsSync(fileURLToPath(new URL(`lm/${MODEL_ID}/config.json`, ROOT)))) throw new Error("The sentence model is missing: run npm run fetch-lm");
  const { AutoTokenizer, AutoModelForMaskedLM, env } = await import("@huggingface/transformers");
  env.allowRemoteModels = false;
  env.localModelPath = fileURLToPath(new URL("lm/", ROOT));
  const [tokenizer, model] = await Promise.all([AutoTokenizer.from_pretrained(MODEL_ID), AutoModelForMaskedLM.from_pretrained(MODEL_ID, { dtype })]);
  return { tokenizer, model };
}

/** lookup()'s scoreFit loader. Candidates already scored for this sentence come from the cache. */
export async function scoreFit(request) {
  const key = [request.before, request.word, request.after].join("\u0001");
  const known = (cache[key] ??= {});
  const missing = request.candidates.filter((c) => !(c in known));
  if (missing.length) {
    lm ??= await load();
    Object.assign(known, await fitScores(lm, { ...request, candidates: missing }));
    dirty = true;
  }
  return Object.fromEntries(request.candidates.map((c) => [c, known[c]]));
}

export function saveCache() {
  if (dirty) writeFileSync(CACHE, JSON.stringify(cache));
  dirty = false;
}
