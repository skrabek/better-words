// Puts the sentence model and its runtime into lm/, for build-time scripts
// (evaluation and distillation); the extension doesn't ship them:
//   lm/albert-large-v2/   the ALBERT model (~68 MB) and its tokenizer
//   lm/runtime/           transformers.js and the ONNX Runtime WebAssembly build
// Both are generated (and ignored by git), like data/. The model is copied
// from data-src/models if an earlier run downloaded it, otherwise fetched
// from Hugging Face once. The runtime comes from node_modules (npm install).
//
// Usage: npm run fetch-lm
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MODEL_ID } from "./lib/fit.mjs";

const REPO = `Xenova/${MODEL_ID}`;
const MODEL_FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model.onnx"];
const CACHE = join("data-src", "models", REPO);
const OUT = join("lm", MODEL_ID);

for (const file of MODEL_FILES) {
  const cached = join(CACHE, file);
  if (!existsSync(cached)) {
    const url = `https://huggingface.co/${REPO}/resolve/main/${file}`;
    console.log(`Downloading ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    mkdirSync(dirname(cached), { recursive: true });
    writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
  }
  mkdirSync(dirname(join(OUT, file)), { recursive: true });
  copyFileSync(cached, join(OUT, file));
}

// transformers.min.js has ONNX Runtime's JavaScript built in and loads the
// WebAssembly half (with its small .mjs loader) from the folder we point it at.
const DIST = join("node_modules", "@huggingface", "transformers", "dist");
const RUNTIME = [
  [join(DIST, "transformers.min.js"), "transformers.min.js"],
  [join(DIST, "ort-wasm-simd-threaded.jsep.mjs"), "ort-wasm-simd-threaded.jsep.mjs"],
  [join(DIST, "ort-wasm-simd-threaded.jsep.wasm"), "ort-wasm-simd-threaded.jsep.wasm"],
  [join("node_modules", "@huggingface", "transformers", "LICENSE"), "LICENSE-transformers.txt"]
];
mkdirSync(join("lm", "runtime"), { recursive: true });
for (const [from, to] of RUNTIME) {
  if (!existsSync(from)) throw new Error(`${from} is missing; run npm install first`);
  copyFileSync(from, join("lm", "runtime", to));
}
// The onnxruntime-web package doesn't include its license file; it's MIT.
writeFileSync(join("lm", "runtime", "LICENSE-onnxruntime.txt"), `MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`);
console.log(`Sentence model ready in lm/ (${MODEL_ID}).`);
