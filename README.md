# BharatGen Embeddathon 2026 — Multilingual & Code-Mixed Grievance Deduplication

> **Pre-Briefing Engineering Foundation** (16 December 2026). Param 2 Embedding API integration and live benchmark numbers are marked `TODO` until the 4 PM technical briefing and 6 PM API access window.

---

## 1. Product Name and Tagline

**SamvadSetu (Grievance Dedup Engine)** — *Semantic deduplication and clustering for multilingual and code-mixed citizen grievances using BharatGen Param 2 Embeddings.*

## 2. Problem Statement

Government grievance portals, consumer helplines, and support desks frequently receive duplicate reports of the same underlying issue phrased differently across English, Indian languages in native scripts (e.g., Devanagari), Romanized Indian text, and code-mixed phrasing. Exact string matching and keyword search fail to recognize these as the same grievance.

## 3. Why the Problem Matters in India

- Citizens file complaints in their preferred script or Romanized Hindi/Marathi/code-mixed phrasing.
- Duplicate tickets overload redressal officers and fragment urgency signals (e.g., 50 separate tickets for one neighborhood water outage).
- Grouping semantically identical complaints surfaces systemic issues faster while preserving each citizen's original submission.

## 4. What the Product Does

1. Ingests and validates complaint batches (JSON or CSV) while preserving original `text`.
2. Optionally applies classical Indic/Romanized spelling normalization into a separate `normalized_text` field.
3. Converts complaint texts into semantic vectors using **BharatGen Param 2 Embedding** (adapter pending 6 PM API access).
4. Groups candidate complaints and computes pairwise cosine similarity.
5. Forms duplicate groups and selects a mathematically central **representative complaint** per group.
6. Evaluates performance against conventional string-matching baselines on labeled pairs.

## 5. Why Semantic Embeddings Are Necessary

Conventional string-matching baselines (exact match, token Jaccard, Levenshtein similarity) rely on lexical or character overlap. When one citizen writes *"My senior citizen pension has not been credited"* and another writes *"Meri budhapa pension 2 mahine se bank account me credit nahi hui"*, lexical overlap is minimal or zero. Semantic embeddings map cross-lingual and paraphrased complaints into a shared vector space.

## 6. Why Param 2 Embedding Is Used

Under the competition rules, **BharatGen's Param 2 Embedding** is the sole AI model permitted inside the shipped product. It is purpose-built for Indian multilingual and code-mixed representations.

## 7. System Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full module diagram and data flow.

- **Ingestion & Validation**: `src/ingestion/` (`complaintValidator.ts`, `csvIngestor.ts`)
- **Preprocessing & Indic Normalization**: `src/preprocessing/` (`textPreprocessor.ts`, `indicNormalizer.ts`)
- **Embedding Abstraction**: `src/embeddings/` (`types.ts`, `param2Provider.ts`, `fixtureProvider.ts`)
- **Similarity & Clustering**: `src/similarity/cosineSimilarity.ts`, `src/clustering/`
- **Baselines & Evaluation**: `src/baselines/stringBaselines.ts`, `src/evaluation/`
- **REST API**: `src/api/routes.ts`, `src/app.ts`, `src/server.ts`

## 8. Technical Methodology

- **Strict Ground-Truth Isolation**: `toPipelineComplaints()` strips `metadata.synthetic_issue_group` before any embedding or clustering step.
- **Configurable Ablation**: Normalization can be toggled (`INDIC_NORMALIZATION_ENABLED`) to compare Param 2 on raw text (Experiment A) vs. normalized text (Experiment B).
- **Explicit Configuration Guardrails**: `Param2EmbeddingProvider` throws `PROVIDER_NOT_CONFIGURED` (`HTTP 503`) rather than silently falling back to test fixtures.

## 9. Indic / Code-Mixed Text Normalization

Classical deterministic pipeline:
1. Unicode NFC normalization.
2. Whitespace cleanup and safe punctuation normalization (preserving Devanagari danda `।`).
3. Latin-script lowercasing (leaving Indic scripts untouched).
4. Conservative, configurable Romanized variant dictionary (e.g., `paise`/`pese` -> `paisa`, `nahee`/`nhi` -> `nahi`).
5. Separate classical Levenshtein fuzzy-matching utility.

## 10. Clustering and Duplicate Detection

- Modular `ClusteringStrategy` interface (`KMeansClusterer` using spherical K-means, or `PassthroughSingleClusterer` fallback).
- **Pending Briefing Confirmation**: Whether classical K-means candidate clustering is permitted under the Param 2-only rule will be confirmed at 4 PM.
- Within-cluster pairwise cosine similarity above a configurable threshold forms edges; connected components form duplicate groups.
- Representative complaint selection uses maximum mean pairwise cosine similarity (centrality) within each group.

## 11. Evaluation Methodology

Computes `TP`, `FP`, `TN`, `FN`, `Precision`, `Recall`, `F1`, and `Accuracy` on `data/labeled_pairs.csv` across configurable similarity thresholds.

## 12. Baseline Comparison

`POST /api/evaluate/baseline` runs:
1. Exact normalized string matching.
2. Token-based Jaccard similarity / Levenshtein similarity.
3. `TODO`: Param 2 on original text (awaiting 6 PM API access).
4. `TODO`: Param 2 on Indic-normalized text (awaiting 6 PM API access).

## 13. Normalization Ablation

`TODO`: Run Experiment A (raw text) vs. Experiment B (Indic-normalized text) using the same Param 2 model once API credentials are active.

## 14. Dataset Provenance

- `data/synthetic_complaints.json`: **SYNTHETIC DEMONSTRATION DATASET** (36 complaints across 12 issue groups, 3 per group, in English, Hindi Devanagari, Romanized Hindi, Hindi-English code-mixed, and Marathi). Not real citizen data; non-English examples have not been independently linguistically validated.
- `data/labeled_pairs.csv`: 38 labeled pairs (24 positive cross-lingual/code-mixed pairs, 10 difficult negative pairs from same/adjacent departments, 4 unrelated negative pairs).
- Official competition dataset: `TODO` (confirm at 4 PM briefing).

## 15. Model Calls Disclosure

- **Current pre-briefing build**: **0 live AI model calls**. `Param2EmbeddingProvider` is an unconfigured placeholder.
- **Intended shipped product**: Only **BharatGen Param 2 Embedding** will be called. No LLMs, no Gemini/OpenAI/Claude APIs, no neural rerankers, and no other embedding models are used.

## 16. Installation and Setup

```bash
npm install
cp .env.example .env
```

## 17. How to Run

```bash
npm test          # Run Vitest unit & API integration tests
npm run typecheck # Run TypeScript strict type checking
npm run build     # Compile TypeScript to dist/
npm run dev       # Start Express API server (port 4000)
```

## 18. Limitations

- Param 2 API adapter is not yet implemented (awaiting official schema at 4 PM / 6 PM).
- Current dataset is synthetic and small (36 complaints, 38 pairs).
- Similarity threshold has not yet been calibrated on real Param 2 embeddings.

## 19. Future Improvements

- `TODO` after 6 PM: Integrate official Param 2 batch embedding endpoint, calibrate optimal threshold on labeled pairs, and connect Google AI Studio frontend to the REST API.

## 20. Open-Source Libraries and Attribution

- `express`, `cors`, `dotenv`, `zod`, `csv-parse`
- `typescript`, `tsx`, `vitest`, `supertest`
