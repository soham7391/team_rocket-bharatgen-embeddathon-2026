import {
  BaselineMethod,
  computeBaselineSimilarity
} from '../baselines/stringBaselines.js';
import { ComplaintRecord, LabeledPair } from '../types/complaint.js';
import {
  BinaryPrediction,
  computeClassificationMetrics,
  EvaluationMetrics
} from './metrics.js';

export interface PairEvaluationResult {
  method: string;
  threshold: number;
  metrics: EvaluationMetrics;
  predictions: BinaryPrediction[];
}

export interface ComparisonReportEntry {
  track:
    | 'exact_string_baseline'
    | 'fuzzy_string_baseline'
    | 'param2_original_text'
    | 'param2_indic_normalized';
  status: 'evaluated' | 'pending_param2_api';
  threshold: number | null;
  metrics: EvaluationMetrics | null;
  notes: string;
}

export interface EvaluationComparisonReport {
  dataset_is_synthetic: boolean;
  total_labeled_pairs: number;
  tracks: ComparisonReportEntry[];
}

export function evaluateBaselineOnPairs(
  complaints: ComplaintRecord[],
  pairs: LabeledPair[],
  method: BaselineMethod,
  threshold: number
): PairEvaluationResult {
  const byId = new Map<string, ComplaintRecord>();
  for (const c of complaints) {
    byId.set(c.complaint_id, c);
  }

  const predictions: BinaryPrediction[] = pairs.map((pair) => {
    const a = byId.get(pair.complaint_id_a);
    const b = byId.get(pair.complaint_id_b);
    if (!a || !b) {
      throw new Error(
        `Labeled pair ${pair.pair_id} references unknown complaint_id (${pair.complaint_id_a}, ${pair.complaint_id_b}).`
      );
    }

    const score = computeBaselineSimilarity(method, a.text, b.text);
    return {
      pair_id: pair.pair_id,
      actual_duplicate: pair.is_duplicate,
      predicted_duplicate: score >= threshold,
      score,
      pair_type: pair.pair_type
    };
  });

  return {
    method,
    threshold,
    metrics: computeClassificationMetrics(predictions),
    predictions
  };
}

/**
 * Builds the 4-track competition comparison report.
 * Param 2 tracks remain explicitly marked `pending_param2_api` until actual
 * Param 2 API outputs are evaluated. Test-only fixture vectors are never used.
 */
export function buildBaselineComparisonReport(
  complaints: ComplaintRecord[],
  pairs: LabeledPair[],
  options: {
    fuzzyMethod?: 'token_jaccard' | 'levenshtein_similarity';
    fuzzyThreshold?: number;
  } = {}
): EvaluationComparisonReport {
  const fuzzyMethod = options.fuzzyMethod ?? 'token_jaccard';
  const fuzzyThreshold = options.fuzzyThreshold ?? 0.4;

  const exactEval = evaluateBaselineOnPairs(
    complaints,
    pairs,
    'exact_normalized',
    1.0
  );
  const fuzzyEval = evaluateBaselineOnPairs(
    complaints,
    pairs,
    fuzzyMethod,
    fuzzyThreshold
  );

  return {
    dataset_is_synthetic: complaints.every((c) => c.is_synthetic),
    total_labeled_pairs: pairs.length,
    tracks: [
      {
        track: 'exact_string_baseline',
        status: 'evaluated',
        threshold: 1.0,
        metrics: exactEval.metrics,
        notes: 'Exact match after Unicode/whitespace/casing normalization.'
      },
      {
        track: 'fuzzy_string_baseline',
        status: 'evaluated',
        threshold: fuzzyThreshold,
        metrics: fuzzyEval.metrics,
        notes: `Conventional classical baseline (${fuzzyMethod}).`
      },
      {
        track: 'param2_original_text',
        status: 'pending_param2_api',
        threshold: null,
        metrics: null,
        notes: 'Awaiting Param 2 Embedding API access at 6 PM IST.'
      },
      {
        track: 'param2_indic_normalized',
        status: 'pending_param2_api',
        threshold: null,
        metrics: null,
        notes: 'Awaiting Param 2 Embedding API access at 6 PM IST for Experiment B.'
      }
    ]
  };
}
