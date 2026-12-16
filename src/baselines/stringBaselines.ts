import { preprocessText } from '../preprocessing/textPreprocessor.js';
import { levenshteinDistance } from '../preprocessing/indicNormalizer.js';

export type BaselineMethod =
  | 'exact_normalized'
  | 'token_jaccard'
  | 'levenshtein_similarity';

/**
 * 1. Exact normalized string matching baseline.
 * Returns 1 if preprocessed strings match identically, 0 otherwise.
 */
export function exactNormalizedMatchSimilarity(a: string, b: string): number {
  const normA = preprocessText(a);
  const normB = preprocessText(b);
  return normA === normB ? 1 : 0;
}

/**
 * Unicode-aware tokenization for Latin and Indic scripts.
 */
export function tokenizeText(text: string): string[] {
  const norm = preprocessText(text);
  // Split on whitespace and common ASCII/Devanagari punctuation
  return norm
    .split(/[\s.,!?;:'"()[\]{}\-/\u0964\u0965]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * 2. Token-based Jaccard similarity baseline.
 */
export function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(tokenizeText(a));
  const tokensB = new Set(tokenizeText(b));

  if (tokensA.size === 0 && tokensB.size === 0) {
    return 1;
  }
  if (tokensA.size === 0 || tokensB.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) {
      intersection++;
    }
  }

  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * 3. Levenshtein-based normalized string similarity baseline.
 */
export function levenshteinSimilarity(a: string, b: string): number {
  const normA = preprocessText(a);
  const normB = preprocessText(b);
  const maxLen = Math.max(normA.length, normB.length);
  if (maxLen === 0) {
    return 1;
  }
  const dist = levenshteinDistance(normA, normB);
  return Math.max(0, 1 - dist / maxLen);
}

export function computeBaselineSimilarity(
  method: BaselineMethod,
  a: string,
  b: string
): number {
  switch (method) {
    case 'exact_normalized':
      return exactNormalizedMatchSimilarity(a, b);
    case 'token_jaccard':
      return tokenJaccardSimilarity(a, b);
    case 'levenshtein_similarity':
      return levenshteinSimilarity(a, b);
  }
}
