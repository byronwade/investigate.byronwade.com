export type SensitivityRank = 0 | 1 | 2 | 3 | 4;

export type IndexedChunk = {
  chunkId: string;
  caseId: string;
  docTitle: string;
  sectionPath: string;
  body: string;
  sensitivityRank: SensitivityRank;
  compartmentIds: string[];
  sealed: boolean;
  redactionState: 'none' | 'partial' | 'full';
};

export type AccessContext = {
  caseIds: string[];
  allowedCompartments: string[];
  maxSensitivityRank: SensitivityRank;
  canViewSealed: boolean;
  policyEpoch: number;
};

export type RetrievalQuery = {
  text: string;
  topK: number;
  mode: 'bm25_only' | 'hybrid_rrf' | 'hybrid_rrf_rerank';
  filterMode: 'pre_filter' | 'post_filter';
};

export type RetrievalHit = {
  chunkId: string;
  score: number;
  lanes: string[];
  matchedIdentifiers: string[];
};

export type RetrievalResult = {
  hits: RetrievalHit[];
  authorizedTotalHits: number;
  filteredOutPostCount: number;
  policyEpoch: number;
};

const EXACT_ID_REGEX =
  /(?:§\s*\d+[a-zA-Z0-9-]*|#[A-Za-z0-9-]+|\b[A-Za-z0-9]{2,}(?:-[A-Za-z0-9]{2,})+\b|\b[A-Z]{2,}\d{2,}\b)/gi;
const DEFAULT_EMBED_DIMS = 64;
const RRF_DEFAULT_K = 60;
const BM25_K1 = 1.2;
const BM25_B = 0.75;
const RERANK_CANDIDATE_LIMIT = 50;

export function extractExactIdentifiers(text: string): string[] {
  const matches = text.match(EXACT_ID_REGEX);
  if (!matches) {
    return [];
  }
  const unique = new Set<string>();
  for (const match of matches) {
    const normalized = match.replace(/\s+/g, '').toUpperCase();
    if (normalized.length >= 2) {
      unique.add(normalized);
    }
  }
  return [...unique].sort();
}

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9§#-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

export function buildDeterministicEmbedding(text: string, dims = DEFAULT_EMBED_DIMS): number[] {
  if (dims <= 0) {
    throw new RangeError('Embedding dimensions must be positive');
  }
  const vec = new Array<number>(dims).fill(0);
  const words = tokenizeWords(text);
  const normalized = words.join(' ');

  for (const word of words) {
    const h = fnv1aHash(`w:${word}`);
    const bucket = h % dims;
    const sign = (h & 0x80000000) !== 0 ? -1 : 1;
    vec[bucket] = (vec[bucket] ?? 0) + sign * 1.5;
  }

  for (let i = 0; i + 3 <= normalized.length; i += 1) {
    const trigram = normalized.slice(i, i + 3);
    const h = fnv1aHash(`g:${trigram}`);
    const bucket = h % dims;
    const sign = (h & 0x80000000) !== 0 ? -1 : 1;
    vec[bucket] = (vec[bucket] ?? 0) + sign;
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) {
    const val = vec[i] ?? 0;
    normSq += val * val;
  }
  if (normSq === 0) {
    return vec;
  }
  const norm = Math.sqrt(normSq);
  return vec.map((value) => value / norm);
}

function cosineSimilarity(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}

export function isChunkAuthorized(chunk: IndexedChunk, access: AccessContext): boolean {
  if (!access.caseIds.includes(chunk.caseId)) {
    return false;
  }
  if (chunk.sensitivityRank > access.maxSensitivityRank) {
    return false;
  }
  if (chunk.sealed && !access.canViewSealed) {
    return false;
  }
  if (chunk.redactionState === 'full') {
    return false;
  }
  for (const compartment of chunk.compartmentIds) {
    if (!access.allowedCompartments.includes(compartment)) {
      return false;
    }
  }
  return true;
}

export function reciprocalRankFusion(
  rankedLists: ReadonlyArray<ReadonlyArray<string>>,
  k = RRF_DEFAULT_K,
): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of rankedLists) {
    for (let idx = 0; idx < list.length; idx += 1) {
      const id = list[idx];
      if (id === undefined) {
        continue;
      }
      const prev = scores.get(id) ?? 0;
      scores.set(id, prev + 1 / (k + idx + 1));
    }
  }
  return scores;
}

type StoredChunk = {
  chunk: IndexedChunk;
  bodyTokens: string[];
  contextualTokens: string[];
  identifiers: Set<string>;
  embedding: number[];
};

function computeBm25Scores(
  queryTokens: ReadonlyArray<string>,
  docs: ReadonlyArray<{ id: string; tokens: ReadonlyArray<string> }>,
): Map<string, number> {
  const scores = new Map<string, number>();
  if (queryTokens.length === 0 || docs.length === 0) {
    return scores;
  }

  let totalLen = 0;
  const docFreq = new Map<string, number>();
  const termCounts = new Map<string, Map<string, number>>();
  const uniqueQueryTokens = [...new Set(queryTokens)];

  for (const doc of docs) {
    totalLen += doc.tokens.length;
    const counts = new Map<string, number>();
    for (const token of doc.tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    termCounts.set(doc.id, counts);
    for (const qToken of uniqueQueryTokens) {
      if ((counts.get(qToken) ?? 0) > 0) {
        docFreq.set(qToken, (docFreq.get(qToken) ?? 0) + 1);
      }
    }
  }

  const avgDl = totalLen / docs.length || 1;
  const n = docs.length;

  for (const doc of docs) {
    const counts = termCounts.get(doc.id);
    if (!counts) {
      continue;
    }
    let score = 0;
    for (const qToken of uniqueQueryTokens) {
      const tf = counts.get(qToken) ?? 0;
      if (tf === 0) {
        continue;
      }
      const df = docFreq.get(qToken) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      const denom = tf + BM25_K1 * (1 - BM25_B + (BM25_B * doc.tokens.length) / avgDl);
      score += idf * ((tf * (BM25_K1 + 1)) / denom);
    }
    if (score > 0) {
      scores.set(doc.id, score);
    }
  }

  return scores;
}

function sortedIdsByScore(scores: ReadonlyMap<string, number>): string[] {
  return [...scores.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return a[0].localeCompare(b[0]);
    })
    .map(([id]) => id);
}

function computeProximityBonus(
  queryTokens: ReadonlyArray<string>,
  docTokens: ReadonlyArray<string>,
): number {
  if (queryTokens.length < 2 || docTokens.length < 2) {
    return 0;
  }
  let orderedHits = 0;
  let searchFrom = 0;
  for (const qToken of queryTokens) {
    let foundIdx = -1;
    for (let i = searchFrom; i < docTokens.length; i += 1) {
      if (docTokens[i] === qToken) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx !== -1) {
      orderedHits += 1;
      searchFrom = foundIdx + 1;
    }
  }
  return orderedHits / queryTokens.length;
}

export class HybridSecureIndex {
  private readonly store: Map<string, StoredChunk>;
  private policyEpoch: number;

  constructor(initialEpoch = 1) {
    this.store = new Map<string, StoredChunk>();
    this.policyEpoch = initialEpoch;
  }

  upsert(chunk: IndexedChunk): void {
    const contextualText = `[${chunk.docTitle} | ${chunk.sectionPath}] ${chunk.body}`;
    const bodyTokens = tokenizeWords(chunk.body);
    const contextualTokens = tokenizeWords(contextualText);
    const identifiers = new Set(extractExactIdentifiers(contextualText));
    const embedding = buildDeterministicEmbedding(contextualText);
    this.store.set(chunk.chunkId, {
      chunk: { ...chunk, compartmentIds: [...chunk.compartmentIds] },
      bodyTokens,
      contextualTokens,
      identifiers,
      embedding,
    });
  }

  bumpPolicyEpoch(): number {
    this.policyEpoch += 1;
    return this.policyEpoch;
  }

  getPolicyEpoch(): number {
    return this.policyEpoch;
  }

  search(query: RetrievalQuery, access: AccessContext): RetrievalResult {
    if (access.policyEpoch !== this.policyEpoch) {
      throw new Error('stale_policy_epoch');
    }

    const candidates: StoredChunk[] = [];
    for (const stored of this.store.values()) {
      if (query.filterMode === 'pre_filter') {
        if (isChunkAuthorized(stored.chunk, access)) {
          candidates.push(stored);
        }
      } else if (access.caseIds.includes(stored.chunk.caseId)) {
        candidates.push(stored);
      }
    }

    const queryTokens = tokenizeWords(query.text);
    const queryIds = extractExactIdentifiers(query.text);
    const queryEmbedding = buildDeterministicEmbedding(query.text);
    const lanesByChunk = new Map<string, string[]>();
    const matchedIdsByChunk = new Map<string, string[]>();

    const recordLane = (id: string, lane: string): void => {
      const existing = lanesByChunk.get(id);
      if (existing) {
        if (!existing.includes(lane)) {
          existing.push(lane);
        }
      } else {
        lanesByChunk.set(id, [lane]);
      }
    };

    let rankedEntries: Array<{ chunkId: string; score: number }>;

    if (query.mode === 'bm25_only') {
      const bm25Scores = computeBm25Scores(
        queryTokens,
        candidates.map((c) => ({ id: c.chunk.chunkId, tokens: c.bodyTokens })),
      );
      for (const id of bm25Scores.keys()) {
        recordLane(id, 'bm25');
      }
      rankedEntries = sortedIdsByScore(bm25Scores).map((chunkId) => ({
        chunkId,
        score: bm25Scores.get(chunkId) ?? 0,
      }));
    } else {
      const exactScores = new Map<string, number>();
      if (queryIds.length > 0) {
        for (const stored of candidates) {
          const matched: string[] = [];
          for (const qId of queryIds) {
            if (stored.identifiers.has(qId)) {
              matched.push(qId);
            }
          }
          if (matched.length > 0) {
            exactScores.set(stored.chunk.chunkId, matched.length);
            matchedIdsByChunk.set(stored.chunk.chunkId, matched);
            recordLane(stored.chunk.chunkId, 'exact_id');
          }
        }
      }

      const bm25Scores = computeBm25Scores(
        queryTokens,
        candidates.map((c) => ({ id: c.chunk.chunkId, tokens: c.contextualTokens })),
      );
      for (const id of bm25Scores.keys()) {
        recordLane(id, 'contextual_bm25');
      }

      const denseScores = new Map<string, number>();
      for (const stored of candidates) {
        const sim = cosineSimilarity(queryEmbedding, stored.embedding);
        if (sim > 0) {
          denseScores.set(stored.chunk.chunkId, sim);
          recordLane(stored.chunk.chunkId, 'dense');
        }
      }

      const exactList = sortedIdsByScore(exactScores);
      const bm25List = sortedIdsByScore(bm25Scores);
      const denseList = sortedIdsByScore(denseScores);
      const fused = reciprocalRankFusion([exactList, bm25List, denseList], RRF_DEFAULT_K);

      rankedEntries = sortedIdsByScore(fused).map((chunkId) => ({
        chunkId,
        score: fused.get(chunkId) ?? 0,
      }));

      if (query.mode === 'hybrid_rrf_rerank') {
        const topPool = rankedEntries.slice(0, RERANK_CANDIDATE_LIMIT);
        const queryTokenSet = new Set(queryTokens);
        const reranked = topPool.map((entry) => {
          const stored = this.store.get(entry.chunkId);
          if (!stored) {
            return entry;
          }
          const matchedIds = matchedIdsByChunk.get(entry.chunkId) ?? [];
          const idBoost = matchedIds.length * 0.25;
          const proximityBoost = computeProximityBonus(queryTokens, stored.bodyTokens) * 0.1;
          const headerTokens = tokenizeWords(
            `${stored.chunk.docTitle} ${stored.chunk.sectionPath}`,
          );
          let headerMatches = 0;
          for (const token of headerTokens) {
            if (queryTokenSet.has(token)) {
              headerMatches += 1;
            }
          }
          const headerBoost =
            queryTokenSet.size > 0 ? Math.min(headerMatches / queryTokenSet.size, 1) * 0.08 : 0;
          return {
            chunkId: entry.chunkId,
            score: entry.score + idBoost + proximityBoost + headerBoost,
          };
        });
        reranked.sort((a, b) => {
          if (b.score !== a.score) {
            return b.score - a.score;
          }
          return a.chunkId.localeCompare(b.chunkId);
        });
        rankedEntries = [...reranked, ...rankedEntries.slice(RERANK_CANDIDATE_LIMIT)];
      }
    }

    const authorizedTotalHits = rankedEntries.reduce((count, entry) => {
      const stored = this.store.get(entry.chunkId);
      if (stored && isChunkAuthorized(stored.chunk, access)) {
        return count + 1;
      }
      return count;
    }, 0);

    const truncated = rankedEntries.slice(0, Math.max(query.topK, 0));
    const hits: RetrievalHit[] = [];
    let filteredOutPostCount = 0;

    for (const entry of truncated) {
      const stored = this.store.get(entry.chunkId);
      if (!stored) {
        continue;
      }
      if (query.filterMode === 'post_filter' && !isChunkAuthorized(stored.chunk, access)) {
        filteredOutPostCount += 1;
        continue;
      }
      hits.push({
        chunkId: entry.chunkId,
        score: entry.score,
        lanes: lanesByChunk.get(entry.chunkId) ?? [],
        matchedIdentifiers: matchedIdsByChunk.get(entry.chunkId) ?? [],
      });
    }

    return {
      hits,
      authorizedTotalHits,
      filteredOutPostCount,
      policyEpoch: this.policyEpoch,
    };
  }
}
