// The sentence model for build-time scripts (lm/, from npm run fetch-lm),
// run with transformers.js in Node. The extension doesn't ship it. Scores are
// cached in data-src/lm-cache-<dtype>.json, since tuning re-asks the same
// questions. LM_DTYPE=fp32 (etc.) tries another build of the model.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fitScores, MODEL_ID } from "./fit.mjs";

// Full precision: the 8-bit build is no faster here, and the smaller int8/q4
// builds pick the wrong meaning noticeably more often.
const DTYPE = "fp32";

const ROOT = new URL("../../", import.meta.url);
const dtype = process.env.LM_DTYPE || DTYPE;
const CACHE = fileURLToPath(new URL(`data-src/lm-cache-${dtype}.json`, ROOT));
// LM_NO_CACHE=1 for one-off runs too big to cache (full-vocabulary distillation).
const useCache = !process.env.LM_NO_CACHE;
const cache = useCache && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
let lm = null, dirty = false;

async function load() {
  // Both the model and its runtime live in lm/ (npm run fetch-lm), outside the project's own dependencies.
  const runtime = new URL("lm/node_modules/@huggingface/transformers/dist/transformers.node.mjs", ROOT);
  if (!existsSync(fileURLToPath(new URL(`lm/${MODEL_ID}/config.json`, ROOT))) || !existsSync(fileURLToPath(runtime))) throw new Error("The sentence model is missing: run npm run fetch-lm");
  const { AutoTokenizer, AutoModelForMaskedLM, env } = await import(runtime.href);
  env.allowRemoteModels = false;
  env.localModelPath = fileURLToPath(new URL("lm/", ROOT));
  // LM_THREADS limits ONNX Runtime's threads, for running several at once.
  const threads = Number(process.env.LM_THREADS) || undefined;
  const session_options = threads ? { intraOpNumThreads: threads, interOpNumThreads: 1 } : undefined;
  const [tokenizer, model] = await Promise.all([AutoTokenizer.from_pretrained(MODEL_ID), AutoModelForMaskedLM.from_pretrained(MODEL_ID, { dtype, session_options })]);
  return { tokenizer, model };
}

/** lookup()'s scoreFit loader. Candidates already scored for this sentence come from the cache. */
export async function scoreFit(request) {
  if (!useCache) {
    lm ??= await load();
    return fitScores(lm, request);
  }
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
