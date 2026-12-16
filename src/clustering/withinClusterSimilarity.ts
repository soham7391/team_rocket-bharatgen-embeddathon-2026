import { ComplaintEmbedding } from '../embeddings/types.js';
import { cosineSimilarity } from '../similarity/cosineSimilarity.js';
import { CandidateCluster, SimilarityPair } from './types.js';

export interface WithinClusterComparisonResult {
  all_pairs: SimilarityPair[];
  duplicate_pairs: SimilarityPair[];
}

/**
 * Computes pairwise cosine similarity among complaints within each candidate
 * cluster and filters pairs meeting or exceeding the configured threshold.
 */
export function compareWithinClusters(
  embeddings: ComplaintEmbedding[],
  clusters: CandidateCluster[],
  similarityThreshold: number
): WithinClusterComparisonResult {
  const embeddingMap = new Map<string, ComplaintEmbedding>();
  for (const emb of embeddings) {
    embeddingMap.set(emb.complaint_id, emb);
  }

  const allPairs: SimilarityPair[] = [];
  const duplicatePairs: SimilarityPair[] = [];

  for (const cluster of clusters) {
    const members = cluster.member_ids;
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const idA = members[i];
        const idB = members[j];
        const embA = embeddingMap.get(idA);
        const embB = embeddingMap.get(idB);
        if (!embA || !embB) {
          throw new Error(
            `Missing embedding for cluster member: ${!embA ? idA : idB}`
          );
        }

        const sim = cosineSimilarity(embA.vector, embB.vector);
        const pair: SimilarityPair = {
          complaint_id_a: idA,
          complaint_id_b: idB,
          similarity: sim,
          cluster_id: cluster.cluster_id
        };
        allPairs.push(pair);
        if (sim >= similarityThreshold) {
          duplicatePairs.push(pair);
        }
      }
    }
  }

  return {
    all_pairs: allPairs,
    duplicate_pairs: duplicatePairs
  };
}
