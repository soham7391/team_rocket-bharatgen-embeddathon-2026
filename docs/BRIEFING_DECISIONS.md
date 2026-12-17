# Technical Decisions Log (BharatGen Embeddathon 2026)

This log records the final confirmed technical parameters and design choices for the submission.

## 1. Model & Algorithm Compliance

- **Single AI Model Rule**: `Param2EmbeddingProvider` (`src/embeddings/param2Provider.ts`) is the only AI model client in the codebase. No LLMs, secondary embedding models, neural rerankers, or neural transliteration libraries are used.
- **Classical Clustering**: Spherical K-means (`KMeansClusterer` in `src/clustering/kmeansClusterer.ts`) is used as an optional classical candidate-grouping step, with `PassthroughSingleClusterer` (`CLUSTERING_ALGORITHM=single-cluster`) retained as a deterministic single-cluster fallback.
- **Classical Text Normalization**: Deterministic Unicode NFC cleanup, Latin lowercasing, punctuation normalization, and a conservative Romanized spelling map (`INDIC_NORMALIZATION_ENABLED`) run before embedding without mutating original complaint text.

## 2. Confirmed Param 2 API Specification

- **Endpoint**: OpenAI-compatible vLLM `POST /v1/embeddings` (configured via `PARAM2_API_URL`, normalized by `resolveEmbeddingsUrl()`).
- **Authentication**: `Authorization: Bearer <PARAM2_API_KEY>`.
- **Model ID**: `param2-embedding` (configured via `PARAM2_MODEL_ID`).
- **Vector Output**: 2048-dimensional L2-normalized vectors by default (supports optional `dimensions` and `instruction` fields).
- **Quota Protection**: Local SHA-256 keyed JSON disk cache (`.cache/embeddings/`, git-ignored) prevents redundant API calls during threshold tuning and repeated runs.

## 3. Threshold Calibration & Evaluation

- Evaluated on `data/labeled_pairs.csv` (38 synthetic labeled pairs across English, Hindi Devanagari, Marathi, Romanized Hindi, and code-mixed complaints).
- Swept cosine similarity thresholds from `0.50` to `0.95` in `0.05` steps via `npm run evaluate`.
- Selected `SIMILARITY_THRESHOLD=0.8` (Precision `1.0000`, Recall `0.9583`, F1 `0.9787`, Accuracy `0.9737`).
