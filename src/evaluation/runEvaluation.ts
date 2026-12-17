import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { loadLabeledPairs, loadSyntheticComplaints } from '../data/datasetLoader.js';
import { EmbeddingCache } from '../embeddings/embeddingCache.js';
import { Param2EmbeddingProvider } from '../embeddings/param2Provider.js';
import { buildFullComparisonReport } from './evaluator.js';

dotenv.config();

const EXPLORATORY_EVALUATION_NOTE =
  'Exploratory synthetic-dataset evaluation: the similarity threshold was selected using this same 38-pair synthetic set, so these metrics do not represent independent real-world test performance.';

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

  const generatedAt = new Date().toISOString();
  const evalDir = path.resolve(process.cwd(), 'evaluation');
  fs.mkdirSync(evalDir, { recursive: true });

  const positivePairsCount = pairs.filter((p) => p.is_duplicate).length;
  const negativePairsCount = pairs.length - positivePairsCount;

  const selectedThresholds = Object.fromEntries(
    report.tracks.map((t) => [t.track, t.threshold])
  );

  // 1. evaluation/test_queries.json
  const testQueriesArtifact = {
    generated_at: generatedAt,
    dataset_is_synthetic: dataset.is_synthetic,
    dataset_notice: dataset.dataset_notice,
    dataset_source: 'data/synthetic_complaints.json',
    labeled_pairs_source: 'data/labeled_pairs.csv',
    total_complaints: dataset.complaints.length,
    total_labeled_pairs: pairs.length,
    complaints: dataset.complaints.map((c) => ({
      complaint_id: c.complaint_id,
      language: c.language,
      source: c.source,
      is_synthetic: c.is_synthetic
    })),
    labeled_pairs: pairs
  };
  fs.writeFileSync(
    path.join(evalDir, 'test_queries.json'),
    JSON.stringify(testQueriesArtifact, null, 2) + '\n',
    'utf8'
  );

  // 2. evaluation/predictions.json
  const predictionsArtifact = {
    generated_at: generatedAt,
    dataset_is_synthetic: report.dataset_is_synthetic,
    evaluation_note: EXPLORATORY_EVALUATION_NOTE,
    selected_thresholds: selectedThresholds,
    total_labeled_pairs: report.total_labeled_pairs,
    predictions: report.pair_predictions ?? []
  };
  fs.writeFileSync(
    path.join(evalDir, 'predictions.json'),
    JSON.stringify(predictionsArtifact, null, 2) + '\n',
    'utf8'
  );

  // 3. evaluation/metrics.json
  const metricsArtifact = {
    generated_at: generatedAt,
    dataset_is_synthetic: report.dataset_is_synthetic,
    dataset_provenance:
      'Synthetic demonstration dataset (data/synthetic_complaints.json and data/labeled_pairs.csv)',
    dataset_size: {
      complaints: dataset.complaints.length,
      labeled_pairs: pairs.length,
      positive_pairs: positivePairsCount,
      negative_pairs: negativePairsCount
    },
    evaluation_note: EXPLORATORY_EVALUATION_NOTE,
    tracks: report.tracks,
    threshold_sweeps: report.threshold_sweeps ?? null
  };
  fs.writeFileSync(
    path.join(evalDir, 'metrics.json'),
    JSON.stringify(metricsArtifact, null, 2) + '\n',
    'utf8'
  );

  // 4. evaluation/model_call_manifest.json
  const stats = provider.getCallStats();
  const manifestArtifact = {
    generated_at: generatedAt,
    only_ai_model: 'param2-embedding',
    configured_model_id: stats.model_id,
    central_client: 'src/embeddings/param2Provider.ts',
    api_operation: 'POST',
    endpoint_path: stats.endpoint_path,
    call_sites: [
      'POST /api/deduplicate (src/api/routes.ts)',
      'POST /api/evaluate/param2 (src/api/routes.ts)',
      'npm run evaluate (src/evaluation/runEvaluation.ts)'
    ],
    evaluation_run: {
      status: stats.last_status,
      api_requests_total: stats.api_requests_total,
      api_requests_succeeded: stats.api_requests_succeeded,
      api_requests_failed: stats.api_requests_failed,
      total_input_items: stats.total_input_items,
      unique_texts_requested: stats.unique_texts_requested,
      cache_enabled: stats.cache_enabled,
      cache_hits: stats.cache_hits,
      cache_misses: stats.cache_misses,
      returned_dimension: stats.returned_dimension,
      total_latency_ms: stats.total_latency_ms,
      last_error_code: stats.last_error_code
    },
    notes:
      'Zero LLMs, secondary embedding models, or neural rerankers are called. No API keys, authorization headers, or raw complaint contents are recorded.'
  };
  fs.writeFileSync(
    path.join(evalDir, 'model_call_manifest.json'),
    JSON.stringify(manifestArtifact, null, 2) + '\n',
    'utf8'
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

  console.log('\nSaved reproducible artifacts to evaluation/:');
  console.log(' - evaluation/test_queries.json');
  console.log(' - evaluation/predictions.json');
  console.log(' - evaluation/metrics.json');
  console.log(' - evaluation/model_call_manifest.json');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
