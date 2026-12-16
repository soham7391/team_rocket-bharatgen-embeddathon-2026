export const SUPPORTED_LANGUAGES = [
  'en',
  'hi',
  'hi-Deva',
  'hi-Latn',
  'hi-en-mixed',
  'mr',
  'mr-Deva',
  'mr-Latn',
  'other'
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export interface ComplaintMetadata {
  department?: string;
  /**
   * Ground-truth label used ONLY for offline evaluation of synthetic datasets.
   * Must NEVER be passed into deduplication, embedding, or clustering logic.
   */
  synthetic_issue_group?: string;
  issue_label?: string;
  [key: string]: unknown;
}

export interface ComplaintRecord {
  complaint_id: string;
  /** Original raw complaint text. Must never be overwritten during preprocessing. */
  text: string;
  /** Optional preprocessed/normalized text stored separately from original text. */
  normalized_text?: string;
  language: SupportedLanguage;
  source: string;
  is_synthetic: boolean;
  metadata?: ComplaintMetadata;
}

/**
 * Sanitized complaint view passed to the deduplication pipeline.
 * Strips ground-truth evaluation fields so labels cannot leak into detection.
 */
export interface PipelineComplaint {
  complaint_id: string;
  text: string;
  normalized_text?: string;
  language: SupportedLanguage;
  source: string;
  is_synthetic: boolean;
}

export interface LabeledPair {
  pair_id: string;
  complaint_id_a: string;
  complaint_id_b: string;
  is_duplicate: boolean;
  pair_type: string;
  notes: string;
}
