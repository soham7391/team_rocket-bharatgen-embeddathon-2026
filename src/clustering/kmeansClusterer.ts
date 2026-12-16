import { ComplaintEmbedding } from '../embeddings/types.js';
import { cosineSimilarity, l2Normalize } from '../similarity/cosineSimilarity.js';
import { CandidateCluster, ClusteringOptions, ClusteringStrategy } from './types.js';

/**
 * PENDING CONFIRMATION AT 4 PM BRIEFING:
 * Whether classical K-means candidate clustering is explicitly permitted under
 * the Param 2-only rule. This implementation is modular and can be swapped out
 * for PassthroughSingleClusterer without changing downstream deduplication.
 *
 * Uses spherical K-means (L2-normalized vectors + cosine similarity) with
 * deterministic furthest-first initialization for reproducible candidate clusters.
 */
export class KMeansClusterer implements ClusteringStrategy {
  public readonly algorithmId = 'spherical-kmeans';
  public readonly requiresBriefingConfirmation = true;

  public cluster(
    embeddings: ComplaintEmbedding[],
    options: ClusteringOptions = {}
  ): CandidateCluster[] {
    if (embeddings.length === 0) {
      return [];
    }

    const n = embeddings.length;
    const dim = embeddings[0].dimension;
    for (const emb of embeddings) {
      if (emb.dimension !== dim) {
        throw new Error(
          `Dimension mismatch in KMeansClusterer: expected ${dim}, got ${emb.dimension} for ${emb.complaint_id}.`
        );
      }
    }

    const defaultK = Math.max(1, Math.min(n, Math.round(Math.sqrt(n))));
    const k = Math.max(1, Math.min(n, options.k ?? defaultK));
    const maxIterations = options.maxIterations ?? 25;

    if (k === 1 || n === 1) {
      return [
        {
          cluster_id: 'CLU-001',
          member_ids: embeddings.map((e) => e.complaint_id)
        }
      ];
    }

    const normalized = embeddings.map((e) => l2Normalize(e.vector));

    // Deterministic furthest-point initialization (max-min cosine distance)
    const centroids: number[][] = [normalized[0]];
    while (centroids.length < k) {
      let bestIdx = 0;
      let lowestMaxSim = Infinity;

      for (let i = 0; i < n; i++) {
        let maxSimToChosen = -Infinity;
        for (const c of centroids) {
          const sim = cosineSimilarity(normalized[i], c);
          if (sim > maxSimToChosen) {
            maxSimToChosen = sim;
          }
        }
        if (maxSimToChosen < lowestMaxSim) {
          lowestMaxSim = maxSimToChosen;
          bestIdx = i;
        }
      }
      centroids.push(normalized[bestIdx]);
    }

    let assignments = new Array<number>(n).fill(0);

    for (let iter = 0; iter < maxIterations; iter++) {
      let changed = false;

      // Assignment step
      for (let i = 0; i < n; i++) {
        let bestCluster = 0;
        let bestSim = -Infinity;
        for (let c = 0; c < k; c++) {
          const sim = cosineSimilarity(normalized[i], centroids[c]);
          if (sim > bestSim) {
            bestSim = sim;
            bestCluster = c;
          }
        }
        if (assignments[i] !== bestCluster) {
          assignments[i] = bestCluster;
          changed = true;
        }
      }

      if (!changed && iter > 0) {
        break;
      }

      // Update step
      const sums: number[][] = Array.from({ length: k }, () =>
        new Array<number>(dim).fill(0)
      );
      const counts = new Array<number>(k).fill(0);

      for (let i = 0; i < n; i++) {
        const c = assignments[i];
        counts[c]++;
        for (let d = 0; d < dim; d++) {
          sums[c][d] += normalized[i][d];
        }
      }

      for (let c = 0; c < k; c++) {
        if (counts[c] > 0) {
          centroids[c] = l2Normalize(sums[c]);
        }
      }
    }

    const clusterMap = new Map<number, string[]>();
    for (let i = 0; i < n; i++) {
      const c = assignments[i];
      const list = clusterMap.get(c) ?? [];
      list.push(embeddings[i].complaint_id);
      clusterMap.set(c, list);
    }

    const clusters: CandidateCluster[] = [];
    let clusterCounter = 1;
    for (const [cIdx, memberIds] of clusterMap.entries()) {
      clusters.push({
        cluster_id: `CLU-${String(clusterCounter++).padStart(3, '0')}`,
        member_ids: memberIds,
        centroid: centroids[cIdx]
      });
    }

    return clusters;
  }
}

/**
 * Fallback clustering strategy that places all complaints in a single candidate
 * cluster for direct pairwise cosine similarity comparison. Requires no
 * iterative clustering algorithm.
 */
export class PassthroughSingleClusterer implements ClusteringStrategy {
  public readonly algorithmId = 'single-cluster-all-pairs';
  public readonly requiresBriefingConfirmation = false;

  public cluster(embeddings: ComplaintEmbedding[]): CandidateCluster[] {
    if (embeddings.length === 0) {
      return [];
    }
    return [
      {
        cluster_id: 'CLU-001',
        member_ids: embeddings.map((e) => e.complaint_id)
      }
    ];
  }
}
