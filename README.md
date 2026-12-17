# SamvadSetu

Multilingual and code-mixed citizen grievance deduplication and clustering backend/UI built for **BharatGen Embeddathon 2026** (Techfest IIT Bombay) by Team Rocket.

SamvadSetu groups duplicate complaints across English (`en`), Hindi Devanagari (`hi-Deva`), Marathi Devanagari (`mr-Deva`), Romanized Hindi (`hi-Latn`), and Hindi-English code-mixed text (`hi-en-mixed`) using **BharatGen Param 2 Embedding** (`param2-embedding`, 2,048-dimensional vectors). No complaint is deleted: each duplicate group retains a centrality-selected representative complaint, `complaint_count`, and all linked member IDs with cosine similarity scores.

---

## 1. Problem Statement and Indian Multilingual Use Case

Public grievance portals and citizen helplines receive duplicate reports of the same underlying issue phrased across scripts and code-mixed spellings. For example:
- `"My senior citizen pension for October and November has not been credited to my bank account yet."` (`en`)
- `"Meri budhapa pension 2 mahine se bank account me credit nahi hui hai, bahut delay ho raha hai."` (`hi-en-mixed`)

Lexical overlap between these two strings is near zero (`token_jaccard = 0.10`), so keyword search and string-matching rules fail to connect them, fragmenting urgency signals across separate tickets. At the same time, related complaints from the same department (e.g., *pension payment delay* vs. *incorrect pension amount credited*) must remain separate.

## 2. Product Capabilities

- **Batch Ingestion & Validation**: Accepts manual line-by-line text, JSON arrays, and CSV uploads (`zod` + `csv-parse`), rejecting missing/empty text, duplicate IDs, oversized inputs, and invalid language tags while preserving original `text`.
- **Configurable Indic Normalization**: Separately populates `normalized_text` without mutating `text`, allowing side-by-side ablation.
- **Semantic Deduplication**: Computes 2,048-dimensional Param 2 embeddings, clusters or compares pairs, prevents transitive chaining via complete-linkage grouping, and selects a centroid-central representative complaint.
- **Baseline & Threshold Evaluation**: Compares exact normalized matching and token-Jaccard baselines against raw and Indic-normalized Param 2 across thresholds `0.50`–`0.95`.
- **Web Interface & REST API**: Express backend (`src/app.ts`) serving a lightweight browser UI (`public/index.html`) for interactive testing, validation, deduplication, and evaluation.

## 3. Architecture and Data Flow

```text
Raw JSON / CSV / Plain Lines
  └─> validateComplaints / ingestComplaintsFromCsv (src/ingestion/)
        └─> toPipelineComplaints (strips ground-truth metadata.synthetic_issue_group)
              └─> applyNormalizationToComplaints (preserves `text`, sets `normalized_text`)
                    └─> Param2EmbeddingProvider.embedBatch (src/embeddings/param2Provider.ts)
                          │   ├─ Disk cache lookup (.cache/embeddings/<sha256>.json)
                          │   └─ POST /v1/embeddings (only on cache miss)
                          └─> ClusteringStrategy (PassthroughSingleClusterer | KMeansClusterer)
                                └─> compareWithinClusters (cosineSimilarity >= threshold)
                                      └─> formDuplicateGroups (complete-linkage grouping)
                                            └─> attachRepresentatives (mean-similarity centrality)
```

## 4. Why Embeddings Are Necessary

On `data/labeled_pairs.csv` (38 pairs), exact normalized string matching and `token_jaccard` (threshold `0.40`) both achieve **0.0000 recall** (`0` of `24` positive cross-lingual/code-mixed pairs matched). Semantic embeddings project cross-lingual paraphrases into a shared 2,048-dimensional vector space where cosine similarity separates true duplicates from same-department non-duplicates.

## 5. Param 2 Integration and Complete Model-Call Disclosure

- **Sole AI Model**: **BharatGen `param2-embedding`** (`POST /v1/embeddings`, 2,048 dimensions).
- **Zero Other Models**: No LLMs (no Gemini, OpenAI, or Claude), no secondary embedding models, no neural rerankers, and no neural transliteration models are called anywhere in the codebase.
- **Centralized Client**: Every live model request passes exclusively through `Param2EmbeddingProvider` ([src/embeddings/param2Provider.ts](src/embeddings/param2Provider.ts)).
- **Explicit Call Sites**:
  1. `POST /api/deduplicate` ([src/api/routes.ts](src/api/routes.ts)) — embeds user-submitted complaint batches for clustering.
  2. `POST /api/evaluate/param2` ([src/api/routes.ts](src/api/routes.ts)) — embeds the 36-complaint synthetic set (raw and normalized) for API-triggered evaluation.
  3. `npm run evaluate` ([src/evaluation/runEvaluation.ts](src/evaluation/runEvaluation.ts)) — embeds the 36-complaint synthetic set to generate reproducible JSON artifacts under `evaluation/`.
- **Production Guardrail**: `FixtureEmbeddingProvider` (`isTestFixture = true`) is strictly for Vitest unit tests and is rejected in production/evaluation paths (`PROVIDER_NOT_CONFIGURED`).

## 6. Deduplication Methodology

- **Cosine Similarity** ([src/similarity/cosineSimilarity.ts](src/similarity/cosineSimilarity.ts)): Computes L2-normalized dot product with dimension validation, finite checks, zero-vector safety (`0`), and `[-1, 1]` clamping. **Scores represent cosine similarity, not calibrated duplicate probability.**
- **Exact All-Pairs vs. K-Means** ([src/clustering/kmeansClusterer.ts](src/clustering/kmeansClusterer.ts)): `PassthroughSingleClusterer` (`CLUSTERING_ALGORITHM=single-cluster`) performs exact all-pairs cosine comparison within a single candidate cluster and is the default for small/medium batches (such as the 36-complaint dataset) so candidate partitioning does not miss duplicate pairs. `KMeansClusterer` (spherical K-means) remains available via configuration for larger batches.
- **Complete-Linkage Grouping** ([src/clustering/duplicateGrouping.ts](src/clustering/duplicateGrouping.ts)): Sorts candidate pairs (`similarity >= threshold`) by descending similarity and merges two components only when **all** cross-pairs between their members meet `similarityThreshold`. This prevents transitive similarity chaining (where `A ~ B` and `B ~ C` would otherwise merge dissimilar `A` and `C`).
- **Representative Selection** ([src/clustering/representativeSelection.ts](src/clustering/representativeSelection.ts)): Selects the group's **representative complaint** as the member with the highest mean pairwise cosine similarity to all other group members (deterministic ID tie-breaking).

## 7. Indic Normalization Approach

Implemented in [src/preprocessing/textPreprocessor.ts](src/preprocessing/textPreprocessor.ts) and [src/preprocessing/indicNormalizer.ts](src/preprocessing/indicNormalizer.ts):
1. Unicode NFC normalization.
2. Whitespace collapsing and safe punctuation normalization (preserving Devanagari danda `।`).
3. Latin-only lowercasing (Indic scripts left untouched).
4. Configurable Romanized spelling-variant dictionary (e.g., `paise`/`pese` -> `paisa`, `nahee`/`nhi` -> `nahi`, `vaapas` -> `wapas`).
5. Separate classical Levenshtein utility for optional fuzzy token lookup.

## 8. Installation and Environment Configuration

```bash
npm install
cp .env.example .env
```

Configure `.env` (never committed):
- `PARAM2_API_URL` — BharatGen API base URL
- `PARAM2_API_KEY` — API bearer token
- `PARAM2_MODEL_ID` — `param2-embedding`
- `PARAM2_TIMEOUT_MS` — Request timeout in ms (default `15000`)
- `INDIC_NORMALIZATION_ENABLED` — `true` or `false`
- `CLUSTERING_ALGORITHM` — `single-cluster` (recommended for small/medium batches) or `kmeans`
- `SIMILARITY_THRESHOLD` — Default `0.8`

## 9. Commands

```bash
npm test            # Run Vitest unit and API integration tests (33 tests)
npm run typecheck   # Run TypeScript strict type checking
npm run build       # Compile TypeScript to dist/
npm run evaluate    # Run 4-track evaluation and write evaluation/*.json
npm run dev         # Start Express API & UI server (http://localhost:4000)
npm start           # Run compiled server (node dist/server.js)
```

### Quick Demo Walkthrough

1. Start the server with `npm run dev` (or `npm run build && npm start`) and open `http://localhost:4000`.
2. Verify the header badge shows **Param 2 Configured (`bharatgen-param2`)**.
3. Click **Load Sample Complaints** to fetch the 36 synthetic complaints from `GET /api/samples`.
4. Ensure **Clustering Mode** is set to `single-cluster` (exact all-pairs cosine comparison, default) and **Similarity Threshold** is `0.8`.
5. Click **Group Duplicate Complaints** (`POST /api/deduplicate`) and inspect the returned duplicate groups, centrality-selected representative complaint, `complaint_count`, and per-member cosine similarities.
6. In Section 3 of the UI, click **Run Param 2 Evaluation** (`POST /api/evaluate/param2`) to view the 4-track baseline vs. Param 2 comparison table and threshold sweep.

## 10. Dataset Provenance and Languages Tested

- `data/synthetic_complaints.json`: **Synthetic demonstration dataset** containing **36** complaints across **12** underlying issue groups (3 complaints per group). Not real citizen or portal records.
- `data/labeled_pairs.csv`: **38** labeled pairs (**24** positive cross-lingual/code-mixed duplicates; **14** negatives, including **10** hard same-department/adjacent-domain negatives and **4** unrelated negatives).
- **Languages actually represented and tested**: English (`en`), Hindi Devanagari (`hi-Deva`), Romanized Hindi (`hi-Latn`), Hindi-English code-mixed (`hi-en-mixed`), and Marathi Devanagari (`mr-Deva`). Other Indian languages are not tested in this dataset.

## 11. Evaluation Methodology and Baseline Comparison

Evaluation artifacts in `evaluation/` are generated from `npm run evaluate` ([evaluation/metrics.json](evaluation/metrics.json), [evaluation/predictions.json](evaluation/predictions.json), [evaluation/test_queries.json](evaluation/test_queries.json), [evaluation/model_call_manifest.json](evaluation/model_call_manifest.json)):

| Track | Threshold | Precision | Recall | F1 | Accuracy | TP / FP / TN / FN |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `exact_string_baseline` | 1.00 | 0.0000 | 0.0000 | 0.0000 | 0.3684 | 0 / 0 / 14 / 24 |
| `fuzzy_string_baseline` (`token_jaccard`) | 0.40 | 0.0000 | 0.0000 | 0.0000 | 0.3684 | 0 / 0 / 14 / 24 |
| `param2_original_text` | 0.80 | 1.0000 | 0.9583 | 0.9787 | 0.9737 | 23 / 0 / 14 / 1 |
| `param2_indic_normalized` | 0.80 | 1.0000 | 0.9583 | 0.9787 | 0.9737 | 23 / 0 / 14 / 1 |

Threshold sweep (`0.50`–`0.95` in `0.05` steps) from `evaluation/metrics.json`:
- At `0.75`: Raw Param 2 achieves Precision `0.9231`, Recall `1.0000`, F1 `0.9600` (`24/2/12/0`); Indic-normalized Param 2 achieves Precision `0.8889`, Recall `1.0000`, F1 `0.9412` (`24/3/11/0`).
- At `0.80`: Both raw and Indic-normalized Param 2 achieve Precision `1.0000`, Recall `0.9583`, F1 `0.9787` (`23/0/14/1`).
- At `0.85`: Raw Param 2 achieves F1 `0.9091` (`20/0/14/4`); Indic-normalized achieves F1 `0.9333` (`21/0/14/3`).

## 12. Results Interpretation and Synthetic-Dataset Limitation

- **Exploratory Synthetic Evaluation**: The `0.80` similarity threshold was selected by sweeping on this same 38-pair synthetic set. Metrics therefore reflect exploratory synthetic-dataset evaluation rather than independent real-world generalization.
- **Normalization Ablation**: No measurable improvement was observed on the current synthetic dataset (`F1 = 0.9787` for both raw and Indic-normalized Param 2 at threshold `0.80`); performance on noisier real-world Romanized text remains unverified. Normalization remains configurable (`INDIC_NORMALIZATION_ENABLED`) for ablation and future real-world testing.

## 13. Known Limitations and Failure Cases

- **Small Synthetic Benchmark**: 36 complaints and 38 pairs do not capture full production noise, multi-issue complaints, or regional dialectal variation.
- **Borderline False Negative**: At `0.80`, `1` of `24` positive pairs falls just below threshold (`FN = 1`).
- **Count Semantics**: `complaint_count` (and legacy `affected_user_count` field) counts grouped complaint records, not verified distinct affected citizens.
- **K-Means Recall Tradeoff**: When `CLUSTERING_ALGORITHM=kmeans` is enabled for large batches, candidate partitioning can separate true duplicates across clusters; `single-cluster` avoids this for small/medium batches.

## 14. Credits and Open-Source Libraries

- **Model**: BharatGen Param 2 Embedding (`param2-embedding`)
- **Runtime**: `express`, `cors`, `dotenv`, `zod`, `csv-parse`
- **Development & Testing**: `typescript`, `tsx`, `vitest`, `supertest`
