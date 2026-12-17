import { describe, expect, it } from 'vitest';
import { runDeduplicationPipeline } from '../src/clustering/deduplicationPipeline.js';
import {
  KMeansClusterer,
  PassthroughSingleClusterer
} from '../src/clustering/kmeansClusterer.js';
import { FixtureEmbeddingProvider } from '../src/embeddings/fixtureProvider.js';
import { Param2EmbeddingProvider } from '../src/embeddings/param2Provider.js';
import { EmbeddingProviderError } from '../src/embeddings/types.js';
import { ComplaintRecord } from '../src/types/complaint.js';

describe('Embedding Abstraction & Fixture-Based Clustering Mechanics', () => {
  const sampleComplaints: ComplaintRecord[] = [
    {
      complaint_id: 'A1',
      text: 'Pension delayed in English',
      language: 'en',
      source: 'test',
      is_synthetic: true
    },
    {
      complaint_id: 'A2',
      text: 'पेंशन में देरी',
      language: 'hi-Deva',
      source: 'test',
      is_synthetic: true
    },
    {
      complaint_id: 'A3',
      text: 'Pension late ho gayi',
      language: 'hi-Latn',
      source: 'test',
      is_synthetic: true
    },
    {
      complaint_id: 'B1',
      text: 'Garbage not collected',
      language: 'en',
      source: 'test',
      is_synthetic: true
    },
    {
      complaint_id: 'B2',
      text: 'Kachra gaadi nahi aayi',
      language: 'hi-Latn',
      source: 'test',
      is_synthetic: true
    },
    {
      complaint_id: 'C1',
      text: 'Unrelated water issue',
      language: 'en',
      source: 'test',
      is_synthetic: true
    }
  ];

  // Explicitly constructed TEST-ONLY fixture vectors (NOT Param 2 embeddings)
  const fixtureProvider = new FixtureEmbeddingProvider({
    A1: [0.95, 0.05, 0.0],
    A2: [0.99, 0.02, 0.0], // Most central in group A
    A3: [0.92, -0.05, 0.0],
    B1: [0.0, 0.98, 0.05],
    B2: [0.0, 0.96, -0.05],
    C1: [0.0, 0.0, 1.0]
  });

  it('requires explicit PROVIDER_NOT_CONFIGURED error for unconfigured Param 2 provider', async () => {
    const param2 = new Param2EmbeddingProvider();
    expect(param2.isConfigured()).toBe(false);

    await expect(
      runDeduplicationPipeline(sampleComplaints, {
        embeddingProvider: param2,
        similarityThreshold: 0.85
      })
    ).rejects.toMatchObject({
      name: 'EmbeddingProviderError',
      code: 'PROVIDER_NOT_CONFIGURED'
    });
  });

  it('blocks FixtureEmbeddingProvider when allowTestFixture is false', async () => {
    await expect(
      runDeduplicationPipeline(sampleComplaints, {
        embeddingProvider: fixtureProvider,
        similarityThreshold: 0.85,
        allowTestFixture: false
      })
    ).rejects.toBeInstanceOf(EmbeddingProviderError);
  });

  it('groups similar fixture vectors, separates unrelated vectors, and picks centroid representative', async () => {
    const result = await runDeduplicationPipeline(sampleComplaints, {
      embeddingProvider: fixtureProvider,
      clusteringStrategy: new KMeansClusterer(),
      clusteringOptions: { k: 3 },
      similarityThreshold: 0.9,
      allowTestFixture: true
    });

    expect(result.is_test_fixture).toBe(true);
    expect(result.clustering_requires_briefing_confirmation).toBe(true);
    expect(result.duplicate_groups).toHaveLength(2);
    expect(result.singleton_complaint_ids).toEqual(['C1']);

    const groupA = result.duplicate_groups.find((g) =>
      g.member_complaint_ids.includes('A1')
    );
    expect(groupA).toBeDefined();
    expect(groupA!.member_complaint_ids).toEqual(['A1', 'A2', 'A3']);
    expect(groupA!.affected_user_count).toBe(3);
    // A2 has highest mean cosine similarity to A1 and A3
    expect(groupA!.representative_complaint_id).toBe('A2');
    expect(groupA!.member_similarities).toHaveLength(3);
    expect(groupA!.member_similarities[0]).toEqual({
      complaint_id: 'A2',
      similarity_to_representative: 1
    });

    const groupB = result.duplicate_groups.find((g) =>
      g.member_complaint_ids.includes('B1')
    );
    expect(groupB).toBeDefined();
    expect(groupB!.member_complaint_ids).toEqual(['B1', 'B2']);
    expect(groupB!.affected_user_count).toBe(2);
  });

  it('supports swapping KMeansClusterer for PassthroughSingleClusterer without changing output', async () => {
    const result = await runDeduplicationPipeline(sampleComplaints, {
      embeddingProvider: fixtureProvider,
      clusteringStrategy: new PassthroughSingleClusterer(),
      similarityThreshold: 0.9,
      allowTestFixture: true
    });

    expect(result.clustering_requires_briefing_confirmation).toBe(false);
    expect(result.duplicate_groups).toHaveLength(2);
    expect(result.singleton_complaint_ids).toEqual(['C1']);
  });

  it('rejects invalid vector dimensions in fixture provider', async () => {
    const badProvider = new FixtureEmbeddingProvider({
      A1: [1, 0, 0],
      A2: [1, 0] // dimension mismatch
    });

    await expect(
      badProvider.embedBatch([
        { complaint_id: 'A1', text: 'x' },
        { complaint_id: 'A2', text: 'y' }
      ])
    ).rejects.toMatchObject({
      code: 'DIMENSION_MISMATCH'
    });
  });

  it('prevents transitive similarity chaining (A~B, B~C, A!~C) from merging dissimilar complaints', async () => {
    // cos(A, B) = 0.85 >= 0.80, cos(B, C) = 0.85 >= 0.80, but cos(A, C) = 0.445 < 0.80
    const chainComplaints: ComplaintRecord[] = [
      { complaint_id: 'CHAIN-A', text: 'Pension delay', language: 'en', source: 'test', is_synthetic: true },
      { complaint_id: 'CHAIN-B', text: 'Pension issue', language: 'en', source: 'test', is_synthetic: true },
      { complaint_id: 'CHAIN-C', text: 'Pension wrong amount', language: 'en', source: 'test', is_synthetic: true }
    ];

    const chainProvider = new FixtureEmbeddingProvider({
      'CHAIN-A': [0.85, 0.52678, 0],
      'CHAIN-B': [1, 0, 0],
      'CHAIN-C': [0.85, -0.52678, 0]
    });

    const result = await runDeduplicationPipeline(chainComplaints, {
      embeddingProvider: chainProvider,
      clusteringStrategy: new PassthroughSingleClusterer(),
      similarityThreshold: 0.8,
      allowTestFixture: true
    });

    expect(result.duplicate_groups).toHaveLength(1);
    expect(result.duplicate_groups[0].member_complaint_ids).toEqual(['CHAIN-A', 'CHAIN-B']);
    expect(result.singleton_complaint_ids).toEqual(['CHAIN-C']);
  });
});
