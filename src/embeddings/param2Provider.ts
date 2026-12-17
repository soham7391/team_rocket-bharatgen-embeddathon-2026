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

/**
 * Central client for BharatGen's Param 2 Embedding API (`/v1/embeddings`).
 * Every live model call in the project must go through this class.
 */
export class Param2EmbeddingProvider implements EmbeddingProvider {
  public readonly providerId = 'bharatgen-param2';
  public readonly isTestFixture = false;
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

    for (const item of items) {
      if (vectorByText.has(item.text)) {
        continue;
      }
      const cached = this.config.cache?.get({
        modelId,
        text: item.text,
        dimensions: this.config.dimensions,
        instruction: this.config.instruction
      });
      if (cached) {
        vectorByText.set(item.text, cached);
      } else if (!uncachedTexts.includes(item.text)) {
        uncachedTexts.push(item.text);
      }
    }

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
        throw new EmbeddingProviderError(
          'TIMEOUT',
          this.providerId,
          `Param 2 request timed out after ${this.config.timeoutMs} ms.`
        );
      }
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
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        `Param 2 returned non-JSON response (HTTP ${response.status}).`
      );
    }

    if (!response.ok) {
      const apiMessage = parsed?.error?.message ?? `HTTP ${response.status}`;
      throw new EmbeddingProviderError(
        'API_ERROR',
        this.providerId,
        `Param 2 API error (${response.status}): ${apiMessage}`
      );
    }

    if (!Array.isArray(parsed.data)) {
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        'Param 2 response missing data array.'
      );
    }

    const rawItems = parsed.data as Param2EmbeddingResponseItem[];
    if (rawItems.length !== texts.length) {
      throw new EmbeddingProviderError(
        'INVALID_RESPONSE',
        this.providerId,
        `Expected ${texts.length} embeddings, got ${rawItems.length}.`
      );
    }

    // Reorder by index when present because vLLM servers may return items unsorted.
    const sorted = [...rawItems].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return sorted.map((entry) => {
      if (!Array.isArray(entry.embedding)) {
        throw new EmbeddingProviderError(
          'INVALID_RESPONSE',
          this.providerId,
          'Param 2 response item missing numeric embedding array.'
        );
      }
      return entry.embedding as number[];
    });
  }
}
