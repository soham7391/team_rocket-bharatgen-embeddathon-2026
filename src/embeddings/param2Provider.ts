import {
  ComplaintEmbedding,
  EmbeddingBatchResult,
  EmbeddingInputItem,
  EmbeddingProvider,
  EmbeddingProviderError
} from './types.js';

export interface Param2ProviderConfig {
  apiUrl?: string;
  apiKey?: string;
  modelId?: string;
  timeoutMs?: number;
}

/**
 * Unconfigured placeholder for BharatGen's official Param 2 Embedding model.
 *
 * IMPORTANT:
 * - Does NOT assume an endpoint URL, SDK, authentication header format, or request/response schema.
 * - Those details will be populated only after the 4 PM technical briefing and 6 PM API access.
 * - Never silently falls back to fixture vectors or any other AI model.
 */
export class Param2EmbeddingProvider implements EmbeddingProvider {
  public readonly providerId = 'bharatgen-param2';
  public readonly isTestFixture = false;
  private readonly config: Param2ProviderConfig;

  constructor(config: Param2ProviderConfig = {}) {
    this.config = {
      apiUrl: config.apiUrl?.trim() || undefined,
      apiKey: config.apiKey?.trim() || undefined,
      modelId: config.modelId?.trim() || undefined,
      timeoutMs: config.timeoutMs ?? 15000
    };
  }

  public isConfigured(): boolean {
    return Boolean(this.config.apiUrl && this.config.apiKey);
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
        'Param 2 Embedding API is not configured. Awaiting official endpoint, authentication format, and schema from the 4 PM briefing / 6 PM API release.'
      );
    }

    // Even if env vars are set early, the official request/response adapter is
    // intentionally unimplemented until the official API schema is confirmed.
    throw new EmbeddingProviderError(
      'PROVIDER_NOT_CONFIGURED',
      this.providerId,
      'Param 2 Embedding API adapter is pending official schema verification from the 4 PM briefing.'
    );
  }
}
