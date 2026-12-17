import { ComplaintEmbedding } from '../embeddings/types.js';

export interface CandidateCluster {
  cluster_id: string;
  member_ids: string[];
  centroid?: number[];
}

export interface ClusteringOptions {
  k?: number;
  maxIterations?: number;
}

export interface ClusteringStrategy {
  readonly algorithmId: string;
  /**
   * PENDING CONFIRMATION AT 4 PM BRIEFING:
   * Classical clustering algorithms (such as K-means) must be confirmed as
   * permitted under the Param 2-only rule. Keep this flag/note explicit.
   */
  readonly requiresBriefingConfirmation: boolean;
  cluster(
    embeddings: ComplaintEmbedding[],
    options?: ClusteringOptions
  ): CandidateCluster[];
}

export interface SimilarityPair {
  complaint_id_a: string;
  complaint_id_b: string;
  similarity: number;
  cluster_id: string;
}

export interface MemberSimilarity {
  complaint_id: string;
  similarity_to_representative: number;
}

export interface DuplicateGroup {
  group_id: string;
  representative_complaint_id: string;
  representative_centrality_score: number;
  complaint_count: number;
  affected_user_count: number;
  member_complaint_ids: string[];
  member_similarities: MemberSimilarity[];
  pairwise_similarities: SimilarityPair[];
}
