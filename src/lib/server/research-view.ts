// Server-only view-model builder for /research/* routes.
// Importing #/lib/server/research-catalog enforces SHA-256 verification before any view renders.
import type { Catalog, Edition, Study, Trial } from '#/lib/shared/research/catalog';
import { priorities } from '#/lib/shared/research/priorities';
import {
  decisions,
  descriptions,
  disputed,
  eventNames,
  formatDate,
  formatNumber,
  fraction,
  labels,
  manifestUrl,
  notices,
  outcome,
  points,
  reviewed,
  titleOf,
  url,
  versionUrl,
} from '#/lib/shared/research/reading';
import { catalog as verifiedCatalog } from './research-catalog';

export type BadgeTone = 'secondary' | 'outline' | 'warning';

export type BadgeItem = {
  label: string;
  tone: BadgeTone;
};

export type FindingView = {
  title: string;
  text: string;
  labels: string[];
  study: string;
  href: string;
  evidence: string;
};

export type ChartStudyView = {
  id: string;
  label: string;
  meanDeltaLabel: string;
  fixtureDeltaLabel: string;
  panelStructured: number;
  panelFlat: number;
  fixtureStructured: number;
  fixtureFlat: number;
};

export type PanelRowView = {
  key: string;
  label: string;
  length: string;
  structured: string;
  flat: string;
  deltaPoints: string;
  deltaExact: string;
  isFixture: boolean;
};

export type ComparisonRowView = {
  id: string;
  label: string;
  href: string;
  meanPoints: string;
  looRange: string;
  fixturePoints: string;
  wins: string;
};

export type OverviewView = {
  headline: string;
  intro: string;
  snapshotBody: string;
  summaryLine: string;
  methodParagraphs: string[];
  proposalCount: number;
  activeCount: number;
  completedCount: number;
  reproducedCount: number;
  chartStudies: ChartStudyView[];
  negative: { title: string; text: string; href: string } | null;
  completedItems: Array<{
    id: string;
    href: string;
    completedLabel: string;
    title: string;
    badges: BadgeItem[];
    meanPoints: string;
  }>;
  otherItems: Array<{
    id: string;
    href: string;
    status: string;
    question: string;
  }>;
  priorityTitles: string[];
};

export type ExperimentsView = {
  intro: string;
  explainerParagraphs: string[];
  emptyBody: string;
  proposalCount: number;
  chartStudies: ChartStudyView[];
  comparisonRows: ComparisonRowView[];
  studies: Array<{
    id: string;
    title: string;
    badges: BadgeItem[];
    manifestHref: string;
    reproduceHref: string;
    panelRows: PanelRowView[];
    contextRows: Array<[string, string]>;
  }>;
};

export type TimelineRowView = {
  key: string;
  title: string;
  text: string;
  linkLabel: string;
  linkHref: string;
  timestamp?: string;
  tone: 'neutral' | 'info' | 'warning';
};

export type TimelineView = {
  days: Array<{
    day: string;
    dateLabel: string;
    timed: TimelineRowView[];
    untimed: TimelineRowView[];
  }>;
};

export type RoadmapView = {
  items: Array<{
    index: number;
    title: string;
    activeCount: number;
    details: Array<[string, string]>;
    related: Array<{ id: string; href: string; summary: string }>;
  }>;
};

export type ReportView = {
  id: string;
  version: number;
  sha256: string;
  status: 'proposed' | 'active' | 'completed' | 'withdrawn';
  title: string;
  issuedLabel: string;
  isSuperseded: boolean;
  latestHref: string;
  notice: Edition['notice'];
  head: { slug: string; title: string; description: string };
  badges: BadgeItem[];
  question?: string;
  hypothesis?: string;
  alternative?: string;
  conditionLabel?: string;
  conditionIntro?: string;
  methodIntro?: string;
  methodRule?: string;
  firstSeedNote?: string;
  outcomeText?: string;
  meanSummary?: string;
  sensitivitySummary?: string;
  reviewNote?: string;
  limits?: string;
  hasDispute: boolean;
  conclusionText?: string;
  sourceUrl?: string;
  manifestHref?: string;
  checksumRows: Array<[string, string]>;
  panelRows: PanelRowView[];
  contextRows: Array<[string, string]>;
  milestones: Array<{ key: string; label: string; hashes: string[] }>;
  noEngineeringNote: string;
  history: Array<{ version: number; label: string; dateLabel: string; href: string }>;
  removed: Array<{ version: number; dateLabel: string }>;
  related: Array<{ id: string; title: string; href: string }>;
};

function indexCatalog(target: Catalog) {
  const current = new Map<string, Edition>();
  for (const entry of target.editions) {
    current.set(entry.report.id, entry);
  }
  const all = Array.from(current.values());
  const studies = all.filter((e): e is Trial => e.report.status === 'completed');
  const proposals = all.filter((e) => e.report.status === 'proposed');
  const active = all.filter((e) => e.report.status === 'active');
  const withdrawn = all.filter((e) => e.report.status === 'withdrawn');
  const editionsOf = (key: string) => target.editions.filter((e) => e.report.id === key);
  const lookup = (key: string, ver?: string) =>
    ver === undefined ? current.get(key) : editionsOf(key).find((e) => String(e.version) === ver);
  return { all, studies, proposals, active, withdrawn, editionsOf, lookup };
}

function reviewBadges(study: Study): BadgeItem[] {
  const badges: BadgeItem[] = [
    {
      label: decisions[study.result.verdict],
      tone: study.result.verdict === 'rejected' ? 'warning' : 'secondary',
    },
    {
      label: reviewed(study) ? 'Computationally reproduced' : 'Awaiting reproduction',
      tone: 'outline',
    },
  ];
  if (disputed(study)) {
    badges.push({ label: 'Evidence disputed', tone: 'warning' });
  }
  return badges;
}

function meanPercent(rows: Study['panel'], key: 'structured' | 'flat'): number {
  if (rows.length === 0) return 0;
  const total = rows.reduce((acc, row) => acc + row[key] / row.length, 0);
  return Math.max(0, Math.min(100, (total * 100) / rows.length));
}

function toChartStudy(study: Study): ChartStudyView {
  const panelRows = study.panel.slice(0, -1);
  const fixtureRows = study.panel.slice(-1);
  return {
    id: study.id,
    label: labels[study.condition],
    meanDeltaLabel: points(study.result.mean_delta),
    fixtureDeltaLabel: points(study.result.fixture_delta),
    panelStructured: meanPercent(panelRows, 'structured'),
    panelFlat: meanPercent(panelRows, 'flat'),
    fixtureStructured: meanPercent(fixtureRows, 'structured'),
    fixtureFlat: meanPercent(fixtureRows, 'flat'),
  };
}

function toPanelRows(study: Study): PanelRowView[] {
  return study.panel.map((pair) => ({
    key: pair.original,
    label: pair.seed === null ? 'Fixture' : `Seed ${pair.seed}`,
    length: formatNumber(pair.length),
    structured: formatNumber(pair.structured),
    flat: formatNumber(pair.flat),
    deltaPoints: points(pair.delta),
    deltaExact: pair.delta,
    isFixture: pair.seed === null,
  }));
}

function toContextRows(study: Study): Array<[string, string]> {
  const { hardware, versions } = study;
  return [
    ['Dataset', 'Eight deterministic 128-record synthetic sequences and one 48-record fixture'],
    [
      'Configuration',
      `Content-defined SHA-256 segmentation (min 4, max 32 links) vs flat ${study.segmentLinks}-link blocks.`,
    ],
    [
      'Hardware',
      `${hardware.system} ${hardware.release} · ${hardware.arch} · ${hardware.threads} logical processors`,
    ],
    [
      'Software',
      `Investigate ${versions.investigate} · Node ${versions.node} · Python ${versions.python} · SQLite ${versions.sqlite}`,
    ],
    ['Source commit', study.commit],
  ];
}

export function buildResearchOverview(target: Catalog = verifiedCatalog): OverviewView {
  const { studies, proposals, active, withdrawn } = indexCatalog(target);
  const negative = studies.find((e) => e.report.result.verdict === 'rejected');
  const supported = studies.some((e) => e.report.result.verdict === 'accepted');
  const reproducedCount = studies.filter((e) => reviewed(e.report)).length;

  return {
    headline: negative && supported ? 'Where a change lands matters.' : 'Evidence before claims.',
    intro:
      'Investigate studies tamper-evident records, verification bounds, and reproducible review workflows. Every public edition is signed, hash-pinned, and separated from execution authority.',
    snapshotBody: `${proposals.length} proposed ${proposals.length === 1 ? 'question awaits' : 'questions await'} independent review. Zero completed studies, zero active worker leases, and zero authorized provider spend.`,
    summaryLine: `${studies.length} completed · ${reproducedCount} computationally reproduced · ${active.length} active · ${proposals.length} proposed in the public record.`,
    methodParagraphs: [
      'Every question, competing hypothesis, and stopping rule is recorded before observing outcomes. Raw traces, failed attempts, and negative findings remain intact alongside revisions.',
      'Scientific review and public disclosure require separate signed approvals.',
    ],
    proposalCount: proposals.length,
    activeCount: active.length,
    completedCount: studies.length,
    reproducedCount,
    chartStudies: studies.map((e) => toChartStudy(e.report)),
    negative: negative
      ? {
          title: `${titleOf(negative.report)} · negative result`,
          text: `${outcome(negative.report)} A universal advantage for structured verification would contradict this evidence.`,
          href: url(negative),
        }
      : null,
    completedItems: studies.map((edition) => ({
      id: edition.report.id,
      href: url(edition),
      completedLabel: formatDate(edition.report.completed),
      title: titleOf(edition.report),
      badges: reviewBadges(edition.report),
      meanPoints: points(edition.report.result.mean_delta),
    })),
    otherItems: [...active, ...proposals, ...withdrawn].map((edition) => ({
      id: edition.report.id,
      href: url(edition),
      status: edition.report.status,
      question: 'question' in edition.report ? edition.report.question : 'Withdrawal notice',
    })),
    priorityTitles: priorities.map((p) => p.title),
  };
}

export function buildResearchFindings(target: Catalog = verifiedCatalog): {
  items: FindingView[];
} {
  const { studies } = indexCatalog(target);
  const items: FindingView[] = [];
  for (const edition of studies) {
    const r = edition.report;
    const { mean_delta: mean, verdict, fixture_delta: fixture } = r.result;
    const label = labels[r.condition];
    const tags =
      verdict === 'accepted'
        ? ['Supported']
        : verdict === 'rejected'
          ? ['Negative', 'Rejected']
          : ['Inconclusive'];
    tags.push(reviewed(r) ? 'Reproduced' : 'Preliminary');
    if (disputed(r)) tags.push('Contradictory');
    items.push({
      study: r.id,
      evidence: manifestUrl(edition),
      href: `${versionUrl(edition)}#results`,
      labels: tags,
      title: `${label} changed mean recovery by ${points(mean)}`,
      text: outcome(r),
    });
    if (fraction(mean) * fraction(fixture) < 0) {
      items.push({
        study: r.id,
        evidence: manifestUrl(edition),
        href: `${versionUrl(edition)}#limits`,
        labels: ['Contradictory', 'Limitations'],
        title: `${label} reversed direction on the holdout fixture`,
        text: `The separate fixture differed by ${points(fixture)}. Content and length both differ from the synthetic panel.`,
      });
    }
  }
  return { items };
}

export function buildResearchExperiments(target: Catalog = verifiedCatalog): ExperimentsView {
  const { proposals, studies } = indexCatalog(target);
  return {
    intro:
      'Compare exact link recovery after a single-record perturbation. Positive differences favor structured segmentation. Negative differences favor flat 16-link hashing.',
    explainerParagraphs: [
      'Both methods split the baseline and perturbed sequences independently. Each edited segment counts in full when its exact canonical records match a baseline segment.',
      'The denominator is the perturbed sequence length. Metadata overhead and compute time are outside this metric.',
    ],
    emptyBody: `${proposals.length} proposed ${proposals.length === 1 ? 'protocol is' : 'protocols are'} registered and awaiting independent review. Run node research/verify-evidence.mjs locally to audit the deterministic probe and golden vector offline.`,
    proposalCount: proposals.length,
    chartStudies: studies.map(({ report }) => toChartStudy(report)),
    comparisonRows: studies.map((edition) => {
      const { condition, result, panel } = edition.report;
      return {
        id: edition.report.id,
        label: labels[condition],
        href: url(edition),
        meanPoints: points(result.mean_delta),
        looRange: result.leave_one_out_range.map(points).join(' to '),
        fixturePoints: points(result.fixture_delta),
        wins: `${panel.slice(0, -1).filter((p) => p.structured > p.flat).length} of 8`,
      };
    }),
    studies: studies.map((edition) => ({
      id: edition.report.id,
      title: titleOf(edition.report),
      badges: reviewBadges(edition.report),
      manifestHref: manifestUrl(edition),
      reproduceHref: `${url(edition)}#reproduce`,
      panelRows: toPanelRows(edition.report),
      contextRows: toContextRows(edition.report),
    })),
  };
}

export function buildResearchTimeline(target: Catalog = verifiedCatalog): TimelineView {
  const entries: Array<{ at: string; row: TimelineRowView }> = [];
  const seen = new Set<string>();
  const add = (key: string, at: string, row: TimelineRowView) => {
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ at, row });
  };

  for (const edition of target.editions) {
    const r = edition.report;
    const linkHref = versionUrl(edition);
    const linkLabel = `${r.id} · v${edition.version}`;
    if (r.status === 'completed') {
      const name = labels[r.condition];
      add(`${r.round}-start`, r.started, {
        key: `${r.round}-start`,
        title: `${name} · hypothesis recorded`,
        text: 'Does structured verification preserve more links than flat hashing?',
        linkLabel,
        linkHref,
        tone: 'neutral',
      });
      add(`${r.round}-${r.manifestSha256}`, r.completed, {
        key: `${r.round}-${r.manifestSha256}`,
        title: `${name} · ${
          r.result.verdict === 'rejected'
            ? 'negative result'
            : r.result.verdict === 'accepted'
              ? 'positive result'
              : 'inconclusive'
        }`,
        text: `Panel difference ${points(r.result.mean_delta)}. Fixture measured ${points(r.result.fixture_delta)}.`,
        linkLabel,
        linkHref,
        tone: r.result.verdict === 'rejected' ? 'warning' : 'neutral',
      });
      if (reviewed(r) && r.reviewDate) {
        add(`${r.round}-review`, r.reviewDate, {
          key: `${r.round}-review`,
          title: `${name} · computational review`,
          text: 'A separate procedure reproduced the recorded decision.',
          linkLabel,
          linkHref,
          tone: 'neutral',
        });
      }
    }
    if ('milestones' in r) {
      for (const milestone of r.milestones ?? []) {
        const key = `${JSON.stringify(milestone)}-${r.id}`;
        add(key, milestone.date, {
          key,
          title: eventNames[milestone.kind],
          text: '',
          linkLabel,
          linkHref,
          tone: ['failure', 'contradiction'].includes(milestone.kind) ? 'warning' : 'neutral',
        });
      }
    }
    add(linkHref, edition.issued, {
      key: linkHref,
      title: `${titleOf(r)} · ${notices[edition.notice].toLowerCase()}`,
      text: r.status === 'proposed' ? r.question : '',
      linkLabel,
      linkHref,
      tone: 'info',
    });
  }

  const days = Array.from(new Set(entries.map((entry) => entry.at.slice(0, 10)))).sort();
  return {
    days: days.map((day) => {
      const rows = entries.filter((entry) => entry.at.startsWith(day));
      const timed = rows
        .filter((entry) => entry.at.length > 10)
        .sort((a, b) => a.at.localeCompare(b.at))
        .map((entry) => ({
          ...entry.row,
          timestamp: `${entry.at.slice(11, 19)} UTC`,
        }));
      const untimed = rows.filter((entry) => entry.at.length === 10).map((entry) => entry.row);
      return { day, dateLabel: formatDate(day), timed, untimed };
    }),
  };
}

export function buildResearchRoadmap(target: Catalog = verifiedCatalog): RoadmapView {
  const { all } = indexCatalog(target);
  return {
    items: priorities.map((priority, idx) => {
      const links = idx === 0 ? all.filter((e) => e.report.status !== 'withdrawn') : [];
      const activeCount = links.filter((e) => e.report.status === 'active').length;
      return {
        index: idx + 1,
        title: priority.title,
        activeCount,
        details: [
          ['Objective', priority.objective],
          ['Known limit', priority.limit],
          ['Open question', priority.question],
          ['Next milestone', priority.next],
        ],
        related: links.map((edition) => ({
          id: edition.report.id,
          href: url(edition),
          summary:
            edition.report.status === 'completed'
              ? `${titleOf(edition.report)} · ${decisions[edition.report.result.verdict]} (${points(edition.report.result.mean_delta)})`
              : 'question' in edition.report
                ? `${edition.report.status} · ${edition.report.question}`
                : '',
        })),
      };
    }),
  };
}

export function buildReportView(
  id: string,
  version?: string,
  target: Catalog = verifiedCatalog,
): ReportView | null {
  const { lookup, editionsOf, studies } = indexCatalog(target);
  const entry = lookup(id, version);
  const latest = lookup(id);
  if (!entry || !latest) return null;

  const r = entry.report;
  const description =
    r.status === 'completed'
      ? outcome(r)
      : 'question' in r
        ? r.question
        : 'This report has been withdrawn.';
  const slug = (version ? versionUrl(entry) : url(entry)).replace(/^\/research/, '');
  const events = 'milestones' in r ? (r.milestones ?? []) : [];

  const base: ReportView = {
    id,
    version: entry.version,
    sha256: entry.sha256,
    status: r.status,
    title: titleOf(r),
    issuedLabel: formatDate(entry.issued),
    isSuperseded: entry.version !== latest.version,
    latestHref: url(latest),
    notice: entry.notice,
    head: { slug, title: `${titleOf(r)} · ${r.id}`, description },
    badges: r.status === 'completed' ? reviewBadges(r) : [],
    hasDispute: r.status === 'completed' ? disputed(r) : false,
    checksumRows: [],
    panelRows: [],
    contextRows: [],
    milestones: events.map((event) => ({
      key: `${event.kind}-${event.date}-${event.evidence[0]?.sha256 ?? 'none'}`,
      label: `${eventNames[event.kind]} · ${formatDate(event.date)}`,
      hashes: event.evidence.map((pin) => pin.sha256),
    })),
    noEngineeringNote: events.some((item) => item.kind === 'engineering-proposal')
      ? ''
      : 'No engineering proposal is linked to this edition. Product changes require a separate benchmark and release decision.',
    history: editionsOf(r.id).map((item) => ({
      version: item.version,
      label: `Version ${item.version} · ${notices[item.notice]}`,
      dateLabel: formatDate(item.issued),
      href: versionUrl(item),
    })),
    removed: (entry.removed ?? []).map((item) => ({
      version: item.version,
      dateLabel: formatDate(item.issued),
    })),
    related: studies
      .filter((item) => item.report.id !== id)
      .map((item) => ({ id: item.report.id, title: titleOf(item.report), href: url(item) })),
  };

  if (r.status === 'proposed') {
    return { ...base, question: r.question };
  }
  if (r.status === 'active') {
    return { ...base, question: r.question, hypothesis: r.hypothesis };
  }
  if (r.status === 'withdrawn') {
    return base;
  }

  const first = r.panel[0];
  const s = r.result;
  return {
    ...base,
    question: r.question,
    hypothesis: r.hypothesis,
    alternative: r.alternative,
    conditionLabel: labels[r.condition],
    conditionIntro: `Insert one synthetic record ${descriptions[r.condition]}. A local edit shifts flat block boundaries. Content-defined segmentation can realign, though a trailing edit can invalidate the final partial segment.`,
    methodIntro:
      'Generate eight deterministic synthetic record logs with a 32-bit linear congruential generator and evaluate the separate checked-in fixture independently. Verify parity between direct and incremental probe traces, the golden reference vector, and full link conservation.',
    methodRule:
      'Average the eight synthetic differences with equal weight. Support H₁ if every seven-input leave-one-out mean stays strictly positive. Reject it if every such mean is zero or negative. Otherwise mark the result inconclusive.',
    ...(first
      ? {
          firstSeedNote: `For seed ${first.seed}, (${formatNumber(first.structured)} − ${formatNumber(first.flat)}) / ${formatNumber(first.length)} = ${points(first.delta)}. One percentage point is 0.01 on this scale.`,
        }
      : {}),
    outcomeText: outcome(r),
    meanSummary: `The mean difference was ${points(s.mean_delta)} (exact ratio ${s.mean_delta}). Individual synthetic differences ranged from ${s.range.map(points).join(' to ')}.`,
    sensitivitySummary: `Running means for two, four, and eight inputs were ${s.prefix_means.map(points).join(', ')}. Leave-one-out means ranged from ${s.leave_one_out_range.map(points).join(' to ')}. These are finite-panel sensitivity bounds, not population confidence intervals.`,
    reviewNote:
      reviewed(r) && r.reviewDate
        ? `On ${formatDate(r.reviewDate)}, a separate computational procedure reproduced the recorded decision.`
        : 'This edition has no published independent reproduction.',
    limits: r.limits,
    conclusionText:
      s.verdict === 'accepted'
        ? 'Structured verification preserved more verified links on average under the tested condition. This does not establish an advantage for every workload.'
        : s.verdict === 'rejected'
          ? 'The positive-mean hypothesis failed its preregistered test. These cases refute a universal advantage for structured verification.'
          : 'The predeclared decision rule did not distinguish the competing explanations.',
    sourceUrl: r.source.url,
    manifestHref: manifestUrl(entry),
    checksumRows: [
      ['Original experimental manifest', r.manifestSha256],
      ['Primary source digest', r.source.paperSha256],
      ...Object.entries(r.evidence).map(([key, pin]) => [key, pin.sha256] as [string, string]),
    ],
    panelRows: toPanelRows(r),
    contextRows: toContextRows(r),
  };
}

export function getResearchRevisionData(): { revision: string } {
  return { revision: verifiedCatalog.revision };
}

export function getResearchOverviewData(): OverviewView {
  return buildResearchOverview(verifiedCatalog);
}

export function getResearchFindingsData(): { items: FindingView[] } {
  return buildResearchFindings(verifiedCatalog);
}

export function getResearchExperimentsData(): ExperimentsView {
  return buildResearchExperiments(verifiedCatalog);
}

export function getResearchTimelineData(): TimelineView {
  return buildResearchTimeline(verifiedCatalog);
}

export function getResearchRoadmapData(): RoadmapView {
  return buildResearchRoadmap(verifiedCatalog);
}

export function getResearchReportData(id: string, version?: string): ReportView | null {
  return buildReportView(id, version, verifiedCatalog);
}
