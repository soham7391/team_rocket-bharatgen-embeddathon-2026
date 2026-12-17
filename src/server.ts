import dotenv from 'dotenv';
import { createApp } from './app.js';

dotenv.config();

const port = Number(process.env.PORT ?? 4000);
const thresholdEnv = process.env.SIMILARITY_THRESHOLD?.trim();

const app = createApp({
  param2ApiUrl: process.env.PARAM2_API_URL,
  param2ApiKey: process.env.PARAM2_API_KEY,
  param2ModelId: process.env.PARAM2_MODEL_ID,
  param2TimeoutMs: process.env.PARAM2_TIMEOUT_MS
    ? Number(process.env.PARAM2_TIMEOUT_MS)
    : 15000,
  indicNormalizationEnabled:
    (process.env.INDIC_NORMALIZATION_ENABLED ?? 'true').toLowerCase() === 'true',
  clusteringAlgorithm:
    process.env.CLUSTERING_ALGORITHM === 'single-cluster'
      ? 'single-cluster'
      : 'kmeans',
  similarityThreshold: thresholdEnv ? Number(thresholdEnv) : undefined,
  embeddingCacheDir: '.cache/embeddings'
});

app.listen(port, () => {
  console.log(`BharatGen Embeddathon 2026 API listening on http://localhost:${port}`);
});
