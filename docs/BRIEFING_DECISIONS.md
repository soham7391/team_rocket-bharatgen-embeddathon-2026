# 4 PM Technical Briefing — Open Questions & Decisions Log

This document tracks unresolved competition rules and technical specifications to be confirmed during the **4 PM IST Briefing (16 December 2026)** before the **6 PM IST** build window opens.

## 1. Model & Algorithm Restrictions

- **Q1 (Classical Clustering)**: Is classical spherical K-means candidate clustering (`KMeansClusterer`) explicitly permitted under the "Param 2 Embedding must be the ONLY AI model" rule?
  - *Mitigation already built*: `ClusteringStrategy` is modular; if K-means is disallowed, switch `CLUSTERING_ALGORITHM=single-cluster` (`PassthroughSingleClusterer`) with zero pipeline rewrite.
- **Q2 (Classical String Normalization)**: Are deterministic Romanized spelling dictionaries and Levenshtein fuzzy utilities permitted as preprocessing?

## 2. Param 2 API Specification (Expected at 4 PM / 6 PM)

- **Q3**: Exact base URL / endpoint path for Param 2 Embeddings.
- **Q4**: Authentication mechanism (Bearer token, `x-api-key`, header name).
- **Q5**: Request JSON schema (field names for input texts, model ID, optional instruction/task prefix).
- **Q6**: Response JSON schema (embedding vector path, dimension size, usage metadata).
- **Q7**: Rate limits, max batch size, max token/character limit per complaint, and timeout expectations.

## 3. Dataset & Evaluation Rules

- **Q8**: Will BharatGen provide an official grievance dataset or evaluation split, or are teams expected to curate/augment their own?
- **Q9**: Are there specific evaluation metrics (e.g., F1 on pairs vs. cluster purity / ARI / NMI) required for final judging?
- **Q10**: What is the required disclosure format for model calls in the final README?
