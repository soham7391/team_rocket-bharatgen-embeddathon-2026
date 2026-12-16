import { describe, expect, it } from 'vitest';
import {
  cosineSimilarity,
  l2Normalize,
  SimilarityError
} from '../src/similarity/cosineSimilarity.js';

describe('Cosine Similarity', () => {
  it('computes exact cosine similarity for normalized and unnormalized vectors', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 10);
    expect(cosineSimilarity([2, 0, 0], [5, 0, 0])).toBeCloseTo(1, 10);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 10);
    expect(cosineSimilarity([1, 2, 3], [-1, -2, -3])).toBeCloseTo(-1, 10);
    expect(cosineSimilarity([1, 1], [1, 0])).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it('handles zero vectors cleanly without NaN', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
    expect(l2Normalize([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('throws SimilarityError on dimension mismatch, empty vectors, or non-finite values', () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(SimilarityError);
    expect(() => cosineSimilarity([], [])).toThrow(SimilarityError);
    expect(() => cosineSimilarity([1, Number.NaN], [1, 2])).toThrow(SimilarityError);
  });
});
