import { EmbeddingCache } from './embeddingCache.js';
import {
  ComplaintEmbedding,
  EmbeddingBatchResult,
  EmbeddingInputItem,
  EmbeddingProvider,
  EmbeddingProviderError,
  validateEmbeddingVectors
} from './types.js';

export interface Param2ProviderConfig {
  apiUrl?: string;
  apiKey?: string;
  modelId?: string;
  timeoutMs?: number;
  dimensions?: number;
  instruction?: string;
  maxBatchSize?: number;
  cache?: EmbeddingCache;
  fetchFn?: typeof fetch;
}

interface Param2EmbeddingResponseItem {
  index?: number;
  embedding?: unknown;
}

interface Param2EmbeddingResponse {
  data?: unknown;
  error?: { message?: string };
}

/**
 * Normalizes a configured Param 2 URL (base host, `/v1`, or full `/v1/embeddings`)
 * into the `/v1/embeddings` endpoint.
 */
export function resolveEmbeddingsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/embeddings')) {
    return trimmed;
  }
  if (trimmed.endsWith('/v1')) {
    return `${trimmed}/embeddings`;
  }
  return `${trimmed}/v1/embeddings`;
}

export interface Param2CallStats {
  model_id: string | null;
  endpoint_path: string;
  operation: string;
  cache_enabled: boolean;
  cache_dir: string | null;
  api_requests_total: number;
  api_requests_succeeded: number;
  api_requests_failed: number;
  total_input_items: number;
  unique_texts_requested: number;
  cache_hits: number;
  cache_misses: number;
  returned_dimension: number | null;
  total_latency_ms: number;
  last_latency_ms: number | null;
  last_status: 'idle' | 'success' | 'error';
  last_error_code: string | null;
}

/**
 * Central client for BharatGen's Param 2 Embedding API (`/v1/embeddings`).
 * Every live model call in the project must go through this class.
 */
export class Param2EmbeddingProvider implements EmbeddingProvider {
  public readonly providerId = 'bharatgen-param2';
  public readonly isTestFixture = false;
  private stats: Param2CallStats;
  private readonly config: {
    apiUrl?: string;
    apiKey?: string;
    modelId?: string;
    timeoutMs: number;
    dimensions?: number;
    instruction?: string;
    maxBatchSize: number;
    cache?: EmbeddingCache;
    fetchFn: typeof fetch;
  };

  constructor(config: Param2ProviderConfig = {}) {
    this.config = {
      apiUrl: config.apiUrl?.trim() || undefined,
      apiKey: config.apiKey?.trim() || undefined,
      modelId: config.modelId?.trim() || undefined,
      timeoutMs: config.timeoutMs ?? 15000,
      dimensions: config.dimensions,
      instruction: config.instruction?.trim() || undefined,
      maxBatchSize: Math.max(1, config.maxBatchSize ?? 32),
      cache: config.cache,
      fetchFn: config.fetchFn ?? globalThis.fetch
    };
    this.stats = this.createInitialStats();
  }

  private createInitialStats(): Param2CallStats {
    return {
      model_id: this.config.modelId ?? null,
      endpoint_path: '/v1/embeddings',
      operation: 'POST /v1/embeddings',
      cache_enabled: Boolean(this.config.cache),
      cache_dir: this.config.cache ? this.config.cache.getDirectory() : null,
      api_requests_total: 0,
      api_requests_succeeded: 0,
      api_requests_failed: 0,
      total_input_items: 0,
      unique_texts_requested: 0,
      cache_hits: 0,
      cache_misses: 0,
      returned_dimension: null,
      total_latency_ms: 0,
      last_latency_ms: null,
      last_status: 'idle',
      last_error_code: null
    };
  }

  public getCallStats(): Param2CallStats {
    return { ...this.stats };
  }

  public resetCallStats(): void {
    this.stats = this.createInitialStats();
  }

  public isConfigured(): boolean {
    return Boolean(this.config.apiUrl && this.config.apiKey && this.config.modelId);
  }

  public async embedOne(item: EmbeddingInputItem): Promise<ComplaintEmbedding> {
    const batch = await this.embedBatch([item]);
    return batch.embeddings[0];
  }

  public async embedBatch(items: EmbeddingInputItem[]): Promise<EmbeddingBatchResult> {
    if (items.length === 0) {
      throw new EmbeddingProviderError(
        'EMPTY_INPUT',
        this.providerId,
        'Cannot embed an empty list of complaints.'
      );
    }

    if (!this.isConfigured()) {
      throw new EmbeddingProviderError(
        'PROVIDER_NOT_CONFIGURED',
        this.providerId,
        'Param 2 Embedding API is not configured. Set PARAM2_API_URL, PARAM2_API_KEY, and PARAM2_MODEL_ID in .env.'
      );
    }

    const modelId = this.config.modelId!;
    const vectorByText = new Map<string, number[]>();
    const uncachedTexts: string[] = [];
    const seenUnique = new Set<string>();

    this.stats.total_input_items += items.length;

    for (const item of items) {
      if (vectorByText.has(item.text)) {
        continue;
      }
      seenUnique.add(item.text);
      const cached = this.config.cache?.get({
        modelId,
        text: item.text,
        dimensions: this.config.dimensions,
        instruction: this.config.instruction
      });
      if (cached) {
        this.stats.cache_hits += 1;
        vectorByText.set(item.text, cached);
      } else if (!uncachedTexts.includes(item.text)) {
        this.stats.cache_misses += 1;
        uncachedTexts.push(item.text);
      }
    }
    this.stats.unique_texts_requested += seenUnique.size;

    for (let i = 0; i < uncachedTexts.length; i += this.config.maxBatchSize) {
      const chunk = uncachedTexts.slice(i, i + this.config.maxBatchSize);
      const fetched = await this.requestEmbeddings(chunk);
      for (let j = 0; j < chunk.length; j++) {
        const text = chunk[j];
        const vector = fetched[j];
        vectorByText.set(text, vector);
        this.config.cache?.set(
          {
            modelId,
            text,
            dimensions: this.config.dimensions,
            instruction: this.config.instruction
          },
          vector
        );
      }
    }

    const orderedVectors = items.map((item) => vectorByText.get(item.text)!);
    const validated = validateEmbeddingVectors(this.providerId, items, orderedVectors);
    this.stats.returned_dimension = validated.dimension;
    if (this.stats.last_status === 'idle') {
      this.stats.last_status = 'success';
    }

    return {
      provider_id: this.providerId,
      is_test_fixture: false,
      dimension: validated.dimension,
      embeddings: validated.embeddings
    };
  }

  private async requestEmbeddings(texts: string[]): Promise<number[][]> {
    const endpoint = resolveEmbeddingsUrl(this.config.apiUrl!);
    const body: Record<string, unknown> = {
      model: this.config.modelId,
      input: texts
    };
    if (this.config.dimensions !== undefined) {
      body.dimensions = this.config.dimensions;
    }
    if (this.config.instruction) {
      body.instruction = this.config.instruction;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const startedAt = Date.now();
    this.stats.api_requests_total += 1;

    const recordFailure = (code: string): void => {
      const elapsed = Date.now() - startedAt;
      this.stats.api_requests_failed += 1;
      this.stats.total_latency_ms += elapsed;
      this.stats.last_latency_ms = elapsed;
      this.stats.last_status = 'error';
      this.stats.last_error_code = code;
    };

    let response: Response;
    try {
      response = await this.config.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        recordFailure('TIMEOUT');
        throw new EmbeddingProviderError(
          'TIMEOUT',
          this.providerId,
          `Param 2 request timed out after ${this.config.timeoutMs} ms.`
        );
      }
      recordFailure('API_ERROR');
      const message = err instanceof Error ? err.message : 'Network request failed';
      throw new EmbeddingProviderError(
        'API_ERROR',
        this.providerId,
        `Param 2 network error: ${message}`
      );
    } finally {
      clearTimeout(timer);
    }

    let parsed: Param2EmbeddingResponse;
    try {
      parsed = (await response.json()) as Param2EmbeddingResponse;
    } catch {
      recordFailure('INVALID_RESPONSE');
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        `Param 2 returned non-JSON response (HTTP ${response.status}).`
      );
    }

    if (!response.ok) {
      recordFailure('API_ERROR');
      const apiMessage = parsed?.error?.message ?? `HTTP ${response.status}`;
      throw new EmbeddingProviderError(
        'API_ERROR',
        this.providerId,
        `Param 2 API error (${response.status}): ${apiMessage}`
      );
    }

    if (!Array.isArray(parsed.data)) {
      recordFailure('INVALID_RESPONSE');
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        'Param 2 response missing data array.'
      );
    }

    const rawItems = parsed.data as Param2EmbeddingResponseItem[];
    if (rawItems.length !== texts.length) {
      recordFailure('INVALID_RESPONSE');
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        `Expected ${texts.length} embeddings, got ${rawItems.length}.`
      );
    }

    // Reorder by index when present because vLLM servers may return items unsorted.
    const sorted = [...rawItems].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const vectors = sorted.map((entry) => {
      if (!Array.isArray(entry.embedding)) {
        recordFailure('INVALID_RESPONSE');
        throw new EmbeddingProviderError(
          'INVALID_RESPONSE',
          this.providerId,
          'Param 2 response item missing numeric embedding array.'
        );
      }
      return entry.embedding as number[];
    });

    const elapsed = Date.now() - startedAt;
    this.stats.api_requests_succeeded += 1;
    this.stats.total_latency_ms += elapsed;
    this.stats.last_latency_ms = elapsed;
    this.stats.last_status = 'success';
    this.stats.last_error_code = null;
    return vectors;
  }
}
