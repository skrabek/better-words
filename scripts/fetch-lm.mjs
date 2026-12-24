// Puts the sentence model and its runtime into lm/, for build-time scripts
// (evaluation and distillation); the extension doesn't ship either:
//   lm/albert-large-v2/   the ALBERT model (~68 MB) and its tokenizer
//   lm/node_modules/      transformers.js and ONNX Runtime for Node (~350 MB)
// Both are generated (and ignored by git), like data/, and kept out of the
// project's own npm install, which stays small. The model is copied from
// data-src/models if an earlier run downloaded it, otherwise fetched from
// Hugging Face once.
//
// Usage: npm run fetch-lm
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MODEL_ID, RUNTIME } from "./lib/fit.mjs";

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

// The runtime, pinned, in its own little package under lm/.
if (!existsSync(join("lm", "node_modules", "@huggingface", "transformers", "package.json"))) {
  writeFileSync(join("lm", "package.json"), `${JSON.stringify({ private: true, description: "Better Words' build-time sentence model runtime (npm run fetch-lm)" }, null, 2)}\n`);
  console.log(`Installing ${RUNTIME} into lm/`);
  execSync(`npm install --prefix lm --no-audit --no-fund --save-exact ${RUNTIME}`, { stdio: "inherit" });
}
console.log(`Sentence model ready in lm/ (${MODEL_ID}).`);
