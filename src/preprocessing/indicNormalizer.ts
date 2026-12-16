import { preprocessText, PreprocessingOptions } from './textPreprocessor.js';
import { PipelineComplaint } from '../types/complaint.js';

/**
 * Default conservative dictionary for common Romanized Hindi/Indic spelling
 * variants in grievance texts. Excludes ambiguous words whose meaning could
 * shift if replaced blindly.
 */
export const DEFAULT_ROMANIZED_VARIANT_DICTIONARY: Readonly<Record<string, string>> = {
  paise: 'paisa',
  pese: 'paisa',
  nahee: 'nahi',
  nhi: 'nahi',
  naheen: 'nahi',
  abhee: 'abhi',
  maheene: 'mahine',
  mahina: 'mahine',
  vaapas: 'wapas',
  waapas: 'wapas',
  bijali: 'bijli',
  pani: 'paani',
  kachara: 'kachra',
  khaata: 'khata',
  khaate: 'khate',
  jyada: 'zyada',
  jyaada: 'zyada',
  gehu: 'gehun',
  chaval: 'chawal',
  baad: 'baad',
  bhi: 'bhi'
};

export interface IndicNormalizationConfig {
  enabled: boolean;
  preprocessing?: PreprocessingOptions;
  variantDictionary?: Readonly<Record<string, string>>;
}

export interface NormalizationResult {
  original_text: string;
  normalized_text: string;
  applied_replacements: Array<{ from: string; to: string }>;
}

/**
 * Classical Levenshtein edit distance for optional fuzzy token matching.
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,      // deletion
        curr[j - 1] + 1,  // insertion
        prev[j - 1] + cost // substitution
      );
    }
    for (let j = 0; j <= n; j++) {
      prev[j] = curr[j];
    }
  }

  return prev[n];
}

/**
 * Optional classical fuzzy-matching utility for Romanized Latin tokens.
 * Returns the closest canonical token if edit distance is within maxDistance,
 * otherwise returns null. Never alters non-Latin scripts.
 */
export function findFuzzyRomanizedMatch(
  token: string,
  canonicalVocabulary: readonly string[],
  maxDistance = 1
): string | null {
  if (!/^[a-z]+$/.test(token) || token.length < 4) {
    return null;
  }

  let bestMatch: string | null = null;
  let bestDist = maxDistance + 1;

  for (const candidate of canonicalVocabulary) {
    if (Math.abs(candidate.length - token.length) > maxDistance) {
      continue;
    }
    const dist = levenshteinDistance(token, candidate);
    if (dist <= maxDistance && dist < bestDist) {
      bestDist = dist;
      bestMatch = candidate;
    }
  }

  return bestMatch;
}

/**
 * Normalizes a complaint text using classical Unicode/whitespace/casing cleanup
 * and, when enabled, conservative Romanized Indic spelling-variant mapping.
 * Preserves Devanagari and other Indic scripts untouched.
 */
export function normalizeIndicText(
  rawText: string,
  config: IndicNormalizationConfig = { enabled: true }
): NormalizationResult {
  const preprocessed = preprocessText(rawText, config.preprocessing);

  if (!config.enabled) {
    return {
      original_text: rawText,
      normalized_text: preprocessed,
      applied_replacements: []
    };
  }

  const dict = config.variantDictionary ?? DEFAULT_ROMANIZED_VARIANT_DICTIONARY;
  const applied: Array<{ from: string; to: string }> = [];

  // Replace only standalone Latin-script word tokens to avoid partial or Indic-script corruption.
  const normalized = preprocessed.replace(/\b([a-z]+)\b/g, (word) => {
    const replacement = dict[word];
    if (replacement && replacement !== word) {
      applied.push({ from: word, to: replacement });
      return replacement;
    }
    return word;
  });

  return {
    original_text: rawText,
    normalized_text: normalized,
    applied_replacements: applied
  };
}

/**
 * Populates `normalized_text` on complaints without mutating `text`.
 */
export function applyNormalizationToComplaints<T extends PipelineComplaint>(
  complaints: T[],
  config: IndicNormalizationConfig
): T[] {
  return complaints.map((c) => {
    const result = normalizeIndicText(c.text, config);
    return {
      ...c,
      normalized_text: result.normalized_text
    };
  });
}
