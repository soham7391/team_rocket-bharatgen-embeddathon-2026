import { SimilarityPair } from './types.js';

export interface RawDuplicateGroup {
  group_id: string;
  member_complaint_ids: string[];
  pairwise_similarities: SimilarityPair[];
}

/**
 * Groups duplicate complaints via connected components (Union-Find) over
 * thresholded duplicate pairs. Singletons (complaints with no duplicates) are
 * returned separately as ungrouped complaint IDs.
 */
export function formDuplicateGroups(
  allComplaintIds: string[],
  duplicatePairs: SimilarityPair[]
): {
  groups: RawDuplicateGroup[];
  singleton_ids: string[];
} {
  const parent = new Map<string, string>();
  for (const id of allComplaintIds) {
    parent.set(id, id);
  }

  function find(x: string): string {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let curr = x;
    while (curr !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  function union(a: string, b: string): void {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      // Deterministic root choice
      if (rootA < rootB) {
        parent.set(rootB, rootA);
      } else {
        parent.set(rootA, rootB);
      }
    }
  }

  for (const pair of duplicatePairs) {
    if (parent.has(pair.complaint_id_a) && parent.has(pair.complaint_id_b)) {
      union(pair.complaint_id_a, pair.complaint_id_b);
    }
  }

  const componentMembers = new Map<string, string[]>();
  for (const id of allComplaintIds) {
    const root = find(id);
    const list = componentMembers.get(root) ?? [];
    list.push(id);
    componentMembers.set(root, list);
  }

  const groups: RawDuplicateGroup[] = [];
  const singletonIds: string[] = [];

  const sortedComponents = Array.from(componentMembers.values())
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
