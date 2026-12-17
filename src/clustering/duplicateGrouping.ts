import { SimilarityPair } from './types.js';

export interface RawDuplicateGroup {
  group_id: string;
  member_complaint_ids: string[];
  pairwise_similarities: SimilarityPair[];
}

export interface DuplicateGroupingOptions {
  /**
   * Full set of within-cluster pairwise similarities. When provided together
   * with `similarityThreshold`, grouping enforces complete-linkage cohesion so
   * transitive chaining (A~B, B~C, A!~C) does not merge unrelated complaints.
   */
  allPairs?: SimilarityPair[];
  similarityThreshold?: number;
}

function makePairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

/**
 * Groups duplicate complaints over thresholded duplicate pairs.
 *
 * When `allPairs` and `similarityThreshold` are supplied, uses deterministic
 * complete-linkage agglomerative grouping (descending similarity order) so
 * every pair inside a formed group meets `similarityThreshold`, preventing
 * misleading transitive chaining (A~B, B~C, A!~C).
 */
export function formDuplicateGroups(
  allComplaintIds: string[],
  duplicatePairs: SimilarityPair[],
  options: DuplicateGroupingOptions = {}
): {
  groups: RawDuplicateGroup[];
  singleton_ids: string[];
} {
  const validIds = new Set(allComplaintIds);
  const pairScoreMap = new Map<string, number>();

  if (options.allPairs) {
    for (const p of options.allPairs) {
      pairScoreMap.set(makePairKey(p.complaint_id_a, p.complaint_id_b), p.similarity);
    }
  } else {
    for (const p of duplicatePairs) {
      pairScoreMap.set(makePairKey(p.complaint_id_a, p.complaint_id_b), p.similarity);
    }
  }

  const useCompleteLinkage =
    Array.isArray(options.allPairs) &&
    typeof options.similarityThreshold === 'number';
  const threshold = options.similarityThreshold ?? 0;

  // Map each complaint_id to its current component's member list
  const componentOf = new Map<string, string[]>();
  for (const id of allComplaintIds) {
    componentOf.set(id, [id]);
  }

  // Sort candidate edges by descending similarity, then deterministic ID order
  const sortedEdges = [...duplicatePairs]
    .filter((p) => validIds.has(p.complaint_id_a) && validIds.has(p.complaint_id_b))
    .sort((a, b) => {
      if (b.similarity !== a.similarity) {
        return b.similarity - a.similarity;
      }
      const keyA = makePairKey(a.complaint_id_a, a.complaint_id_b);
      const keyB = makePairKey(b.complaint_id_a, b.complaint_id_b);
      return keyA.localeCompare(keyB);
    });

  for (const edge of sortedEdges) {
    const compA = componentOf.get(edge.complaint_id_a);
    const compB = componentOf.get(edge.complaint_id_b);
    if (!compA || !compB || compA === compB) {
      continue;
    }

    if (useCompleteLinkage) {
      let allCrossPairsMeetThreshold = true;
      for (const memberA of compA) {
        for (const memberB of compB) {
          const sim = pairScoreMap.get(makePairKey(memberA, memberB));
          if (sim === undefined || sim < threshold) {
            allCrossPairsMeetThreshold = false;
            break;
          }
        }
        if (!allCrossPairsMeetThreshold) {
          break;
        }
      }
      if (!allCrossPairsMeetThreshold) {
        continue;
      }
    }

    const merged = [...compA, ...compB];
    for (const id of merged) {
      componentOf.set(id, merged);
    }
  }

  const uniqueComponents = new Set<string[]>(componentOf.values());
  const groups: RawDuplicateGroup[] = [];
  const singletonIds: string[] = [];

  const sortedComponents = Array.from(uniqueComponents)
    .map((members) => [...members].sort())
    .sort((a, b) => a[0].localeCompare(b[0]));

  let groupCounter = 1;
  for (const members of sortedComponents) {
    if (members.length < 2) {
      singletonIds.push(members[0]);
      continue;
    }

    const memberSet = new Set(members);
    const groupPairs = duplicatePairs.filter(
      (p) => memberSet.has(p.complaint_id_a) && memberSet.has(p.complaint_id_b)
    );

    groups.push({
      group_id: `DUP-${String(groupCounter++).padStart(3, '0')}`,
      member_complaint_ids: members,
      pairwise_similarities: groupPairs
    });
  }

  return {
    groups,
    singleton_ids: singletonIds
  };
}
