import type { Edition, Milestone, Report, Study } from './catalog';

export const labels: Record<Study['condition'], string> = {
  custody: 'Custody prefix',
  timeline: 'Timeline interior',
  'cross-ref': 'Cross-ref suffix',
};

export const descriptions: Record<Study['condition'], string> = {
  custody: 'at the start of the log',
  timeline: 'halfway through the timeline',
  'cross-ref': 'at the end of the sequence',
};

export const decisions: Record<Study['result']['verdict'], string> = {
  accepted: 'Supported on this panel',
  rejected: 'Hypothesis rejected',
  inconclusive: 'Inconclusive',
};

export const notices: Record<Edition['notice'], string> = {
  initial: 'First edition',
  correction: 'Correction',
  'updated-evidence': 'Updated evidence',
  withdrawal: 'Withdrawn',
};

export const eventNames: Record<Milestone['kind'], string> = {
  'protocol-approval': 'Protocol approved',
  'experiment-start': 'Experiment started',
  failure: 'Experiment failed',
  review: 'Review completed',
  'engineering-proposal': 'Engineering change proposed',
  'product-improvement': 'Product change implemented',
  contradiction: 'Conflicting evidence recorded',
  correction: 'Correction recorded',
  'independent-verification': 'Reproduction recorded',
};

export function titleOf(report: Report): string {
  if (report.status === 'proposed') return 'Proposed question';
  if (report.status === 'withdrawn') return 'Withdrawn report';
  return `${labels[report.condition]} perturbation`;
}

export const url = (edition: Edition): string => `/research/${edition.report.id}`;

export const versionUrl = (edition: Edition): string => `${url(edition)}/v/${edition.version}`;

export const manifestUrl = (edition: Edition): string => `${versionUrl(edition)}/manifest.json`;

export const formatNumber = (value: number): string => value.toLocaleString('en-US');

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

export function fraction(value: string): number {
  const parts = value.split('/');
  const numerator = Number(parts[0] ?? 0);
  const denominator = parts[1] !== undefined ? Number(parts[1]) : 1;
  return numerator / denominator;
}

export function points(value: string): string {
  const v = fraction(value);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}${(100 * Math.abs(v)).toFixed(2)} pp`;
}

export function outcome(report: Study): string {
  const values = report.panel.slice(0, -1);
  const structuredWins = values.filter((p) => p.structured > p.flat).length;
  const flatWins = values.filter((p) => p.structured < p.flat).length;
  const fixture = fraction(report.result.fixture_delta);
  const fixtureResult =
    fixture > 0
      ? 'favored structured verification'
      : fixture < 0
        ? 'favored flat hashing'
        : 'was a tie';
  const tally =
    structuredWins === values.length
      ? 'Structured verification preserved more links on all eight synthetic inputs.'
      : `Flat hashing won ${flatWins} of ${values.length} synthetic pairs. Structured verification won ${structuredWins}.`;
  return `${tally} The separate holdout fixture ${fixtureResult} (${points(report.result.fixture_delta)}).`;
}

export function reviewed(report: Study): boolean {
  return Boolean(report.reviewDate && report.evidence['independent-review.md']);
}

export function disputed(report: Study): boolean {
  return Boolean(report.milestones?.some((entry) => entry.kind === 'contradiction'));
}
