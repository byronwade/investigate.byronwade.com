import { describe, expect, it } from 'vitest';
import {
  checkMustNotLink,
  clusterCorrelationSafe,
  clusterTransitiveClosure,
  type EntityMention,
  jaroWinklerSimilarity,
  ocrNormalizedSimilarity,
  scoreEntityPair,
} from './entity-linkage.ts';

describe('entity-linkage', () => {
  it('computes Jaro-Winkler and OCR-normalized similarity', () => {
    expect(jaroWinklerSimilarity('Curtis Vance', 'Curtis Vance')).toBe(1);
    expect(jaroWinklerSimilarity('', 'abc')).toBe(0);
    expect(ocrNormalizedSimilarity('Curti5 Vanc3', 'Curtis Vance')).toBeGreaterThan(0.85);
    expect(ocrNormalizedSimilarity('01ive H0ward', 'Olive Howard')).toBe(1);
    expect(ocrNormalizedSimilarity('田中', '佐藤')).toBe(0);
    expect(ocrNormalizedSimilarity('---', '...')).toBe(0);
    expect(ocrNormalizedSimilarity('Иван Петров', 'Иван Петров')).toBe(1);
    expect(jaroWinklerSimilarity('𠮀', '𠮁')).toBe(0);
    expect(ocrNormalizedSimilarity('𠮀', '𠮁')).toBe(0);
    expect(ocrNormalizedSimilarity('ΟΣ', 'ος')).toBe(1);
  });

  it('enforces hard must-not-link constraints for distinct ID, DOB, and location overlap', () => {
    const a: EntityMention = {
      mentionId: 'a',
      name: 'John Smith',
      dob: '1980-04-12',
      city: 'Northridge',
      verifiedIdentifier: 'ID-100',
      identifierKind: 'license',
      locationWindow: { startMs: 1000, endMs: 5000, place: 'Town Hall' },
    };
    const b: EntityMention = {
      mentionId: 'b',
      name: 'John Smith',
      dob: '1975-09-01',
      city: 'Northridge',
      verifiedIdentifier: 'ID-200',
      identifierKind: 'license',
      locationWindow: { startMs: 2000, endMs: 4000, place: 'Airport' },
    };

    const reasons = checkMustNotLink(a, b);
    expect(reasons).toContain('distinct_verified_id:license');
    expect(reasons).toContain('distinct_dob');
    expect(reasons).toContain('impossible_simultaneous_location');
  });

  it('separates exact_identity, candidate_link, non_match, and must_not_link', () => {
    const exact = scoreEntityPair(
      {
        mentionId: 'm1',
        name: 'Curtis Vance',
        verifiedIdentifier: 'EIN-77',
        identifierKind: 'ein',
      },
      { mentionId: 'm2', name: 'C. Vance', verifiedIdentifier: 'ein-77', identifierKind: 'ein' },
    );
    expect(exact.classification).toBe('exact_identity');
    expect(exact.requiresHumanApproval).toBe(false);

    const candidate = scoreEntityPair(
      { mentionId: 'm3', name: 'Renata Bright', dob: '1988-05-10', city: 'Northridge' },
      { mentionId: 'm4', name: 'Renata Br1ght', dob: '1988-05-10', city: 'Northridge' },
    );
    expect(candidate.classification).toBe('candidate_link');
    expect(candidate.requiresHumanApproval).toBe(true);
    expect(candidate.posteriorProbability).toBeGreaterThan(0.99);

    const nonMatch = scoreEntityPair(
      { mentionId: 'm5', name: 'Alice Brown', city: 'Boston' },
      { mentionId: 'm6', name: 'Robert Green', city: 'Seattle' },
    );
    expect(nonMatch.classification).toBe('non_match');

    const missingKind = scoreEntityPair(
      { mentionId: 'm7', name: 'Curtis Vance', verifiedIdentifier: '1234' },
      { mentionId: 'm8', name: 'Curtis Vance', verifiedIdentifier: '1234' },
    );
    expect(missingKind.classification).not.toBe('exact_identity');
    expect(missingKind.requiresHumanApproval).toBe(false);

    const blankKind = scoreEntityPair(
      {
        mentionId: 'm9',
        name: 'Curtis Vance',
        verifiedIdentifier: '1234',
        identifierKind: '   ',
      },
      {
        mentionId: 'm10',
        name: 'Curtis Vance',
        verifiedIdentifier: '1234',
        identifierKind: '   ',
      },
    );
    expect(blankKind.classification).not.toBe('exact_identity');

    const distinctNonLatin = scoreEntityPair(
      { mentionId: 'm11', name: '田中太郎', dob: '1988-05-10', city: '東京' },
      { mentionId: 'm12', name: '佐藤花子', dob: '1988-05-10', city: '大阪' },
    );
    expect(distinctNonLatin.classification).toBe('non_match');

    const sharpS = scoreEntityPair(
      {
        mentionId: 's1',
        name: 'Hans',
        verifiedIdentifier: 'ß1',
        identifierKind: 'tax',
      },
      {
        mentionId: 's2',
        name: 'Hans',
        verifiedIdentifier: 'SS1',
        identifierKind: 'tax',
      },
    );
    expect(sharpS.classification).toBe('must_not_link');
    expect(sharpS.mustNotLinkReasons).toContain('distinct_verified_id:tax');
  });

  it('blocks homonym snowball merges that transitive closure commits', () => {
    const mentions: EntityMention[] = [
      { mentionId: 'p1', name: 'John Smith', dob: '1980-01-01', city: 'Northridge' },
      { mentionId: 'bridge', name: 'John Smith', city: 'Northridge' },
      { mentionId: 'p2', name: 'John Smith', dob: '1992-07-07', city: 'Northridge' },
    ];
    const links = [
      scoreEntityPair(mentions[0] as EntityMention, mentions[1] as EntityMention),
      scoreEntityPair(mentions[1] as EntityMention, mentions[2] as EntityMention),
      scoreEntityPair(mentions[0] as EntityMention, mentions[2] as EntityMention),
    ];

    const tc = clusterTransitiveClosure(mentions, links, 4.0);
    expect(tc).toHaveLength(1);
    expect(tc[0]?.mustNotLinkViolations).toBe(1);

    const cc = clusterCorrelationSafe(mentions, links, 4.0);
    expect(cc).toHaveLength(2);
    expect(cc.every((cluster) => cluster.mustNotLinkViolations === 0)).toBe(true);
  });
});
