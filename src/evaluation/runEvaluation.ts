import dotenv from 'dotenv';
import { loadLabeledPairs, loadSyntheticComplaints } from '../data/datasetLoader.js';
import { EmbeddingCache } from '../embeddings/embeddingCache.js';
import { Param2EmbeddingProvider } from '../embeddings/param2Provider.js';
import { buildFullComparisonReport } from './evaluator.js';

dotenv.config();

async function main(): Promise<void> {
  const provider = new Param2EmbeddingProvider({
    apiUrl: process.env.PARAM2_API_URL,
    apiKey: process.env.PARAM2_API_KEY,
    modelId: process.env.PARAM2_MODEL_ID,
    timeoutMs: process.env.PARAM2_TIMEOUT_MS
      ? Number(process.env.PARAM2_TIMEOUT_MS)
      : 15000,
    cache: new EmbeddingCache()
  });

  if (!provider.isConfigured()) {
    console.error(
      'Missing PARAM2_API_URL, PARAM2_API_KEY, or PARAM2_MODEL_ID in .env.'
    );
    process.exitCode = 1;
    return;
  }

  const dataset = loadSyntheticComplaints();
  const pairs = loadLabeledPairs();
  const report = await buildFullComparisonReport(
    dataset.complaints,
    pairs,
    provider
  );

  console.log(
    `Evaluated ${report.total_labeled_pairs} labeled pairs (synthetic=${report.dataset_is_synthetic})\n`
  );

  const summaryRows = report.tracks.map((t) => ({
    track: t.track,
    threshold: t.threshold,
    precision: t.metrics ? Number(t.metrics.precision.toFixed(4)) : null,
    recall: t.metrics ? Number(t.metrics.recall.toFixed(4)) : null,
    f1: t.metrics ? Number(t.metrics.f1_score.toFixed(4)) : null,
    accuracy: t.metrics ? Number(t.metrics.accuracy.toFixed(4)) : null,
    tp: t.metrics?.true_positives ?? null,
    fp: t.metrics?.false_positives ?? null,
    tn: t.metrics?.true_negatives ?? null,
    fn: t.metrics?.false_negatives ?? null
  }));

  console.table(summaryRows);

  if (report.threshold_sweeps) {
    console.log('\nThreshold sweep (Param 2 + Indic Normalization):');
    console.table(
      report.threshold_sweeps.param2_indic_normalized.map((entry) => ({
        threshold: entry.threshold,
        precision: Number(entry.metrics.precision.toFixed(4)),
        recall: Number(entry.metrics.recall.toFixed(4)),
        f1: Number(entry.metrics.f1_score.toFixed(4)),
        accuracy: Number(entry.metrics.accuracy.toFixed(4))
      }))
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
