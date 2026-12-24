// "Fill in the blank": how well each suggestion fits the selected word's
// place in its sentence, judged by a small masked language model (ALBERT,
// run locally). The selected word stays in the sentence as a hint, so the
// model knows which meaning is meant: "a nice (or ___) distinction".
// Used at build time only (scripts/lib/node-lm.mjs, for evaluation and for
// distilling what the model knows into the index); the extension doesn't
// ship a model. Takes a transformers.js tokenizer and model.

export const MODEL_ID = "albert-large-v2";
// The runtime that runs it, installed into lm/ by npm run fetch-lm.
export const RUNTIME = "@huggingface/transformers@3.8.1";
// Words split into more pieces than this aren't judged (they get UNFIT).
const MAX_PIECES = 3;
// Words of context kept on each side; the model reads up to 512 pieces.
const CONTEXT_WORDS = 48;
export const UNFIT = -20;

/** log-softmax of one row of logits, as a lookup by vocabulary id. */
function logSoftmaxRow(data, offset, size) {
  let max = -Infinity;
  for (let i = 0; i < size; i++) if (data[offset + i] > max) max = data[offset + i];
  let sum = 0;
  for (let i = 0; i < size; i++) sum += Math.exp(data[offset + i] - max);
  const lse = max + Math.log(sum);
  return (id) => data[offset + id] - lse;
}

/**
 * Average log-probability per piece of each candidate filling the blank
 * (higher fits better; typically between -15 and 0).
 * @param {{ tokenizer: Function, model: Function }} lm transformers.js objects
 * @param {{ before: string, word: string, after: string, candidates: string[] }} request
 * @returns {Promise<Record<string, number>>}
 */
export async function fitScores({ tokenizer, model }, { before = "", word, after = "", candidates }) {
  const pieces = (text) => Array.from(tokenizer(text, { add_special_tokens: false }).input_ids.data, Number);
  const out = {};
  const byLength = new Map();
  for (const c of new Set(candidates)) {
    const p = pieces(c);
    if (!p.length || p.length > MAX_PIECES) out[c] = UNFIT;
    else byLength.set(p.length, [...(byLength.get(p.length) || []), [c, p]]);
  }
  if (!byLength.size) return out;

  const left = before.split(/\s+/).filter(Boolean).slice(-CONTEXT_WORDS).join(" ");
  const right = after.split(/\s+/).filter(Boolean).slice(0, CONTEXT_WORDS).join(" ");
  const lengths = [...byLength.keys()];
  const texts = lengths.map((n) => `${left} ${word} (or ${Array(n).fill(tokenizer.mask_token).join(" ")}) ${right}`.trim());
  const inputs = tokenizer(texts, { padding: true, truncation: true });
  const { logits } = await model(inputs);
  const [, seq, vocab] = logits.dims;
  const ids = inputs.input_ids.data;
  lengths.forEach((n, b) => {
    const rows = [];
    for (let i = 0; i < seq; i++) if (Number(ids[b * seq + i]) === tokenizer.mask_token_id) rows.push(logSoftmaxRow(logits.data, (b * seq + i) * vocab, vocab));
    for (const [c, p] of byLength.get(n)) out[c] = rows.length === n ? p.reduce((s, id, k) => s + rows[k](id), 0) / n : UNFIT;
  });
  return out;
}
