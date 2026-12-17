import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeEmbeddingCacheKey,
  EmbeddingCache
} from '../src/embeddings/embeddingCache.js';
import {
  Param2EmbeddingProvider,
  resolveEmbeddingsUrl
} from '../src/embeddings/param2Provider.js';
import { EmbeddingProviderError } from '../src/embeddings/types.js';

describe('Param2EmbeddingProvider and EmbeddingCache', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempCacheDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'param2-cache-'));
    tempDirs.push(dir);
    return dir;
  }

  it('normalizes base, /v1, and full /v1/embeddings URLs', () => {
    expect(resolveEmbeddingsUrl('https://api.example.com')).toBe(
      'https://api.example.com/v1/embeddings'
    );
    expect(resolveEmbeddingsUrl('https://api.example.com/')).toBe(
      'https://api.example.com/v1/embeddings'
    );
    expect(resolveEmbeddingsUrl('https://api.example.com/v1')).toBe(
      'https://api.example.com/v1/embeddings'
    );
    expect(resolveEmbeddingsUrl('https://api.example.com/v1/embeddings')).toBe(
      'https://api.example.com/v1/embeddings'
    );
  });

  it('requires apiUrl, apiKey, and modelId to be considered configured', () => {
    expect(new Param2EmbeddingProvider().isConfigured()).toBe(false);
    expect(
      new Param2EmbeddingProvider({
        apiUrl: 'https://api.example.com',
        apiKey: 'secret'
      }).isConfigured()
    ).toBe(false);
    expect(
      new Param2EmbeddingProvider({
        apiUrl: 'https://api.example.com',
        apiKey: 'secret',
        modelId: 'param2-embedding'
      }).isConfigured()
    ).toBe(true);
  });

  it('posts /v1/embeddings payload, sorts by index, and passes instruction/dimensions', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { index: 1, embedding: [0, 1] },
            { index: 0, embedding: [1, 0] }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new Param2EmbeddingProvider({
      apiUrl: 'https://api.example.com',
      apiKey: 'test-key',
      modelId: 'param2-embedding',
      dimensions: 512,
      instruction: 'Cluster civic grievances',
      fetchFn: mockFetch
    });

    const result = await provider.embedBatch([
      { complaint_id: 'C1', text: 'Water issue' },
      { complaint_id: 'C2', text: 'Road broken' }
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/embeddings');
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      'Bearer test-key'
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'param2-embedding',
      input: ['Water issue', 'Road broken'],
      dimensions: 512,
      instruction: 'Cluster civic grievances'
    });

    expect(result.dimension).toBe(2);
    expect(result.is_test_fixture).toBe(false);
    expect(result.embeddings).toEqual([
      { complaint_id: 'C1', vector: [1, 0], dimension: 2 },
      { complaint_id: 'C2', vector: [0, 1], dimension: 2 }
    ]);
  });

  it('reads from and writes to disk cache to avoid duplicate API calls', async () => {
    const cache = new EmbeddingCache(makeTempCacheDir());
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ index: 0, embedding: [0.6, 0.8] }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new Param2EmbeddingProvider({
      apiUrl: 'https://api.example.com/v1/embeddings',
      apiKey: 'test-key',
      modelId: 'param2-embedding',
      cache,
      fetchFn: mockFetch
    });

    const first = await provider.embedBatch([
      { complaint_id: 'C1', text: 'Pension not credited' },
      { complaint_id: 'C2', text: 'Pension not credited' }
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.embeddings[0].vector).toEqual([0.6, 0.8]);
    expect(first.embeddings[1].vector).toEqual([0.6, 0.8]);

    // Second call with same text should hit disk cache with zero fetch calls
    const second = await provider.embedBatch([
      { complaint_id: 'C3', text: 'Pension not credited' }
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.embeddings[0].vector).toEqual([0.6, 0.8]);

    const stats = provider.getCallStats();
    expect(stats.api_requests_total).toBe(1);
    expect(stats.api_requests_succeeded).toBe(1);
    expect(stats.api_requests_failed).toBe(0);
    expect(stats.cache_hits).toBe(1);
    expect(stats.cache_misses).toBe(1);
    expect(stats.returned_dimension).toBe(2);
    expect(stats.last_status).toBe('success');
  });

  it('uses distinct cache keys when dimensions or instruction differ', () => {
    const k1 = computeEmbeddingCacheKey({
      modelId: 'param2-embedding',
      text: 'Same text',
      dimensions: 2048
    });
    const k2 = computeEmbeddingCacheKey({
      modelId: 'param2-embedding',
      text: 'Same text',
      dimensions: 512
    });
    const k3 = computeEmbeddingCacheKey({
      modelId: 'param2-embedding',
      text: 'Same text',
      dimensions: 2048,
      instruction: 'query'
    });
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it('maps HTTP errors and timeouts to EmbeddingProviderError', async () => {
    const errorFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
        status: 401
      })
    );
    const errProvider = new Param2EmbeddingProvider({
      apiUrl: 'https://api.example.com',
      apiKey: 'bad-key',
      modelId: 'param2-embedding',
      fetchFn: errorFetch
    });

    await expect(
      errProvider.embedOne({ complaint_id: 'C1', text: 'Test' })
    ).rejects.toMatchObject({
      name: 'EmbeddingProviderError',
      code: 'API_ERROR'
    });

    const timeoutFetch = vi.fn<typeof fetch>().mockImplementation(() => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      return Promise.reject(err);
    });
    const timeoutProvider = new Param2EmbeddingProvider({
      apiUrl: 'https://api.example.com',
      apiKey: 'key',
      modelId: 'param2-embedding',
      timeoutMs: 10,
      fetchFn: timeoutFetch
    });

    await expect(
      timeoutProvider.embedOne({ complaint_id: 'C1', text: 'Test' })
    ).rejects.toBeInstanceOf(EmbeddingProviderError);
  });
});
