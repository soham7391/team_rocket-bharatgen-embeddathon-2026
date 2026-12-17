# System Architecture

## Design Principles

1. **Strict Model Isolation**: Param 2 is the only AI model permitted. All other operations (preprocessing, Indic normalization, cosine similarity, classical clustering, Union-Find grouping, centroid representative selection, and evaluation) are deterministic classical algorithms.
2. **Backend-First Independence**: The Express REST API (`src/api/routes.ts`) exposes typed JSON endpoints so a frontend (e.g., built later in Google AI Studio) can connect without modifying core logic.
3. **No Silent Fallbacks**: `Param2EmbeddingProvider` throws `PROVIDER_NOT_CONFIGURED` (`HTTP 503`) when unconfigured. `FixtureEmbeddingProvider` is strictly gated behind `allowTestFixture: true` for unit tests only.
4. **No Ground-Truth Leakage**: `toPipelineComplaints()` strips `metadata` (including `synthetic_issue_group`) before complaints enter normalization, embedding, or clustering.

## Module Map

```text
src/
├── types/complaint.ts                 # Canonical schemas (ComplaintRecord, PipelineComplaint, LabeledPair)
├── ingestion/
│   ├── complaintValidator.ts          # Schema & type validation + ground-truth stripping
│   └── csvIngestor.ts                 # CSV parsing & row validation
├── preprocessing/
│   ├── textPreprocessor.ts            # Unicode NFC, whitespace, punctuation, Latin casing
│   └── indicNormalizer.ts             # Romanized variant dictionary + Levenshtein fuzzy utility
├── embeddings/
│   ├── types.ts                       # EmbeddingProvider interface, batch validation, typed errors
│   ├── param2Provider.ts              # Param 2 Embedding API client (/v1/embeddings)
│   ├── embeddingCache.ts              # SHA-256 disk cache (.cache/embeddings/)
│   └── fixtureProvider.ts             # Test-only fixture vector provider
├── similarity/
│   └── cosineSimilarity.ts            # Dimension-checked, zero-safe, clamped cosine similarity
├── clustering/
│   ├── types.ts                       # ClusteringStrategy, CandidateCluster, DuplicateGroup
│   ├── kmeansClusterer.ts             # Spherical K-means + Passthrough fallback
│   ├── withinClusterSimilarity.ts     # Pairwise within-cluster cosine similarity
│   ├── duplicateGrouping.ts           # Union-Find connected components
│   ├── representativeSelection.ts     # Centrality-based representative + affected user count
│   └── deduplicationPipeline.ts       # End-to-end orchestrator
├── baselines/
│   └── stringBaselines.ts             # Exact normalized, token Jaccard, Levenshtein similarity
├── evaluation/
│   ├── metrics.ts                     # TP, FP, TN, FN, Precision, Recall, F1, Accuracy
│   ├── evaluator.ts                   # Baseline evaluator, threshold sweep, 4-track report
│   └── runEvaluation.ts               # CLI evaluation runner (npm run evaluate)
├── data/
│   └── datasetLoader.ts               # Loads data/synthetic_complaints.json & data/labeled_pairs.csv
├── api/routes.ts                      # Express API router
├── app.ts                             # Express app factory (serves /api and public/)
├── server.ts                          # Entry point
└── ../public/index.html               # Lightweight web UI for clustering and evaluation
```

## Data Flow

```text
Raw JSON / CSV
  └─> validateComplaints / ingestComplaintsFromCsv
        └─> toPipelineComplaints (strips ground-truth labels)
              └─> applyNormalizationToComplaints (preserves `text`, populates `normalized_text`)
                    └─> EmbeddingProvider.embedBatch (Param 2 in prod; Fixture ONLY in unit tests)
                          └─> ClusteringStrategy.cluster (KMeansClusterer or PassthroughSingleClusterer)
                                └─> compareWithinClusters (cosineSimilarity >= threshold)
                                      └─> formDuplicateGroups (connected components)
                                            └─> attachRepresentatives (max mean centrality)
```
