import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  exactNormalizedMatchSimilarity,
  levenshteinSimilarity,
  tokenJaccardSimilarity
} from '../src/baselines/stringBaselines.js';
import { loadLabeledPairs, loadSyntheticComplaints } from '../src/data/datasetLoader.js';
import { FixtureEmbeddingProvider } from '../src/embeddings/fixtureProvider.js';
import { EmbeddingProviderError } from '../src/embeddings/types.js';
import {
  buildBaselineComparisonReport,
  buildFullComparisonReport,
  evaluateBaselineOnPairs,
  evaluateEmbeddingsOnPairs
} from '../src/evaluation/evaluator.js';
import { computeClassificationMetrics } from '../src/evaluation/metrics.js';

describe('Baselines, Evaluation Framework, and Backend API', () => {
  it('computes classification metrics accurately', () => {
    const metrics = computeClassificationMetrics([
      { pair_id: '1', actual_duplicate: true, predicted_duplicate: true, score: 0.9 },
      { pair_id: '2', actual_duplicate: true, predicted_duplicate: false, score: 0.2 },
      { pair_id: '3', actual_duplicate: false, predicted_duplicate: true, score: 0.8 },
      { pair_id: '4', actual_duplicate: false, predicted_duplicate: false, score: 0.1 }
    ]);

    expect(metrics.true_positives).toBe(1);
    expect(metrics.false_negatives).toBe(1);
    expect(metrics.false_positives).toBe(1);
    expect(metrics.true_negatives).toBe(1);
    expect(metrics.precision).toBeCloseTo(0.5);
    expect(metrics.recall).toBeCloseTo(0.5);
    expect(metrics.f1_score).toBeCloseTo(0.5);
  });

  it('evaluates string-matching baselines on synthetic labeled pairs', () => {
    expect(exactNormalizedMatchSimilarity('Hello!', '  hello!  ')).toBe(1);
    expect(tokenJaccardSimilarity('pension delayed', 'pension delayed today')).toBeCloseTo(2 / 3);
    expect(levenshteinSimilarity('paisa', 'paise')).toBeCloseTo(0.8);

    const dataset = loadSyntheticComplaints();
    const pairs = loadLabeledPairs();
    const exactEval = evaluateBaselineOnPairs(
      dataset.complaints,
      pairs,
      'exact_normalized',
      1.0
    );

    // Cross-lingual / code-mixed duplicates cannot be matched by exact string matching
    expect(exactEval.metrics.true_positives).toBe(0);
    expect(exactEval.metrics.recall).toBe(0);

    const report = buildBaselineComparisonReport(dataset.complaints, pairs);
    const param2Tracks = report.tracks.filter((t) =>
      t.track.startsWith('param2_')
    );
    expect(param2Tracks).toHaveLength(2);
    expect(param2Tracks.every((t) => t.status === 'pending_param2_api')).toBe(true);
    expect(param2Tracks.every((t) => t.metrics === null)).toBe(true);
  });

  it('sweeps thresholds and blocks unflagged fixture providers during embedding evaluation', async () => {
    const complaints = [
      {
        complaint_id: 'C1',
        text: 'Pension delayed',
        language: 'en',
        source: 'test',
        is_synthetic: true
      },
      {
        complaint_id: 'C2',
        text: 'Pension nahi aayi',
        language: 'hi-Latn',
        source: 'test',
        is_synthetic: true
      },
      {
        complaint_id: 'C3',
        text: 'Streetlight broken',
        language: 'en',
        source: 'test',
        is_synthetic: true
      }
    ];
    const pairs = [
      {
        pair_id: 'P1',
        complaint_id_a: 'C1',
        complaint_id_b: 'C2',
        is_duplicate: true,
        pair_type: 'positive'
      },
      {
        pair_id: 'P2',
        complaint_id_a: 'C1',
        complaint_id_b: 'C3',
        is_duplicate: false,
        pair_type: 'negative'
      }
    ];
    const fixture = new FixtureEmbeddingProvider({
      C1: [1, 0],
      C2: [0.9, 0.43589],
      C3: [0.6, 0.8]
    });

    await expect(
      evaluateEmbeddingsOnPairs(complaints, pairs, fixture, {
        normalizationEnabled: false
      })
    ).rejects.toBeInstanceOf(EmbeddingProviderError);

    const report = await buildFullComparisonReport(complaints, pairs, fixture, {
      thresholds: [0.5, 0.8, 0.95],
      allowTestFixture: true
    });
    expect(report.tracks).toHaveLength(4);
    expect(report.tracks.every((t) => t.status === 'evaluated')).toBe(true);
    const rawTrack = report.tracks.find((t) => t.track === 'param2_original_text');
    expect(rawTrack?.threshold).toBe(0.8);
    expect(rawTrack?.metrics?.f1_score).toBe(1);
  });

  describe('Express API routes', () => {
    const app = createApp({
      indicNormalizationEnabled: true,
      clusteringAlgorithm: 'kmeans'
    });

    it('GET / serves the web UI HTML page', async () => {
      const res = await request(app).get('/');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('SamvadSetu');
    });

    it('GET /api/health and GET /api/config report unconfigured Param 2 without exposing secrets', async () => {
      const health = await request(app).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.body.status).toBe('ok');
      expect(health.body.param2_configured).toBe(false);

      const cfg = await request(app).get('/api/config');
      expect(cfg.status).toBe(200);
      expect(cfg.body.param2_configured).toBe(false);
      expect(cfg.body).not.toHaveProperty('param2ApiKey');
      expect(cfg.body.clustering_requires_briefing_confirmation).toBe(true);
    });

    it('GET /api/samples returns synthetic dataset and labeled pairs', async () => {
      const res = await request(app).get('/api/samples');
      expect(res.status).toBe(200);
      expect(res.body.is_synthetic).toBe(true);
      expect(res.body.complaint_count).toBe(36);
      expect(res.body.labeled_pair_count).toBe(38);
    });

    it('POST /api/complaints/validate validates JSON and CSV payloads', async () => {
      const ok = await request(app)
        .post('/api/complaints/validate')
        .send({
          complaints: [
            {
              complaint_id: 'API-1',
              text: 'Ration nahi mila',
              language: 'hi-Latn',
              source: 'manual',
              is_synthetic: true
            }
          ]
        });
      expect(ok.status).toBe(200);
      expect(ok.body.valid).toBe(true);

      const bad = await request(app)
        .post('/api/complaints/validate')
        .send({ complaints: [{ complaint_id: 'API-2', text: '' }] });
      expect(bad.status).toBe(400);
      expect(bad.body.valid).toBe(false);
    });

    it('POST /api/evaluate/baseline returns real baseline metrics and pending Param 2 tracks', async () => {
      const res = await request(app)
        .post('/api/evaluate/baseline')
        .send({ fuzzy_method: 'token_jaccard', fuzzy_threshold: 0.35 });
      expect(res.status).toBe(200);
      expect(res.body.dataset_is_synthetic).toBe(true);
      expect(res.body.tracks).toHaveLength(4);
    });

    it('POST /api/evaluate/param2 returns 503 when Param 2 is not configured', async () => {
      const res = await request(app).post('/api/evaluate/param2').send({});
      expect(res.status).toBe(503);
      expect(res.body.error).toBe('PROVIDER_NOT_CONFIGURED');
    });

    it('POST /api/deduplicate returns 503 PROVIDER_NOT_CONFIGURED instead of falling back to fixtures', async () => {
      const res = await request(app)
        .post('/api/deduplicate')
        .send({
          complaints: [
            {
              complaint_id: 'D-1',
              text: 'Pension delayed',
              language: 'en',
              source: 'manual',
              is_synthetic: true
            },
            {
              complaint_id: 'D-2',
              text: 'पेंशन नहीं आई',
              language: 'hi-Deva',
              source: 'manual',
              is_synthetic: true
            }
          ]
        });
      expect(res.status).toBe(503);
      expect(res.body.error).toBe('PROVIDER_NOT_CONFIGURED');
    });
  });
});
