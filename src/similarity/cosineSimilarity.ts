export class SimilarityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimilarityError';
  }
}

/**
 * Computes cosine similarity between two numeric vectors.
 *
 * - Handles both normalized and unnormalized vectors.
 * - Validates matching non-zero dimensions and finite values.
 * - Returns 0 for zero-magnitude vectors without producing NaN.
 * - Clamps output to [-1, 1] for floating-point stability.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b)) {
    throw new SimilarityError('Both inputs must be numeric arrays.');
  }

  if (a.length === 0 || b.length === 0) {
    throw new SimilarityError('Vectors cannot be empty.');
  }

  if (a.length !== b.length) {
    throw new SimilarityError(
      `Vector dimension mismatch: ${a.length} vs ${b.length}.`
    );
  }

  let dot = 0;
  let normSqA = 0;
  let normSqB = 0;

  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) {
      throw new SimilarityError(`Non-finite vector component at index ${i}.`);
    }
    dot += va * vb;
    normSqA += va * va;
    normSqB += vb * vb;
  }

  if (normSqA === 0 || normSqB === 0) {
    return 0;
  }

  const denominator = Math.sqrt(normSqA) * Math.sqrt(normSqB);
  if (denominator === 0) {
    return 0;
  }

  const raw = dot / denominator;
  if (raw > 1) return 1;
  if (raw < -1) return -1;
  return raw;
}

/**
 * Returns an L2-normalized copy of a vector. Zero vectors remain zero vectors.
 */
export function l2Normalize(vec: readonly number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  if (normSq === 0) {
    return vec.map(() => 0);
  }
  const norm = Math.sqrt(normSq);
  return vec.map((v) => v / norm);
}
