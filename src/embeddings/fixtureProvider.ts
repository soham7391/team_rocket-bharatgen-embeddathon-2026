import {
  ComplaintEmbedding,
  EmbeddingBatchResult,
  EmbeddingInputItem,
  EmbeddingProvider,
  EmbeddingProviderError,
  validateEmbeddingVectors
} from './types.js';

/**
 * TEST-ONLY fixture embedding provider.
 *
 * Supplies explicitly constructed vectors to validate similarity computation,
 * clustering mechanics, duplicate grouping, and representative selection.
 *
 * IMPORTANT:
 * - Fixture vectors are NOT Param 2 embeddings.
 * - Must NEVER be used to report semantic accuracy or model evaluation results.
 */
export class FixtureEmbeddingProvider implements EmbeddingProvider {
  public readonly providerId = 'test-fixture-only';
  public readonly isTestFixture = true;
  private readonly vectorByComplaintId: ReadonlyMap<string, number[]>;

  constructor(vectors: Record<string, number[]>) {
    this.vectorByComplaintId = new Map(Object.entries(vectors));
  }

  public isConfigured(): boolean {
    return true;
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

    const vectors: number[][] = items.map((item) => {
      const vec = this.vectorByComplaintId.get(item.complaint_id);
      if (!vec) {
        throw new EmbeddingProviderError(
          'INVALID_RESPONSE',
          this.providerId,
          `No test fixture vector defined for complaint_id="${item.complaint_id}".`
        );
      }
      return [...vec];
    });

    const validated = validateEmbeddingVectors(this.providerId, items, vectors);
    return {
      provider_id: this.providerId,
      is_test_fixture: true,
      dimension: validated.dimension,
      embeddings: validated.embeddings
    };
  }
}
