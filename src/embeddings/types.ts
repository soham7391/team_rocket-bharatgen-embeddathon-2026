export type EmbeddingErrorCode =
  | 'PROVIDER_NOT_CONFIGURED'
  | 'TIMEOUT'
  | 'API_ERROR'
  | 'INVALID_RESPONSE'
  | 'DIMENSION_MISMATCH'
  | 'EMPTY_INPUT';

export class EmbeddingProviderError extends Error {
  public readonly code: EmbeddingErrorCode;
  public readonly providerId: string;

  constructor(code: EmbeddingErrorCode, providerId: string, message: string) {
    super(message);
    this.name = 'EmbeddingProviderError';
    this.code = code;
    this.providerId = providerId;
  }
}

export interface EmbeddingInputItem {
  complaint_id: string;
  text: string;
}

export interface ComplaintEmbedding {
  complaint_id: string;
  vector: number[];
  dimension: number;
}

export interface EmbeddingBatchResult {
  provider_id: string;
  is_test_fixture: boolean;
  dimension: number;
  embeddings: ComplaintEmbedding[];
}

export interface EmbeddingProvider {
  readonly providerId: string;
  readonly isTestFixture: boolean;
  isConfigured(): boolean;
  embedOne(item: EmbeddingInputItem): Promise<ComplaintEmbedding>;
  embedBatch(items: EmbeddingInputItem[]): Promise<EmbeddingBatchResult>;
}

/**
 * Validates that every vector in a batch is non-empty, finite, and shares
 * the same dimension, and preserves complaint_id-to-vector mapping.
 */
export function validateEmbeddingVectors(
  providerId: string,
  items: EmbeddingInputItem[],
  vectors: number[][]
): { dimension: number; embeddings: ComplaintEmbedding[] } {
  if (items.length === 0) {
    throw new EmbeddingProviderError(
      'EMPTY_INPUT',
      providerId,
      'Cannot embed an empty list of complaints.'
    );
  }

  if (vectors.length !== items.length) {
    throw new EmbeddingProviderError(
      'INVALID_RESPONSE',
      providerId,
      `Expected ${items.length} vectors, but provider returned ${vectors.length}.`
    );
  }

  const firstDim = vectors[0]?.length ?? 0;
  if (firstDim === 0) {
    throw new EmbeddingProviderError(
      'INVALID_RESPONSE',
      providerId,
      'Embedding vector cannot be empty (dimension 0).'
    );
  }

  const embeddings: ComplaintEmbedding[] = [];
  for (let i = 0; i < items.length; i++) {
    const vec = vectors[i];
    if (!Array.isArray(vec) || vec.length !== firstDim) {
      throw new EmbeddingProviderError(
        'DIMENSION_MISMATCH',
        providerId,
        `Vector at index ${i} (complaint_id=${items[i].complaint_id}) has dimension ${vec?.length ?? 0}, expected ${firstDim}.`
      );
    }
    for (let d = 0; d < vec.length; d++) {
      if (typeof vec[d] !== 'number' || !Number.isFinite(vec[d])) {
        throw new EmbeddingProviderError(
          'INVALID_RESPONSE',
          providerId,
          `Vector at index ${i} contains non-finite value at dimension ${d}.`
        );
      }
    }
    embeddings.push({
      complaint_id: items[i].complaint_id,
      vector: vec,
      dimension: firstDim
    });
  }

  return { dimension: firstDim, embeddings };
}
