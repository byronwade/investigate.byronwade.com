import { describe, expect, it } from 'vitest';
import {
  buildReportView,
  buildResearchExperiments,
  buildResearchFindings,
  buildResearchOverview,
  buildResearchRoadmap,
  buildResearchTimeline,
  getResearchExperimentsData,
  getResearchFindingsData,
  getResearchOverviewData,
  getResearchReportData,
  getResearchRevisionData,
  getResearchRoadmapData,
  getResearchTimelineData,
} from '#/lib/server/research-view';
import type { Catalog, Study } from '#/lib/shared/research/catalog';

const h = (ch: string) => ch.repeat(64);
const pin = (ch: string) => ({ bytes: 128, git_commit: 'a'.repeat(40), sha256: h(ch) });

function makeStudy(overrides: Partial<Study> = {}): Study {
  const basePanel: Study['panel'] = Array.from({ length: 9 }, (_, i) => ({
    seed: i === 8 ? null : i + 1,
    length: 129,
    original: h(String(i)),
    edited: h(String.fromCharCode(97 + i)),
    structured: i === 8 ? 40 : 120,
    flat: i === 8 ? 50 : 60,
    delta: i === 8 ? '-10/129' : '60/129',
  }));
  return {
    id: 'INV-RES-0001',
    round: 'INV-RES-0001-R01',
    status: 'completed',
    condition: 'custody',
    question: 'Does segmentation preserve more links?',
    hypothesis: 'Mean delta is strictly positive.',
    alternative: 'Mean delta is non-positive.',
    equation: 'delta = (s - f) / n',
    limits: 'Synthetic panel only.',
    segmentLinks: 16,
    commit: 'b'.repeat(40),
    manifestSha256: h('c'),
    started: '2026-12-20T10:00:00Z',
    completed: '2026-12-20T12:00:00Z',
    reviewDate: '2026-12-21',
    hardware: { arch: 'AMD64', threads: 8, system: 'Windows', release: '10.0' },
    versions: { investigate: '0.1.0', node: '22.14.0', python: '3.12.10', sqlite: '3.45.0' },
    source: { url: 'https://investigate.byronwade.com/spec', paperSha256: h('d') },
    evidence: { 'independent-review.md': pin('e') },
    panel: basePanel,
    milestones: [
      { kind: 'contradiction', date: '2026-12-22', evidence: [pin('f')] },
      { kind: 'engineering-proposal', date: '2026-12-23', evidence: [pin('1')] },
    ],
    result: {
      verdict: 'accepted',
      mean_delta: '60/129',
      fixture_delta: '-10/129',
      prefix_means: ['60/129', '60/129', '60/129'],
      range: ['60/129', '60/129'],
      leave_one_out_range: ['60/129', '60/129'],
      counterexamples_to_strict_dominance: [8],
    },
    ...overrides,
  };
}

const syntheticCatalog: Catalog = {
  schema: 1,
  revision: h('9'),
  editions: [
    {
      version: 1,
      issued: '2026-12-20T13:00:00Z',
      sha256: h('2'),
      notice: 'initial',
      report: makeStudy(),
    },
    {
      version: 2,
      issued: '2026-12-24T13:00:00Z',
      sha256: h('3'),
      notice: 'correction',
      report: makeStudy({ reviewDate: null, evidence: {}, milestones: [] }),
    },
    {
      version: 1,
      issued: '2026-12-21T00:00:00Z',
      sha256: h('4'),
      notice: 'initial',
      report: makeStudy({
        id: 'INV-RES-0002',
        round: 'INV-RES-0002-R01',
        condition: 'cross-ref',
        panel: Array.from({ length: 9 }, (_, i) => ({
          seed: i === 8 ? null : i + 1,
          length: 129,
          original: h(String((i + 1) % 10)),
          edited: h(String.fromCharCode(102 + i)),
          structured: 40,
          flat: 50,
          delta: '-10/129',
        })),
        result: {
          verdict: 'rejected',
          mean_delta: '-10/129',
          fixture_delta: '0',
          prefix_means: ['-10/129', '-10/129', '-10/129'],
          range: ['-10/129', '-10/129'],
          leave_one_out_range: ['-10/129', '-10/129'],
          counterexamples_to_strict_dominance: [0],
        },
        milestones: [],
      }),
    },
    {
      version: 1,
      issued: '2026-12-22T00:00:00Z',
      sha256: h('5'),
      notice: 'initial',
      report: {
        id: 'INV-RES-0003',
        round: 'INV-RES-0003-R01',
        status: 'active',
        condition: 'timeline',
        question: 'Active timeline question?',
        hypothesis: 'Interior edits realign.',
        milestones: [{ kind: 'experiment-start', date: '2026-12-22', evidence: [pin('6')] }],
      },
    },
    {
      version: 2,
      issued: '2026-12-25T00:00:00Z',
      sha256: h('7'),
      notice: 'withdrawal',
      removed: [{ version: 1, issued: '2026-12-19T00:00:00Z', sha256: h('8') }],
      report: { id: 'INV-RES-0004', status: 'withdrawn' },
    },
    {
      version: 1,
      issued: '2026-12-26T00:00:00Z',
      sha256: h('a'),
      notice: 'initial',
      report: makeStudy({
        id: 'INV-RES-0005',
        round: 'INV-RES-0005-R01',
        condition: 'timeline',
        result: {
          verdict: 'inconclusive',
          mean_delta: '0',
          fixture_delta: '5/129',
          prefix_means: ['0', '0', '0'],
          range: ['0', '0'],
          leave_one_out_range: ['0', '0'],
          counterexamples_to_strict_dominance: [],
        },
        milestones: [],
      }),
    },
  ],
};

describe('server research view builders', () => {
  it('returns the checked-in baseline view payloads and missing null report', () => {
    expect(getResearchRevisionData().revision).toMatch(/^[a-f0-9]{64}$/);
    const overview = getResearchOverviewData();
    expect(overview.proposalCount).toBe(1);
    expect(overview.completedCount).toBe(0);
    expect(overview.headline).toBe('Evidence before claims.');
    expect(overview.priorityTitles).toHaveLength(5);

    expect(getResearchFindingsData().items).toEqual([]);
    expect(getResearchExperimentsData().studies).toEqual([]);
    expect(getResearchTimelineData().days.length).toBeGreaterThan(0);
    expect(getResearchRoadmapData().items).toHaveLength(5);

    const proposed = getResearchReportData('INV-RES-0001');
    expect(proposed?.status).toBe('proposed');
    expect(getResearchReportData('INV-RES-0001', '1')?.version).toBe(1);
    expect(getResearchReportData('INV-RES-9999')).toBeNull();
  });

  it('builds complete views across accepted, rejected, inconclusive, active, superseded, and withdrawn states', () => {
    const overview = buildResearchOverview(syntheticCatalog);
    expect(overview.headline).toBe('Where a change lands matters.');
    expect(overview.negative?.title).toMatch(/negative result/i);
    expect(overview.completedItems).toHaveLength(3);
    expect(overview.otherItems).toHaveLength(2);

    const findings = buildResearchFindings(syntheticCatalog).items;
    expect(findings.some((item) => item.labels.includes('Negative'))).toBe(true);
    expect(findings.some((item) => item.labels.includes('Inconclusive'))).toBe(true);

    const experiments = buildResearchExperiments(syntheticCatalog);
    expect(experiments.comparisonRows).toHaveLength(3);
    expect(experiments.studies).toHaveLength(3);

    const timeline = buildResearchTimeline(syntheticCatalog);
    expect(timeline.days.some((d) => d.timed.length > 0)).toBe(true);
    expect(timeline.days.some((d) => d.untimed.length > 0)).toBe(true);

    const roadmap = buildResearchRoadmap(syntheticCatalog);
    expect(roadmap.items[0]?.activeCount).toBe(1);
    expect(roadmap.items[0]?.related.some((r) => r.id === 'INV-RES-0001')).toBe(true);

    const superseded = buildReportView('INV-RES-0001', '1', syntheticCatalog);
    expect(superseded?.isSuperseded).toBe(true);
    expect(superseded?.hasDispute).toBe(true);
    expect(superseded?.noEngineeringNote).toBe('');
    expect(superseded?.badges.some((b) => b.label === 'Evidence disputed')).toBe(true);

    const correction = buildReportView('INV-RES-0001', '2', syntheticCatalog);
    expect(correction?.notice).toBe('correction');
    expect(correction?.reviewNote).toMatch(/no published independent reproduction/i);

    const rejected = buildReportView('INV-RES-0002', undefined, syntheticCatalog);
    expect(rejected?.conclusionText).toMatch(/failed its preregistered test/i);

    const inconclusive = buildReportView('INV-RES-0005', undefined, syntheticCatalog);
    expect(inconclusive?.conclusionText).toMatch(/did not distinguish/i);

    const active = buildReportView('INV-RES-0003', undefined, syntheticCatalog);
    expect(active?.status).toBe('active');
    expect(active?.hypothesis).toBe('Interior edits realign.');

    const withdrawn = buildReportView('INV-RES-0004', undefined, syntheticCatalog);
    expect(withdrawn?.status).toBe('withdrawn');
    expect(withdrawn?.removed).toHaveLength(1);
  });
});
