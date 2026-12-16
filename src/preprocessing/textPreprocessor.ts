export interface PreprocessingOptions {
  lowercaseLatin?: boolean;
  normalizePunctuation?: boolean;
  unicodeForm?: 'NFC' | 'NFKC';
}

const DEFAULT_PREPROCESSING_OPTIONS: Required<PreprocessingOptions> = {
  lowercaseLatin: true,
  normalizePunctuation: true,
  unicodeForm: 'NFC'
};

/**
 * Performs safe, deterministic classical text preprocessing without altering
 * Indian-language script structure or overwriting the original complaint text.
 */
export function preprocessText(
  rawText: string,
  options: PreprocessingOptions = {}
): string {
  const opts = { ...DEFAULT_PREPROCESSING_OPTIONS, ...options };

  // 1. Unicode normalization (NFC preserves Indic combining characters safely)
  let text = rawText.normalize(opts.unicodeForm);

  // 2. Safe punctuation normalization (curly quotes, dashes, repeated punctuation)
  if (opts.normalizePunctuation) {
    text = text
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/([!?.,])\1+/g, '$1');
  }

  // 3. Whitespace cleanup (collapse tabs/newlines/multiple spaces)
  text = text.replace(/\s+/g, ' ').trim();

  // 4. Lowercase Latin-script characters only (Indic scripts have no case)
  if (opts.lowercaseLatin) {
    text = text.replace(/[A-Z]+/g, (match) => match.toLowerCase());
  }

  return text;
}
