import { EmbeddingProvider, EmbeddingProviderError } from '../embeddings/types.js';
import { toPipelineComplaints } from '../ingestion/complaintValidator.js';
import {
  applyNormalizationToComplaints,
  IndicNormalizationConfig
} from '../preprocessing/indicNormalizer.js';
import { ComplaintRecord, PipelineComplaint } from '../types/complaint.js';
import { formDuplicateGroups } from './duplicateGrouping.js';
import { KMeansClusterer } from './kmeansClusterer.js';
import { attachRepresentatives } from './representativeSelection.js';
import {
  CandidateCluster,
  ClusteringOptions,
  ClusteringStrategy,
  DuplicateGroup,
  SimilarityPair
} from './types.js';
import { compareWithinClusters } from './withinClusterSimilarity.js';

export interface DeduplicationPipelineOptions {
  embeddingProvider: EmbeddingProvider;
  clusteringStrategy?: ClusteringStrategy;
  clusteringOptions?: ClusteringOptions;
  normalizationConfig?: IndicNormalizationConfig;
  similarityThreshold: number;
  /**
   * Safety guard: must remain false in production/evaluation so test fixture
   * embeddings can never be mistaken for real Param 2 output.
   */
  allowTestFixture?: boolean;
}

export interface DeduplicationPipelineResult {
  provider_id: string;
  is_test_fixture: boolean;
  clustering_algorithm: string;
  clustering_requires_briefing_confirmation: boolean;
  normalization_enabled: boolean;
  similarity_threshold: number;
  complaints_processed: number;
  candidate_clusters: CandidateCluster[];
  duplicate_pairs: SimilarityPair[];
  duplicate_groups: DuplicateGroup[];
  singleton_complaint_ids: string[];
  processed_complaints: PipelineComplaint[];
}

export async function runDeduplicationPipeline(
  records: ComplaintRecord[],
  options: DeduplicationPipelineOptions
): Promise<DeduplicationPipelineResult> {
  const {
    embeddingProvider,
    clusteringStrategy = new KMeansClusterer(),
    clusteringOptions,
    normalizationConfig = { enabled: true },
    similarityThreshold,
    allowTestFixture = false
  } = options;

  if (embeddingProvider.isTestFixture && !allowTestFixture) {
    throw new EmbeddingProviderError(
      'PROVIDER_NOT_CONFIGURED',
      embeddingProvider.providerId,
      'Test fixture embedding provider is blocked outside explicit unit tests.'
    );
  }

  // Strip ground-truth evaluation labels before any processing
  const sanitized = toPipelineComplaints(records);

  // Populate normalized_text without overwriting original text
  const processedComplaints = applyNormalizationToComplaints(
    sanitized,
    normalizationConfig
  );

  const embeddingInputs = processedComplaints.map((c) => ({
    complaint_id: c.complaint_id,
    text: normalizationConfig.enabled ? (c.normalized_text ?? c.text) : c.text
  }));

  const batchResult = await embeddingProvider.embedBatch(embeddingInputs);

  const clusters = clusteringStrategy.cluster(
    batchResult.embeddings,
    clusteringOptions
  );

  const comparison = compareWithinClusters(
    batchResult.embeddings,
    clusters,
    similarityThreshold
  );

  const { groups: rawGroups, singleton_ids } = formDuplicateGroups(
    processedComplaints.map((c) => c.complaint_id),
    comparison.duplicate_pairs,
    {
      allPairs: comparison.all_pairs,
      similarityThreshold
    }
  );

  const duplicateGroups = attachRepresentatives(rawGroups, batchResult.embeddings);

  return {
    provider_id: batchResult.provider_id,
    is_test_fixture: batchResult.is_test_fixture,
    clustering_algorithm: clusteringStrategy.algorithmId,
    clustering_requires_briefing_confirmation:
      clusteringStrategy.requiresBriefingConfirmation,
    normalization_enabled: normalizationConfig.enabled,
    similarity_threshold: similarityThreshold,
    complaints_processed: processedComplaints.length,
    candidate_clusters: clusters,
    duplicate_pairs: comparison.duplicate_pairs,
    duplicate_groups: duplicateGroups,
    singleton_complaint_ids: singleton_ids,
    processed_complaints: processedComplaints
  };
}
