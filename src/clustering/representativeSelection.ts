import { ComplaintEmbedding } from '../embeddings/types.js';
import { cosineSimilarity } from '../similarity/cosineSimilarity.js';
import { RawDuplicateGroup } from './duplicateGrouping.js';
import { DuplicateGroup } from './types.js';

export interface RepresentativeSelectionResult {
  representative_complaint_id: string;
  centrality_score: number;
}

/**
 * Selects the representative complaint for a duplicate group using mean
 * pairwise cosine similarity (centrality) to all other members of the group.
 *
 * Note: We intentionally call this the "representative complaint" (not
 * "original" or "first" complaint) because submission order is not a reliable
 * indicator of canonical phrasing.
 */
export function selectRepresentativeComplaint(
  memberIds: string[],
  embeddingMap: ReadonlyMap<string, ComplaintEmbedding>
): RepresentativeSelectionResult {
  if (memberIds.length === 0) {
    throw new Error('Cannot select a representative from an empty group.');
  }

  if (memberIds.length === 1) {
    return {
      representative_complaint_id: memberIds[0],
      centrality_score: 1
    };
  }

  const sortedIds = [...memberIds].sort();
  let bestId = sortedIds[0];
  let bestMeanSim = -Infinity;

  for (const candidateId of sortedIds) {
    const candidateEmb = embeddingMap.get(candidateId);
    if (!candidateEmb) {
      throw new Error(`Missing embedding for member "${candidateId}".`);
    }

    let sumSim = 0;
    let count = 0;
    for (const otherId of sortedIds) {
      if (otherId === candidateId) continue;
      const otherEmb = embeddingMap.get(otherId);
      if (!otherEmb) {
        throw new Error(`Missing embedding for member "${otherId}".`);
      }
      sumSim += cosineSimilarity(candidateEmb.vector, otherEmb.vector);
      count++;
    }

    const meanSim = count > 0 ? sumSim / count : 1;
    if (meanSim > bestMeanSim + 1e-12) {
      bestMeanSim = meanSim;
      bestId = candidateId;
    }
  }

  return {
    representative_complaint_id: bestId,
    centrality_score: bestMeanSim
  };
}

export function attachRepresentatives(
  rawGroups: RawDuplicateGroup[],
  embeddings: ComplaintEmbedding[]
): DuplicateGroup[] {
  const embeddingMap = new Map<string, ComplaintEmbedding>();
  for (const emb of embeddings) {
    embeddingMap.set(emb.complaint_id, emb);
  }

  return rawGroups.map((group) => {
    const rep = selectRepresentativeComplaint(group.member_complaint_ids, embeddingMap);
    return {
      group_id: group.group_id,
      representative_complaint_id: rep.representative_complaint_id,
      representative_centrality_score: rep.centrality_score,
      member_complaint_ids: group.member_complaint_ids,
      pairwise_similarities: group.pairwise_similarities
    };
  });
}
