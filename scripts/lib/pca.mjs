// Principal directions of the context-word vectors (data/context-*), used to
// compress the distilled fit fingerprints: a context vector is projected
// onto the top directions before it's compared with a fingerprint.
// Power iteration with deflation on the covariance matrix: no dependencies.

/**
 * @param {{ dims: number, index: Map<string, number>, data: Int8Array }} space
 * @param {number} k how many directions
 * @returns {Float32Array} k rows of space.dims, unit length, most variance first
 */
export function pcaBasis(space, k) {
  const D = space.dims, n = space.index.size;
  const mean = new Float64Array(D);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const v = Float64Array.from(space.data.subarray(i * D, (i + 1) * D));
    const len = Math.hypot(...v) || 1;
    for (let d = 0; d < D; d++) v[d] /= len;
    rows.push(v);
    for (let d = 0; d < D; d++) mean[d] += v[d] / n;
  }
  const cov = new Float64Array(D * D);
  for (const v of rows) {
    for (let a = 0; a < D; a++) {
      const x = v[a] - mean[a];
      for (let b = a; b < D; b++) cov[a * D + b] += x * (v[b] - mean[b]);
    }
  }
  for (let a = 0; a < D; a++) for (let b = 0; b < a; b++) cov[a * D + b] = cov[b * D + a];
  const basis = new Float32Array(k * D);
  let seed = 1;
  for (let c = 0; c < k; c++) {
    let v = Float64Array.from({ length: D }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5);
    for (let it = 0; it < 200; it++) {
      const w = new Float64Array(D);
      for (let a = 0; a < D; a++) { let s = 0; for (let b = 0; b < D; b++) s += cov[a * D + b] * v[b]; w[a] = s; }
      for (let p = 0; p < c; p++) { let dot = 0; for (let d = 0; d < D; d++) dot += w[d] * basis[p * D + d]; for (let d = 0; d < D; d++) w[d] -= dot * basis[p * D + d]; }
      const len = Math.hypot(...w) || 1;
      v = w.map((x) => x / len);
    }
    basis.set(Float32Array.from(v), c * D);
  }
  return basis;
}

/** Projects a vector onto the basis (k numbers). */
export function project(basis, vec) {
  const D = vec.length, k = basis.length / D, out = new Float32Array(k);
  for (let c = 0; c < k; c++) { let s = 0; for (let d = 0; d < D; d++) s += basis[c * D + d] * vec[d]; out[c] = s; }
  return out;
}
