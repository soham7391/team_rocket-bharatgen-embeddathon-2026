# SamvadSetu: Multilingual and Code-Mixed Grievance Deduplication

Submission for **BharatGen Embeddathon 2026** (Techfest IIT Bombay) by Team Rocket.

SamvadSetu groups duplicate citizen and consumer grievances written across English, Hindi (Devanagari), Marathi, Romanized Hindi/Marathi, and code-mixed text (Hinglish/Minglish) using **BharatGen Param 2 Embedding**. No ticket is deleted: each duplicate cluster keeps a centroid-based representative complaint, the total affected user count, and all linked ticket IDs with similarity scores.

## 1. Why This Matters in India

Citizen helplines and public grievance portals receive the same issue phrased across multiple scripts and code-mixed spellings. For example, *"My senior citizen pension has not been credited"* and *"Meri budhapa pension 2 mahine se bank account me credit nahi hui"* share almost no overlapping tokens, so keyword and string-matching rules miss them and fragment urgency signals across separate tickets.

## 2. How It Works

1. **Ingestion and Validation** (`src/ingestion/`): Validates JSON or CSV complaint batches with `zod` / `csv-parse`, preserves original `text`, and strips ground-truth metadata (`metadata.synthetic_issue_group`) via `toPipelineComplaints()` before any processing.
2. **Deterministic Preprocessing** (`src/preprocessing/`): Applies Unicode NFC normalization, whitespace/punctuation cleanup (preserving Devanagari danda `।`), Latin-only lowercasing, and an optional Romanized spelling-variant map (`INDIC_NORMALIZATION_ENABLED`) into a separate `normalized_text` field.
3. **Param 2 Embeddings and Disk Cache** (`src/embeddings/`): Calls BharatGen's `/v1/embeddings` endpoint exclusively through `Param2EmbeddingProvider`, caching returned vectors on disk under `.cache/embeddings/` by content hash so repeated runs do not re-call the API.
4. **Clustering and Grouping** (`src/clustering/`): Runs classical spherical K-means (`KMeansClusterer`, or `PassthroughSingleClusterer` when `CLUSTERING_ALGORITHM=single-cluster`), computes within-cluster cosine similarity, links pairs at or above `SIMILARITY_THRESHOLD` (`0.8`) via Union-Find connected components, and selects the cluster representative by highest mean pairwise cosine similarity.
5. **Group Output**: Returns every cluster with `representative_complaint_id`, `representative_centrality_score`, `affected_user_count`, `member_complaint_ids`, `member_similarities`, and `pairwise_similarities`, alongside ungrouped singletons.

## 3. Compliance and Param 2 API Calls

- **Single AI Model**: `Param2EmbeddingProvider` (`src/embeddings/param2Provider.ts`) is the only AI model client in the repository. No LLMs, secondary embedding models, rerankers, or neural transliteration models are used.
- **Deterministic Non-AI Logic**: Preprocessing, caching, spherical K-means, cosine similarity, Union-Find grouping, centroid selection, and evaluation metrics are strictly classical math and deterministic code.
- **Explicit List of Param 2 API Calls**:
  - `POST /v1/embeddings` (implemented once in `Param2EmbeddingProvider.requestEmbeddings()`), invoked via:
    1. `POST /api/deduplicate` (`src/api/routes.ts`) for clustering live complaint batches.
    2. `POST /api/evaluate/param2` (`src/api/routes.ts`) for API-driven evaluation.
    3. `npm run evaluate` (`src/evaluation/runEvaluation.ts`) for CLI evaluation and threshold sweeps.
  - All environment values (`PARAM2_API_URL`, `PARAM2_API_KEY`, `PARAM2_MODEL_ID`, `PARAM2_TIMEOUT_MS`) are loaded from `.env` and never hardcoded.

## 4. Evaluation Results

Evaluated on `data/labeled_pairs.csv` (38 labeled pairs across 36 complaints: 24 positive cross-lingual/code-mixed pairs and 14 negative pairs including hard same-department negatives) using `npm run evaluate`:

| Method | Threshold | Precision | Recall | F1 | Accuracy | TP / FP / TN / FN |
| --- | --- | --- | --- | --- | --- | --- |
| Exact String Baseline | 1.00 | 0.0000 | 0.0000 | 0.0000 | 0.3684 | 0 / 0 / 14 / 24 |
| Fuzzy Baseline (`token_jaccard`) | 0.40 | 0.0000 | 0.0000 | 0.0000 | 0.3684 | 0 / 0 / 14 / 24 |
| Param 2 (Original Text) | 0.80 | 1.0000 | 0.9583 | 0.9787 | 0.9737 | 23 / 0 / 14 / 1 |
| Param 2 (Indic-Normalized) | 0.80 | 1.0000 | 0.9583 | 0.9787 | 0.9737 | 23 / 0 / 14 / 1 |

Threshold sweep highlights for Param 2 (`0.50` to `0.95` in `0.05` steps):
- At `0.75`: Precision `0.8889`, Recall `1.0000`, F1 `0.9412` (captures all 24 positives with some false positives).
- At `0.80`: Precision `1.0000`, Recall `0.9583`, F1 `0.9787` (best overall F1, zero false positives).
- At `0.85`: Precision `1.0000`, Recall `0.8750`, F1 `0.9333`.

On this 38-pair dataset, Param 2 handles Romanized spelling variants well enough on its own that `param2_original_text` and `param2_indic_normalized` achieved identical scores; normalization remains toggleable via `INDIC_NORMALIZATION_ENABLED` for noisier real-world spelling drift.

## 5. Dataset Provenance

- `data/synthetic_complaints.json`: **Synthetic demonstration dataset** (36 complaints across 12 issue groups, 3 per group, in English, Hindi Devanagari, Romanized Hindi, Hindi-English code-mixed, and Marathi). Not real citizen data.
- `data/labeled_pairs.csv`: **Synthetic evaluation split** (38 labeled pairs: 24 cross-lingual/code-mixed duplicates, 10 hard same-department/similar-domain negatives, 4 unrelated negatives).

## 6. Setup and Usage

```bash
npm install
cp .env.example .env
# Fill in PARAM2_API_URL, PARAM2_API_KEY, and PARAM2_MODEL_ID in .env
```

Commands:

```bash
npm test            # Run Vitest unit and API integration tests
npm run typecheck   # Run TypeScript strict type checking
npm run build       # Compile TypeScript to dist/
npm run evaluate    # Run 4-track evaluation and threshold sweep against Param 2
npm run dev         # Start Express API server on port 4000
```

Web UI and REST API (`src/app.ts`, `src/api/routes.ts`):
- Open `http://localhost:4000` after starting the server to test batches and evaluation in the browser (`public/index.html`).
- `GET /api/health` and `GET /api/config`
- `GET /api/samples`
- `POST /api/complaints/validate`
- `POST /api/evaluate/baseline`
- `POST /api/evaluate/param2`
- `POST /api/deduplicate`

## 7. Known Limitations

- The evaluation dataset is small and synthetic (36 complaints, 38 labeled pairs); real portal traffic will have noisier typos, multi-issue tickets, and domain drift.
- Non-English synthetic examples have not been independently audited by professional linguists across all regional dialects.
- Threshold `0.80` was tuned on this 38-pair set and should be re-calibrated if applied to a different domain or Matryoshka dimension (`1024`, `512`, `256`).
- `KMeansClusterer` defaults to `k = round(sqrt(n))` unless `k` is passed explicitly; large production batches may require tuning `k` or switching to `single-cluster` for exact pairwise recall.

## 8. Open-Source Packages

- Runtime: `express`, `cors`, `dotenv`, `zod`, `csv-parse`
- Development and testing: `typescript`, `tsx`, `vitest`, `supertest`
