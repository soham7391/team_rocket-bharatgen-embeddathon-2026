import { describe, expect, it } from 'vitest';
import {
  applyNormalizationToComplaints,
  findFuzzyRomanizedMatch,
  levenshteinDistance,
  normalizeIndicText
} from '../src/preprocessing/indicNormalizer.js';
import { preprocessText } from '../src/preprocessing/textPreprocessor.js';
import { PipelineComplaint } from '../src/types/complaint.js';

describe('Classical Indic Text Preprocessing & Normalization', () => {
  it('cleans whitespace, normalizes Unicode/punctuation, and lowercases Latin only', () => {
    const raw = '  “Pension”   PAISA   nahi   aaya!!!   अक्टूबर  की  पेंशन  ';
    const cleaned = preprocessText(raw);
    expect(cleaned).toBe('"pension" paisa nahi aaya! अक्टूबर की पेंशन');
  });

  it('normalizes Romanized spelling variants when enabled without altering Devanagari', () => {
    const raw = 'Mera 2500 pese kat gaya, abhee tak vaapas nahee aaya।';
    const res = normalizeIndicText(raw, { enabled: true });

    expect(res.original_text).toBe(raw);
    expect(res.normalized_text).toBe(
      'mera 2500 paisa kat gaya, abhi tak wapas nahi aaya।'
    );
    expect(res.applied_replacements).toEqual([
      { from: 'pese', to: 'paisa' },
      { from: 'abhee', to: 'abhi' },
      { from: 'vaapas', to: 'wapas' },
      { from: 'nahee', to: 'nahi' }
    ]);
  });

  it('supports Experiment A (disabled) vs Experiment B (enabled) while preserving original text', () => {
    const complaints: PipelineComplaint[] = [
      {
        complaint_id: 'C-1',
        text: 'Paise nahee aaye!',
        language: 'hi-Latn',
        source: 'test',
        is_synthetic: true
      }
    ];

    const expA = applyNormalizationToComplaints(complaints, { enabled: false });
    const expB = applyNormalizationToComplaints(complaints, { enabled: true });

    expect(expA[0].text).toBe('Paise nahee aaye!');
    expect(expA[0].normalized_text).toBe('paise nahee aaye!');

    expect(expB[0].text).toBe('Paise nahee aaye!');
    expect(expB[0].normalized_text).toBe('paisa nahi aaye!');
  });

  it('computes Levenshtein distance and conservative fuzzy Romanized matches', () => {
    expect(levenshteinDistance('paisa', 'paise')).toBe(1);
    expect(levenshteinDistance('pese', 'paisa')).toBe(3);

    const vocab = ['paisa', 'bijli', 'paani', 'kachra'];
    expect(findFuzzyRomanizedMatch('paise', vocab, 1)).toBe('paisa');
    expect(findFuzzyRomanizedMatch('bijli', vocab, 1)).toBe('bijli');
    // Should not alter Devanagari tokens
    expect(findFuzzyRomanizedMatch('बिजली', vocab, 1)).toBeNull();
  });
});
