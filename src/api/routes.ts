import express, { Router } from 'express';
import { z } from 'zod';
import { runDeduplicationPipeline } from '../clustering/deduplicationPipeline.js';
import { KMeansClusterer, PassthroughSingleClusterer } from '../clustering/kmeansClusterer.js';
import { loadLabeledPairs, loadSyntheticComplaints } from '../data/datasetLoader.js';
import { EmbeddingCache } from '../embeddings/embeddingCache.js';
import { Param2EmbeddingProvider } from '../embeddings/param2Provider.js';
import { EmbeddingProviderError } from '../embeddings/types.js';
import {
  buildBaselineComparisonReport,
  buildFullComparisonReport
} from '../evaluation/evaluator.js';
import { validateComplaints } from '../ingestion/complaintValidator.js';
import { ingestComplaintsFromCsv } from '../ingestion/csvIngestor.js';

export interface AppConfig {
  param2ApiUrl?: string;
  param2ApiKey?: string;
  param2ModelId?: string;
  param2TimeoutMs?: number;
  indicNormalizationEnabled: boolean;
  clusteringAlgorithm: 'kmeans' | 'single-cluster';
  similarityThreshold?: number;
  dataDir?: string;
  embeddingCacheDir?: string;
}

const validateRequestSchema = z.union([
  z.object({ complaints: z.array(z.unknown()) }),
  z.object({ csv: z.string() })
]);

const baselineEvaluateSchema = z.object({
  fuzzy_method: z.enum(['token_jaccard', 'levenshtein_similarity']).optional(),
  fuzzy_threshold: z.number().min(0).max(1).optional()
});

const param2EvaluateSchema = z.object({
  fuzzy_method: z.enum(['token_jaccard', 'levenshtein_similarity']).optional(),
  fuzzy_threshold: z.number().min(0).max(1).optional(),
  thresholds: z.array(z.number().min(0).max(1)).min(1).optional()
});

const deduplicateRequestSchema = z.object({
  complaints: z.array(z.unknown()),
  similarity_threshold: z.number().min(0).max(1).optional(),
  normalization_enabled: z.boolean().optional(),
  clustering_algorithm: z.enum(['kmeans', 'single-cluster']).optional(),
  k: z.number().int().min(1).optional()
});

export function createApiRouter(config: AppConfig): Router {
  const router = Router();
  const embeddingCache = config.embeddingCacheDir
    ? new EmbeddingCache(config.embeddingCacheDir)
    : undefined;
  const param2Provider = new Param2EmbeddingProvider({
    apiUrl: config.param2ApiUrl,
    apiKey: config.param2ApiKey,
    modelId: config.param2ModelId,
    timeoutMs: config.param2TimeoutMs,
    cache: embeddingCache
  });

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'bharatgen-embeddathon-2026',
      param2_configured: param2Provider.isConfigured(),
      timestamp: new Date().toISOString()
    });
  });

  router.get('/config', (_req, res) => {
    res.json({
      embedding_provider: param2Provider.providerId,
      param2_configured: param2Provider.isConfigured(),
      indic_normalization_enabled: config.indicNormalizationEnabled,
      clustering_algorithm: config.clusteringAlgorithm,
      clustering_requires_briefing_confirmation:
        config.clusteringAlgorithm === 'kmeans',
      similarity_threshold: config.similarityThreshold ?? null
    });
  });

  router.get('/samples', (_req, res, next) => {
    try {
      const dataset = loadSyntheticComplaints(config.dataDir);
      const pairs = loadLabeledPairs(config.dataDir);
      res.json({
        dataset_notice: dataset.dataset_notice,
        is_synthetic: true,
        complaint_count: dataset.complaints.length,
        labeled_pair_count: pairs.length,
        complaints: dataset.complaints,
        labeled_pairs: pairs
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/complaints/validate', (req, res) => {
    const parsed = validateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Provide either { complaints: [...] } or { csv: "..." }.',
        details: parsed.error.issues
      });
      return;
    }

    const result =
      'csv' in parsed.data
        ? ingestComplaintsFromCsv(parsed.data.csv)
        : validateComplaints(parsed.data.complaints);

    if (!result.valid) {
      res.status(400).json({
        valid: false,
        valid_count: result.complaints.length,
        errors: result.errors
      });
      return;
    }

    res.json({
      valid: true,
      valid_count: result.complaints.length,
      complaints: result.complaints
    });
  });

  router.post('/evaluate/baseline', (req, res, next) => {
    try {
      const parsed = baselineEvaluateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'INVALID_REQUEST',
          details: parsed.error.issues
        });
        return;
      }

      const dataset = loadSyntheticComplaints(config.dataDir);
      const pairs = loadLabeledPairs(config.dataDir);
      const report = buildBaselineComparisonReport(dataset.complaints, pairs, {
        fuzzyMethod: parsed.data.fuzzy_method,
        fuzzyThreshold: parsed.data.fuzzy_threshold
      });

      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  router.post('/evaluate/param2', async (req, res, next) => {
    try {
      const parsed = param2EvaluateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'INVALID_REQUEST',
          details: parsed.error.issues
        });
        return;
      }

      if (!param2Provider.isConfigured()) {
        res.status(503).json({
          error: 'PROVIDER_NOT_CONFIGURED',
          provider_id: param2Provider.providerId,
          message:
            'Param 2 Embedding API is not configured. Set PARAM2_API_URL, PARAM2_API_KEY, and PARAM2_MODEL_ID in .env.'
        });
        return;
      }

      const dataset = loadSyntheticComplaints(config.dataDir);
      const pairs = loadLabeledPairs(config.dataDir);
      const report = await buildFullComparisonReport(
        dataset.complaints,
        pairs,
        param2Provider,
        {
          fuzzyMethod: parsed.data.fuzzy_method,
          fuzzyThreshold: parsed.data.fuzzy_threshold,
          thresholds: parsed.data.thresholds
        }
      );

      res.json(report);
    } catch (err) {
      if (err instanceof EmbeddingProviderError && err.code === 'PROVIDER_NOT_CONFIGURED') {
        res.status(503).json({
          error: err.code,
          provider_id: err.providerId,
          message: err.message
        });
        return;
      }
      next(err);
    }
  });

  router.post('/deduplicate', async (req, res, next) => {
    try {
      const parsed = deduplicateRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'INVALID_REQUEST',
          message: 'Invalid deduplication request payload.',
          details: parsed.error.issues
        });
        return;
      }

      const validation = validateComplaints(parsed.data.complaints);
      if (!validation.valid) {
        res.status(400).json({
          error: 'VALIDATION_FAILED',
          errors: validation.errors
        });
        return;
      }

      const algorithm =
        parsed.data.clustering_algorithm ?? config.clusteringAlgorithm;
      const clusteringStrategy =
        algorithm === 'single-cluster'
          ? new PassthroughSingleClusterer()
          : new KMeansClusterer();

      const result = await runDeduplicationPipeline(validation.complaints, {
        embeddingProvider: param2Provider,
        clusteringStrategy,
        clusteringOptions: parsed.data.k ? { k: parsed.data.k } : undefined,
        normalizationConfig: {
          enabled:
            parsed.data.normalization_enabled ??
            config.indicNormalizationEnabled
        },
        similarityThreshold:
          parsed.data.similarity_threshold ?? config.similarityThreshold ?? 0.8,
        allowTestFixture: false
      });

      res.json(result);
    } catch (err) {
      if (err instanceof EmbeddingProviderError && err.code === 'PROVIDER_NOT_CONFIGURED') {
        res.status(503).json({
          error: err.code,
          provider_id: err.providerId,
          message: err.message
        });
        return;
      }
      next(err);
    }
  });

  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message = err instanceof Error ? err.message : 'Internal server error';
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message
      });
    }
  );

  return router;
}
