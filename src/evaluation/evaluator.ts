import {
  BaselineMethod,
  computeBaselineSimilarity
} from '../baselines/stringBaselines.js';
import {
  EmbeddingProvider,
  EmbeddingProviderError
} from '../embeddings/types.js';
import { toPipelineComplaints } from '../ingestion/complaintValidator.js';
import { applyNormalizationToComplaints } from '../preprocessing/indicNormalizer.js';
import { cosineSimilarity } from '../similarity/cosineSimilarity.js';
import { ComplaintRecord, LabeledPair } from '../types/complaint.js';
import {
  BinaryPrediction,
  computeClassificationMetrics,
  EvaluationMetrics
} from './metrics.js';

export const DEFAULT_EVALUATION_THRESHOLDS = [
  0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95
];

export interface PairEvaluationResult {
  method: string;
  threshold: number;
  metrics: EvaluationMetrics;
  predictions: BinaryPrediction[];
}

export interface ThresholdSweepEntry {
  threshold: number;
  metrics: EvaluationMetrics;
}

export interface EmbeddingEvaluationResult {
  provider_id: string;
  normalization_enabled: boolean;
  best_threshold: number;
  best_metrics: EvaluationMetrics;
  sweep: ThresholdSweepEntry[];
  pair_scores: Array<{
    pair_id: string;
    actual_duplicate: boolean;
    score: number;
    pair_type?: string;
  }>;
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

export interface PairComparisonRecord {
  pair_id: string;
  complaint_id_a: string;
  complaint_id_b: string;
  pair_type: string;
  actual_duplicate: boolean;
  exact_string_baseline: {
    score: number;
    predicted_duplicate: boolean;
  };
  fuzzy_string_baseline: {
    method: string;
    score: number;
    predicted_duplicate: boolean;
  };
  param2_original_text: {
    cosine_similarity: number;
    predicted_duplicate: boolean;
  };
  param2_indic_normalized: {
    cosine_similarity: number;
    predicted_duplicate: boolean;
  };
}

export interface EvaluationComparisonReport {
  dataset_is_synthetic: boolean;
  total_labeled_pairs: number;
  tracks: ComparisonReportEntry[];
  threshold_sweeps?: {
    param2_original_text: ThresholdSweepEntry[];
    param2_indic_normalized: ThresholdSweepEntry[];
  };
  pair_predictions?: PairComparisonRecord[];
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
 * Evaluates an EmbeddingProvider across a list of similarity thresholds using
 * a single batched embedding call per normalization setting.
 */
export async function evaluateEmbeddingsOnPairs(
  complaints: ComplaintRecord[],
  pairs: LabeledPair[],
  embeddingProvider: EmbeddingProvider,
  options: {
    normalizationEnabled: boolean;
    thresholds?: number[];
    allowTestFixture?: boolean;
  }
): Promise<EmbeddingEvaluationResult> {
  if (embeddingProvider.isTestFixture && !options.allowTestFixture) {
    throw new EmbeddingProviderError(
      'PROVIDER_NOT_CONFIGURED',
      embeddingProvider.providerId,
      'Test fixture embedding provider cannot be used for model evaluation.'
    );
  }

  const thresholds = options.thresholds ?? DEFAULT_EVALUATION_THRESHOLDS;
  const sanitized = toPipelineComplaints(complaints);
  const processed = applyNormalizationToComplaints(sanitized, {
    enabled: options.normalizationEnabled
  });

  const embeddingInputs = processed.map((c) => ({
    complaint_id: c.complaint_id,
    text: options.normalizationEnabled ? (c.normalized_text ?? c.text) : c.text
  }));

  const batchResult = await embeddingProvider.embedBatch(embeddingInputs);
  const vectorById = new Map<string, number[]>();
  for (const emb of batchResult.embeddings) {
    vectorById.set(emb.complaint_id, emb.vector);
  }

  const pairScores = pairs.map((pair) => {
    const vecA = vectorById.get(pair.complaint_id_a);
    const vecB = vectorById.get(pair.complaint_id_b);
    if (!vecA || !vecB) {
      throw new Error(
        `Labeled pair ${pair.pair_id} references unknown complaint_id (${pair.complaint_id_a}, ${pair.complaint_id_b}).`
      );
    }
    return {
      pair_id: pair.pair_id,
      actual_duplicate: pair.is_duplicate,
      score: cosineSimilarity(vecA, vecB),
      pair_type: pair.pair_type
    };
  });

  const sweep: ThresholdSweepEntry[] = thresholds.map((threshold) => {
    const predictions: BinaryPrediction[] = pairScores.map((p) => ({
      pair_id: p.pair_id,
      actual_duplicate: p.actual_duplicate,
      predicted_duplicate: p.score >= threshold,
      score: p.score,
      pair_type: p.pair_type
    }));
    return {
      threshold,
      metrics: computeClassificationMetrics(predictions)
    };
  });

  let best = sweep[0];
  for (const entry of sweep) {
    if (
      entry.metrics.f1_score > best.metrics.f1_score + 1e-12 ||
      (Math.abs(entry.metrics.f1_score - best.metrics.f1_score) <= 1e-12 &&
        entry.metrics.accuracy > best.metrics.accuracy + 1e-12)
    ) {
      best = entry;
    }
  }

  return {
    provider_id: batchResult.provider_id,
    normalization_enabled: options.normalizationEnabled,
    best_threshold: best.threshold,
    best_metrics: best.metrics,
    sweep,
    pair_scores: pairScores
  };
}

/**
 * Builds the baseline-only report (used when Param 2 credentials are absent).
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
        notes: 'Param 2 Embedding API not configured.'
      },
      {
        track: 'param2_indic_normalized',
        status: 'pending_param2_api',
        threshold: null,
        metrics: null,
        notes: 'Param 2 Embedding API not configured.'
      }
    ]
  };
}

/**
 * Evaluates all four tracks (exact baseline, fuzzy baseline, raw Param 2, and
 * Indic-normalized Param 2) on labeled complaint pairs.
 */
export async function buildFullComparisonReport(
  complaints: ComplaintRecord[],
  pairs: LabeledPair[],
  embeddingProvider: EmbeddingProvider,
  options: {
    fuzzyMethod?: 'token_jaccard' | 'levenshtein_similarity';
    fuzzyThreshold?: number;
    thresholds?: number[];
    allowTestFixture?: boolean;
  } = {}
): Promise<EvaluationComparisonReport> {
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

  const rawParam2 = await evaluateEmbeddingsOnPairs(
    complaints,
    pairs,
    embeddingProvider,
    {
      normalizationEnabled: false,
      thresholds: options.thresholds,
      allowTestFixture: options.allowTestFixture
    }
  );

  const normalizedParam2 = await evaluateEmbeddingsOnPairs(
    complaints,
    pairs,
    embeddingProvider,
    {
      normalizationEnabled: true,
      thresholds: options.thresholds,
      allowTestFixture: options.allowTestFixture
    }
  );

  const pairPredictions: PairComparisonRecord[] = pairs.map((pair, idx) => {
    const exactPred = exactEval.predictions[idx];
    const fuzzyPred = fuzzyEval.predictions[idx];
    const rawScore = rawParam2.pair_scores[idx].score;
    const normScore = normalizedParam2.pair_scores[idx].score;

    return {
      pair_id: pair.pair_id,
      complaint_id_a: pair.complaint_id_a,
      complaint_id_b: pair.complaint_id_b,
      pair_type: pair.pair_type,
      actual_duplicate: pair.is_duplicate,
      exact_string_baseline: {
        score: exactPred.score,
        predicted_duplicate: exactPred.predicted_duplicate
      },
      fuzzy_string_baseline: {
        method: fuzzyMethod,
        score: fuzzyPred.score,
        predicted_duplicate: fuzzyPred.predicted_duplicate
      },
      param2_original_text: {
        cosine_similarity: rawScore,
        predicted_duplicate: rawScore >= rawParam2.best_threshold
      },
      param2_indic_normalized: {
        cosine_similarity: normScore,
        predicted_duplicate: normScore >= normalizedParam2.best_threshold
      }
    };
  });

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
        status: 'evaluated',
        threshold: rawParam2.best_threshold,
        metrics: rawParam2.best_metrics,
        notes: 'Param 2 Embedding on original text (best F1 threshold from sweep on synthetic set).'
      },
      {
        track: 'param2_indic_normalized',
        status: 'evaluated',
        threshold: normalizedParam2.best_threshold,
        metrics: normalizedParam2.best_metrics,
        notes: 'Param 2 Embedding on Indic-normalized text (best F1 threshold from sweep on synthetic set).'
      }
    ],
    threshold_sweeps: {
      param2_original_text: rawParam2.sweep,
      param2_indic_normalized: normalizedParam2.sweep
    },
    pair_predictions: pairPredictions
  };
}
