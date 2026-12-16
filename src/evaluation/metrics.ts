export interface BinaryPrediction {
  pair_id: string;
  actual_duplicate: boolean;
  predicted_duplicate: boolean;
  score: number;
  pair_type?: string;
}

export interface EvaluationMetrics {
  total_pairs: number;
  true_positives: number;
  false_positives: number;
  true_negatives: number;
  false_negatives: number;
  precision: number;
  recall: number;
  f1_score: number;
  accuracy: number;
}

export function computeClassificationMetrics(
  predictions: BinaryPrediction[]
): EvaluationMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  for (const p of predictions) {
    if (p.actual_duplicate && p.predicted_duplicate) {
      tp++;
    } else if (!p.actual_duplicate && p.predicted_duplicate) {
      fp++;
    } else if (!p.actual_duplicate && !p.predicted_duplicate) {
      tn++;
    } else {
      fn++;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const total = predictions.length;
  const accuracy = total > 0 ? (tp + tn) / total : 0;

  return {
    total_pairs: total,
    true_positives: tp,
    false_positives: fp,
    true_negatives: tn,
    false_negatives: fn,
    precision,
    recall,
    f1_score: f1,
    accuracy
  };
}
