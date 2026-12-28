export type EntityMention = {
  mentionId: string;
  name: string;
  dob?: string;
  city?: string;
  verifiedIdentifier?: string;
  identifierKind?: string;
  locationWindow?: { startMs: number; endMs: number; place: string };
};

export type FieldWeight = {
  field: string;
  similarity: number;
  log2Weight: number;
};

export type CandidateLink = {
  aId: string;
  bId: string;
  totalLog2Weight: number;
  posteriorProbability: number;
  classification: 'exact_identity' | 'candidate_link' | 'non_match' | 'must_not_link';
  requiresHumanApproval: boolean;
  mustNotLinkReasons: string[];
  fieldWeights: FieldWeight[];
};

export type LinkageCluster = {
  clusterId: string;
  memberIds: string[];
  mustNotLinkViolations: number;
};

function jaroSimilarity(a: ReadonlyArray<string>, b: ReadonlyArray<string>): number {
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === lenB && a.every((ch, idx) => ch === b[idx])) {
    return 1;
  }
  if (lenA === 0 || lenB === 0) {
    return 0;
  }
  const matchWindow = Math.max(Math.floor(Math.max(lenA, lenB) / 2) - 1, 0);
  const aMatched = new Array<boolean>(lenA).fill(false);
  const bMatched = new Array<boolean>(lenB).fill(false);

  let matches = 0;
  for (let i = 0; i < lenA; i += 1) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, lenB);
    for (let j = start; j < end; j += 1) {
      if (bMatched[j] || a[i] !== b[j]) {
        continue;
      }
      aMatched[i] = true;
      bMatched[j] = true;
      matches += 1;
      break;
    }
  }

  if (matches === 0) {
    return 0;
  }

  let t = 0;
  let k = 0;
  for (let i = 0; i < lenA; i += 1) {
    if (!aMatched[i]) {
      continue;
    }
    while (k < lenB && !bMatched[k]) {
      k += 1;
    }
    if (a[i] !== b[k]) {
      t += 1;
    }
    k += 1;
  }

  return (matches / lenA + matches / lenB + (matches - t / 2) / matches) / 3;
}

export function jaroWinklerSimilarity(a: string, b: string): number {
  const s1 = Array.from(a.trim().toLowerCase());
  const s2 = Array.from(b.trim().toLowerCase());
  const jaro = jaroSimilarity(s1, s2);
  let prefix = 0;
  const maxPrefix = Math.min(4, s1.length, s2.length);
  for (let i = 0; i < maxPrefix; i += 1) {
    if (s1[i] === s2[i]) {
      prefix += 1;
    } else {
      break;
    }
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

function asciiFold(value: string): string {
  return value.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

function normalizeOcrString(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1l]/g, 'i')
    .replace(/5/g, 's')
    .replace(/8/g, 'b')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ocrNormalizedSimilarity(a: string, b: string): number {
  const normA = normalizeOcrString(a);
  const normB = normalizeOcrString(b);
  if (normA.length === 0 || normB.length === 0) {
    return 0;
  }
  return jaroWinklerSimilarity(normA, normB);
}

function nonEmptyTrimmed(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function checkMustNotLink(a: EntityMention, b: EntityMention): string[] {
  const reasons: string[] = [];

  const idA = nonEmptyTrimmed(a.verifiedIdentifier);
  const idB = nonEmptyTrimmed(b.verifiedIdentifier);
  const kindA = nonEmptyTrimmed(a.identifierKind);
  const kindB = nonEmptyTrimmed(b.identifierKind);
  if (
    idA !== undefined &&
    idB !== undefined &&
    kindA !== undefined &&
    kindB !== undefined &&
    kindA === kindB &&
    asciiFold(idA) !== asciiFold(idB)
  ) {
    reasons.push(`distinct_verified_id:${kindA}`);
  }

  if (
    a.dob !== undefined &&
    b.dob !== undefined &&
    a.dob.trim().length > 0 &&
    b.dob.trim().length > 0 &&
    a.dob.trim() !== b.dob.trim()
  ) {
    reasons.push('distinct_dob');
  }

  if (a.locationWindow !== undefined && b.locationWindow !== undefined) {
    const overlaps =
      a.locationWindow.startMs < b.locationWindow.endMs &&
      b.locationWindow.startMs < a.locationWindow.endMs;
    const placeA = a.locationWindow.place.trim().toLowerCase();
    const placeB = b.locationWindow.place.trim().toLowerCase();
    if (overlaps && placeA.length > 0 && placeB.length > 0 && placeA !== placeB) {
      reasons.push('impossible_simultaneous_location');
    }
  }

  return reasons;
}

export function scoreEntityPair(a: EntityMention, b: EntityMention): CandidateLink {
  const mustNotLinkReasons = checkMustNotLink(a, b);
  const fieldWeights: FieldWeight[] = [];

  const idA = nonEmptyTrimmed(a.verifiedIdentifier);
  const idB = nonEmptyTrimmed(b.verifiedIdentifier);
  const kindA = nonEmptyTrimmed(a.identifierKind);
  const kindB = nonEmptyTrimmed(b.identifierKind);
  const exactIdMatch =
    idA !== undefined &&
    idB !== undefined &&
    kindA !== undefined &&
    kindB !== undefined &&
    kindA === kindB &&
    asciiFold(idA) === asciiFold(idB);

  if (idA !== undefined && idB !== undefined) {
    fieldWeights.push({
      field: 'identifier',
      similarity: exactIdMatch ? 1 : 0,
      log2Weight: exactIdMatch ? 10 : -8,
    });
  }

  const nameSim = ocrNormalizedSimilarity(a.name, b.name);
  let nameWeight = -4.5;
  if (nameSim >= 0.96) {
    nameWeight = 5.0;
  } else if (nameSim >= 0.88) {
    nameWeight = 3.0;
  } else if (nameSim >= 0.78) {
    nameWeight = 0.5;
  }
  fieldWeights.push({ field: 'name', similarity: nameSim, log2Weight: nameWeight });

  if (
    a.dob !== undefined &&
    b.dob !== undefined &&
    a.dob.trim().length > 0 &&
    b.dob.trim().length > 0
  ) {
    const sameDob = a.dob.trim() === b.dob.trim();
    fieldWeights.push({
      field: 'dob',
      similarity: sameDob ? 1 : 0,
      log2Weight: sameDob ? 6.0 : -7.0,
    });
  }

  if (
    a.city !== undefined &&
    b.city !== undefined &&
    a.city.trim().length > 0 &&
    b.city.trim().length > 0
  ) {
    const citySim = ocrNormalizedSimilarity(a.city, b.city);
    fieldWeights.push({
      field: 'city',
      similarity: citySim,
      log2Weight: citySim >= 0.9 ? 1.5 : -1.5,
    });
  }

  const totalLog2Weight = fieldWeights.reduce((sum, entry) => sum + entry.log2Weight, 0);
  const posteriorProbability = 1 / (1 + 2 ** -totalLog2Weight);

  if (mustNotLinkReasons.length > 0) {
    return {
      aId: a.mentionId,
      bId: b.mentionId,
      totalLog2Weight,
      posteriorProbability,
      classification: 'must_not_link',
      requiresHumanApproval: true,
      mustNotLinkReasons,
      fieldWeights,
    };
  }

  if (exactIdMatch) {
    return {
      aId: a.mentionId,
      bId: b.mentionId,
      totalLog2Weight,
      posteriorProbability,
      classification: 'exact_identity',
      requiresHumanApproval: false,
      mustNotLinkReasons: [],
      fieldWeights,
    };
  }

  if (totalLog2Weight >= 4.0) {
    return {
      aId: a.mentionId,
      bId: b.mentionId,
      totalLog2Weight,
      posteriorProbability,
      classification: 'candidate_link',
      requiresHumanApproval: true,
      mustNotLinkReasons: [],
      fieldWeights,
    };
  }

  return {
    aId: a.mentionId,
    bId: b.mentionId,
    totalLog2Weight,
    posteriorProbability,
    classification: 'non_match',
    requiresHumanApproval: false,
    mustNotLinkReasons: [],
    fieldWeights,
  };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function buildLinkLookup(links: ReadonlyArray<CandidateLink>): Map<string, CandidateLink> {
  const map = new Map<string, CandidateLink>();
  for (const link of links) {
    map.set(pairKey(link.aId, link.bId), link);
  }
  return map;
}

function countViolations(
  members: ReadonlyArray<string>,
  lookup: ReadonlyMap<string, CandidateLink>,
): number {
  let violations = 0;
  for (let i = 0; i < members.length; i += 1) {
    for (let j = i + 1; j < members.length; j += 1) {
      const a = members[i];
      const b = members[j];
      if (a === undefined || b === undefined) {
        continue;
      }
      const link = lookup.get(pairKey(a, b));
      if (link && link.classification === 'must_not_link') {
        violations += 1;
      }
    }
  }
  return violations;
}

export function clusterTransitiveClosure(
  mentions: ReadonlyArray<EntityMention>,
  links: ReadonlyArray<CandidateLink>,
  minLog2Weight: number,
): LinkageCluster[] {
  const parent = new Map<string, string>();
  for (const mention of mentions) {
    parent.set(mention.mentionId, mention.mentionId);
  }

  const find = (x: string): string => {
    let curr = x;
    while ((parent.get(curr) ?? curr) !== curr) {
      curr = parent.get(curr) ?? curr;
    }
    return curr;
  };

  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) {
        parent.set(rb, ra);
      } else {
        parent.set(ra, rb);
      }
    }
  };

  for (const link of links) {
    if (link.totalLog2Weight >= minLog2Weight && parent.has(link.aId) && parent.has(link.bId)) {
      union(link.aId, link.bId);
    }
  }

  const groups = new Map<string, string[]>();
  for (const mention of mentions) {
    const root = find(mention.mentionId);
    const list = groups.get(root);
    if (list) {
      list.push(mention.mentionId);
    } else {
      groups.set(root, [mention.mentionId]);
    }
  }

  const lookup = buildLinkLookup(links);
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([root, memberIds]) => {
      const sortedMembers = [...memberIds].sort();
      return {
        clusterId: `tc-${root}`,
        memberIds: sortedMembers,
        mustNotLinkViolations: countViolations(sortedMembers, lookup),
      };
    });
}

export function clusterCorrelationSafe(
  mentions: ReadonlyArray<EntityMention>,
  links: ReadonlyArray<CandidateLink>,
  minLog2Weight: number,
): LinkageCluster[] {
  const clusterOf = new Map<string, number>();
  const clusters: string[][] = [];

  for (let i = 0; i < mentions.length; i += 1) {
    const mention = mentions[i];
    if (mention === undefined) {
      continue;
    }
    clusterOf.set(mention.mentionId, i);
    clusters.push([mention.mentionId]);
  }

  const lookup = buildLinkLookup(links);
  const sortedLinks = [...links]
    .filter(
      (link) =>
        link.classification !== 'must_not_link' &&
        link.totalLog2Weight >= minLog2Weight &&
        clusterOf.has(link.aId) &&
        clusterOf.has(link.bId),
    )
    .sort((a, b) => {
      if (b.totalLog2Weight !== a.totalLog2Weight) {
        return b.totalLog2Weight - a.totalLog2Weight;
      }
      return pairKey(a.aId, a.bId).localeCompare(pairKey(b.aId, b.bId));
    });

  for (const link of sortedLinks) {
    const idxA = clusterOf.get(link.aId);
    const idxB = clusterOf.get(link.bId);
    if (idxA === undefined || idxB === undefined || idxA === idxB) {
      continue;
    }
    const membersA = clusters[idxA];
    const membersB = clusters[idxB];
    if (!membersA || !membersB || membersA.length === 0 || membersB.length === 0) {
      continue;
    }

    let blocked = false;
    let crossWeight = 0;
    for (const mA of membersA) {
      for (const mB of membersB) {
        const edge = lookup.get(pairKey(mA, mB));
        if (!edge) {
          continue;
        }
        if (edge.classification === 'must_not_link') {
          blocked = true;
          break;
        }
        crossWeight += edge.totalLog2Weight;
      }
      if (blocked) {
        break;
      }
    }

    if (blocked || crossWeight < 0) {
      continue;
    }

    const targetIdx = idxA < idxB ? idxA : idxB;
    const sourceIdx = idxA < idxB ? idxB : idxA;
    const target = clusters[targetIdx];
    const source = clusters[sourceIdx];
    if (!target || !source) {
      continue;
    }
    for (const m of source) {
      target.push(m);
      clusterOf.set(m, targetIdx);
    }
    clusters[sourceIdx] = [];
  }

  return clusters
    .filter((members) => members.length > 0)
    .map((members) => {
      const sortedMembers = [...members].sort();
      return {
        clusterId: `cc-${sortedMembers[0] ?? 'empty'}`,
        memberIds: sortedMembers,
        mustNotLinkViolations: countViolations(sortedMembers, lookup),
      };
    })
    .sort((a, b) => a.clusterId.localeCompare(b.clusterId));
}
