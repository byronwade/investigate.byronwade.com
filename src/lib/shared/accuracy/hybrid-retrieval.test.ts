import { describe, expect, it } from 'vitest';
import {
  type AccessContext,
  buildDeterministicEmbedding,
  extractExactIdentifiers,
  HybridSecureIndex,
  type IndexedChunk,
  isChunkAuthorized,
  reciprocalRankFusion,
} from './hybrid-retrieval.ts';

function sampleChunk(overrides: Partial<IndexedChunk>): IndexedChunk {
  return {
    chunkId: 'c-1',
    caseId: 'northridge',
    docTitle: 'Warrant Return',
    sectionPath: 'Summary',
    body: 'Badge log confirms entry.',
    sensitivityRank: 1,
    compartmentIds: ['public-corruption'],
    sealed: false,
    redactionState: 'none',
    ...overrides,
  };
}

const baseAccess: AccessContext = {
  caseIds: ['northridge'],
  allowedCompartments: ['public-corruption'],
  maxSensitivityRank: 2,
  canViewSealed: false,
  policyEpoch: 1,
};

describe('hybrid-retrieval', () => {
  it('extracts normalized exact identifiers without stemming', () => {
    const ids = extractExactIdentifiers(
      'Case 245D-CG-3881127, warrant 26-MJ-0417, EV-0091, DE-1183, § 666, #4412, TIP4402',
    );
    expect(ids).toEqual([
      '#4412',
      '245D-CG-3881127',
      '26-MJ-0417',
      'DE-1183',
      'EV-0091',
      'TIP4402',
      '§666',
    ]);
  });

  it('builds unit-norm deterministic embeddings and rejects non-positive dims', () => {
    const v1 = buildDeterministicEmbedding('invoice payment timing');
    const v2 = buildDeterministicEmbedding('invoice payment timing');
    expect(v1).toEqual(v2);
    const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
    expect(buildDeterministicEmbedding('').every((x) => x === 0)).toBe(true);
    expect(() => buildDeterministicEmbedding('abc', 0)).toThrow(RangeError);
  });

  it('computes reciprocal rank fusion scores accurately', () => {
    const fused = reciprocalRankFusion(
      [
        ['a', 'b'],
        ['b', 'c'],
      ],
      60,
    );
    expect(fused.get('b')).toBeCloseTo(1 / 62 + 1 / 61, 8);
    expect(fused.get('a')).toBeCloseTo(1 / 61, 8);
    expect(fused.get('c')).toBeCloseTo(1 / 62, 8);
  });

  it('enforces ABAC rules strictly in isChunkAuthorized', () => {
    expect(isChunkAuthorized(sampleChunk({}), baseAccess)).toBe(true);
    expect(isChunkAuthorized(sampleChunk({ caseId: 'other' }), baseAccess)).toBe(false);
    expect(isChunkAuthorized(sampleChunk({ sensitivityRank: 4 }), baseAccess)).toBe(false);
    expect(isChunkAuthorized(sampleChunk({ sealed: true }), baseAccess)).toBe(false);
    expect(isChunkAuthorized(sampleChunk({ redactionState: 'full' }), baseAccess)).toBe(false);
    expect(
      isChunkAuthorized(sampleChunk({ compartmentIds: ['source-identity'] }), baseAccess),
    ).toBe(false);
  });

  it('prevents stale_policy_epoch reads and stops post-filter recall collapse', () => {
    const index = new HybridSecureIndex(1);
    for (let i = 0; i < 8; i += 1) {
      index.upsert(
        sampleChunk({
          chunkId: `sealed-${i}`,
          body: `Secret warrant alpha note ${i}`,
          sealed: true,
          sensitivityRank: 3,
          compartmentIds: ['source-identity'],
        }),
      );
    }
    index.upsert(
      sampleChunk({
        chunkId: 'allowed-1',
        docTitle: 'Badge Log EV-0091',
        sectionPath: 'Entry 18:40',
        body: 'Warrant alpha summary for Dunn badge access.',
      }),
    );

    const post = index.search(
      { text: 'warrant alpha', topK: 3, mode: 'bm25_only', filterMode: 'post_filter' },
      baseAccess,
    );
    expect(post.hits).toHaveLength(0);
    expect(post.filteredOutPostCount).toBe(3);

    const pre = index.search(
      {
        text: 'warrant alpha EV-0091',
        topK: 3,
        mode: 'hybrid_rrf_rerank',
        filterMode: 'pre_filter',
      },
      baseAccess,
    );
    expect(pre.hits.map((h) => h.chunkId)).toEqual(['allowed-1']);
    expect(pre.authorizedTotalHits).toBe(1);
    expect(pre.filteredOutPostCount).toBe(0);
    expect(pre.hits[0]?.matchedIdentifiers).toEqual(['EV-0091']);

    const nextEpoch = index.bumpPolicyEpoch();
    expect(index.getPolicyEpoch()).toBe(nextEpoch);
    expect(() =>
      index.search(
        { text: 'warrant alpha', topK: 3, mode: 'hybrid_rrf', filterMode: 'pre_filter' },
        baseAccess,
      ),
    ).toThrow('stale_policy_epoch');
  });

  it('ranks contextual exact-ID matches ahead of generic body text in hybrid modes', () => {
    const index = new HybridSecureIndex(1);
    index.upsert(
      sampleChunk({
        chunkId: 'generic',
        docTitle: 'Notes',
        sectionPath: 'General',
        body: 'Invoice timing review invoice timing note.',
      }),
    );
    index.upsert(
      sampleChunk({
        chunkId: 'target',
        docTitle: 'Invoice DE-1183',
        sectionPath: 'Vendor Award',
        body: 'Predates award vote by 11 days.',
      }),
    );

    const res = index.search(
      {
        text: 'DE-1183 invoice award',
        topK: 2,
        mode: 'hybrid_rrf_rerank',
        filterMode: 'pre_filter',
      },
      baseAccess,
    );
    expect(res.hits[0]?.chunkId).toBe('target');
    expect(res.hits[0]?.lanes).toContain('exact_id');
  });
});
