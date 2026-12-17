# Evaluation Artifacts

This directory stores evaluation artifacts generated from `data/synthetic_complaints.json` and `data/labeled_pairs.csv`.

- `test_queries.json`: Placeholder manifest referencing the labeled pair evaluation set.
- `predictions.json`: Placeholder for pairwise similarity predictions exported from a Param 2 evaluation run.
- `metrics.json`: Summary metrics from running `npm run evaluate` (string baselines vs. raw Param 2 vs. Indic-normalized Param 2).
- `model_call_manifest.json`: Placeholder manifest documenting Param 2 `/v1/embeddings` call paths.

To regenerate live evaluation outputs against configured `.env` credentials:

```bash
npm run evaluate
```
