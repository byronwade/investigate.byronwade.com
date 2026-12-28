import { describe, expect, it } from 'vitest';
import type { Edition, Study } from '#/lib/shared/research/catalog';
import {
  disputed,
  formatDate,
  formatNumber,
  fraction,
  manifestUrl,
  outcome,
  points,
  reviewed,
  titleOf,
  url,
  versionUrl,
} from '#/lib/shared/research/reading';

const sampleStudy: Study = {
  id: 'INV-RES-0001',
  round: 'INV-RES-0001-R01',
  status: 'completed',
  condition: 'custody',
  question: 'Question?',
  hypothesis: 'H1',
  alternative: 'H0',
  equation: 'delta',
  limits: 'synthetic',
  segmentLinks: 16,
  commit: 'a'.repeat(40),
  manifestSha256: 'b'.repeat(64),
  started: '2026-12-27T00:00:00Z',
  completed: '2026-12-27T00:01:00Z',
  reviewDate: '2026-12-27',
  hardware: { system: 'Windows', release: '11', arch: 'AMD64', threads: 8 },
  versions: { investigate: '0.1.0', node: 'v22.14.0', python: '3.12.10', sqlite: '3.49.1' },
  source: { url: 'https://www.rfc-editor.org/info/rfc9162', paperSha256: 'c'.repeat(64) },
  evidence: {
    'independent-review.md': { bytes: 10, git_commit: 'a'.repeat(40), sha256: 'd'.repeat(64) },
  },
  panel: [
    ...Array.from({ length: 8 }, (_, idx) => ({
      seed: idx,
      length: 129,
      original: `${idx}`.repeat(64).slice(0, 64),
      edited: 'e'.repeat(64),
      structured: 110,
      flat: 0,
      delta: '110/129',
    })),
    {
      seed: null,
      length: 49,
      original: 'f'.repeat(64),
      edited: '0'.repeat(64),
      structured: 41,
      flat: 0,
      delta: '41/49',
    },
  ],
  result: {
    verdict: 'accepted',
    mean_delta: '110/129',
    fixture_delta: '41/49',
    prefix_means: ['110/129', '110/129', '110/129'],
    range: ['110/129', '110/129'],
    leave_one_out_range: ['110/129', '110/129'],
    counterexamples_to_strict_dominance: [],
  },
};

const edition: Edition = {
  version: 2,
  issued: '2026-12-27T00:00:00Z',
  notice: 'initial',
  sha256: '1'.repeat(64),
  report: sampleStudy,
};

describe('research reading helpers', () => {
  it('formats fractions, points, numbers, dates, and URLs', () => {
    expect(fraction('3/4')).toBe(0.75);
    expect(fraction('2')).toBe(2);
    expect(points('1/2')).toBe('+50.00 pp');
    expect(points('-1/4')).toBe('−25.00 pp');
    expect(points('0/1')).toBe('0.00 pp');
    expect(formatNumber(12345)).toBe('12,345');
    expect(formatDate('2026-12-27T00:00:00Z')).toBe('Dec 27, 2026');
    expect(url(edition)).toBe('/research/INV-RES-0001');
    expect(versionUrl(edition)).toBe('/research/INV-RES-0001/v/2');
    expect(manifestUrl(edition)).toBe('/research/INV-RES-0001/v/2/manifest.json');
  });

  it('summarizes titles, outcomes, review status, and disputes', () => {
    expect(titleOf({ id: 'INV-RES-0001', status: 'proposed', question: 'Q' })).toBe(
      'Proposed question',
    );
    expect(titleOf({ id: 'INV-RES-0001', status: 'withdrawn' })).toBe('Withdrawn report');
    expect(titleOf(sampleStudy)).toBe('Custody prefix perturbation');
    expect(outcome(sampleStudy)).toContain('all eight synthetic inputs');
    expect(outcome(sampleStudy)).toContain('favored structured verification');
    expect(reviewed(sampleStudy)).toBe(true);
    expect(disputed(sampleStudy)).toBe(false);

    const negative: Study = {
      ...sampleStudy,
      reviewDate: null,
      milestones: [
        {
          kind: 'contradiction',
          date: '2026-12-27',
          evidence: [{ bytes: 10, git_commit: 'a'.repeat(40), sha256: 'd'.repeat(64) }],
        },
      ],
      panel: sampleStudy.panel.map((p, idx) =>
        idx === 8
          ? { ...p, structured: 10, flat: 20, delta: '-10/49' }
          : { ...p, structured: 0, flat: 10 },
      ),
      result: { ...sampleStudy.result, verdict: 'rejected', fixture_delta: '-10/49' },
    };
    expect(outcome(negative)).toContain('Flat hashing won 8 of 8');
    expect(outcome(negative)).toContain('favored flat hashing');
    expect(reviewed(negative)).toBe(false);
    expect(disputed(negative)).toBe(true);

    const tied: Study = {
      ...negative,
      result: { ...negative.result, fixture_delta: '0/49' },
    };
    expect(outcome(tied)).toContain('was a tie');
  });
});
