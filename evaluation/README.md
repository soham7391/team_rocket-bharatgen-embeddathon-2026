# Evaluation Artifacts

This directory stores reproducible evaluation outputs generated from `data/synthetic_complaints.json` (36 synthetic complaints) and `data/labeled_pairs.csv` (38 labeled pairs: 24 positive, 14 negative) via `npm run evaluate` (`src/evaluation/runEvaluation.ts`).

## Generated Files

- `test_queries.json`: Synthetic complaint IDs, language metadata, dataset provenance notice, and the 38 labeled pair references.
- `predictions.json`: Per-pair predictions and similarity scores across `exact_string_baseline`, `fuzzy_string_baseline` (`token_jaccard`), `param2_original_text`, and `param2_indic_normalized`, at the selected thresholds (`1.0`, `0.4`, `0.8`, `0.8`).
- `metrics.json`: Confusion-matrix counts (`TP`, `FP`, `TN`, `FN`), precision, recall, F1, accuracy, and threshold sweeps (`0.50`–`0.95`) for both raw and Indic-normalized Param 2.
- `model_call_manifest.json`: Sanitized telemetry from `Param2EmbeddingProvider` recording the configured model ID (`param2-embedding`), `/v1/embeddings` endpoint path, call sites, returned dimension (`2048`), request counts, and disk cache hits/misses (no secrets or raw complaint text).

## Reproducing

```bash
npm run evaluate
```

Note: Vectors are cached by content hash under `.cache/embeddings/`. When the cache is warm, `npm run evaluate` reuses cached Param 2 vectors and records `cache_hits: 72`, `api_requests_total: 0` in `model_call_manifest.json`.
