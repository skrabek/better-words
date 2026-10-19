// Loads the sentence model in a page (the extension's offscreen document,
// or the demo) from the extension's own files: transformers.js and the
// ONNX Runtime WebAssembly build in lm/runtime/, the model in lm/<id>/.
// Nothing is fetched from the network.
import { fitScores, MODEL_ID } from "./fit.js";

// Full precision: the 8-bit build is the same size here and no faster, and
// the smaller int8/q4 builds pick the wrong meaning noticeably more often.
export const DTYPE = "fp32";

/**
 * @param {{ device?: string, dtype?: string, threads?: number, proxy?: boolean }} [options]
 *   proxy: run ONNX Runtime in a worker, so loading the model doesn't block the page
 * @returns {Promise<{ fit: (request: object) => Promise<Record<string, number>>, device: string, threads: number }>}
 */
export async function loadEngine({ device = "wasm", dtype = DTYPE, threads: maxThreads = 4, proxy = false } = {}) {
  const { env, AutoTokenizer, AutoModelForMaskedLM } = await import("../../lm/runtime/transformers.min.js");
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = new URL("../../lm/", import.meta.url).href;
  env.backends.onnx.wasm.wasmPaths = new URL("../../lm/runtime/", import.meta.url).href;
  // Threads need a cross-origin isolated page (see manifest.json).
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(maxThreads, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  env.backends.onnx.wasm.numThreads = threads;
  env.backends.onnx.wasm.proxy = proxy;
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(MODEL_ID),
    AutoModelForMaskedLM.from_pretrained(MODEL_ID, { dtype, device })
  ]);
  return { fit: (request) => fitScores({ tokenizer, model }, request), device, threads };
}
