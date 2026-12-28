import {
  getOverview,
  listEvidence,
  listLeads,
  listPeople,
  listTimeline,
} from '#/features/console/data/getters';

export type CaseSource = {
  id: string;
  area: 'Overview' | 'Timeline' | 'Evidence' | 'Leads' | 'People';
  label: string;
  text: string;
  detail: string;
};

export const prompts = [
  { command: '/summary', question: 'Summarize the case findings' },
  { command: '/timeline', question: 'Build a timeline of this case' },
  { command: '/gaps', question: 'What gaps remain in the evidence?' },
  { command: '/leads', question: 'Show open leads and their owners' },
];

export function caseSources(caseId: string): CaseSource[] {
  const overview = getOverview(caseId);
  if (!overview) return [];
  const { assistant } = overview;
  return [
    ...assistant.findings.map(
      (item, i): CaseSource => ({
        id: item.id,
        area: 'Overview',
        label: `Finding ${i + 1}`,
        text: item.text,
        detail: [assistant.runLabel, ...item.tags].join(' · '),
      }),
    ),
    ...listTimeline(caseId).map(
      (item): CaseSource => ({
        id: item.id,
        area: 'Timeline',
        label: item.atLabel,
        text: item.summary,
        detail: item.kind,
      }),
    ),
    ...listEvidence(caseId)
      .filter((item) => item.custody !== 'sealed')
      .map(
        (item): CaseSource => ({
          id: item.id,
          area: 'Evidence',
          label: item.id.toUpperCase(),
          text: item.label,
          detail: `${item.kind} · ${item.custody}`,
        }),
      ),
    ...listPeople(caseId).map(
      (item): CaseSource => ({
        id: item.id,
        area: 'People',
        label: item.name,
        text: item.notes,
        detail: item.role,
      }),
    ),
    ...listLeads(caseId).map(
      (item): CaseSource => ({
        id: item.id,
        area: 'Leads',
        label: item.owner,
        text: item.title,
        detail: item.column,
      }),
    ),
  ];
}

export function selectedSources(sources: CaseSource[], ids: string[]) {
  return ids.flatMap((id) => {
    const source = sources.find((item) => item.id === id);
    return source ? [source] : [];
  });
}

export function sourceText(source: CaseSource) {
  return `${source.area} · ${source.label} · ${source.detail}\n${source.text}`;
}

const decisions =
  /\b(approve|accept (?:the )?finding|sign|issue (?:a |the |this )?(?:warrant|order|subpoena)|reject|arrest|convict|prosecute|disseminate|indict|charge|unseal|elevate|guilty|probable cause|close (the |this )?case|name (a |the )?suspect)\b/i;
const filler = new Set(
  'what how are was were can who here show tell has have please when which about there this that these those why case did does the and any with for from more than into happened explain lead leads evidence people owner owners owns open their list all log records'.split(
    ' ',
  ),
);

function words(text: string) {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function matches(sources: CaseSource[], question: string, previous: string[]) {
  const q = question.toLowerCase();
  const reference = /\b(source|finding)\s*#?(\d+)\b/.exec(q);
  if (reference) {
    const number = Number(reference[2]);
    const id = reference[1] === 'source' ? previous[number - 1] : `finding-${number}`;
    return sources.filter((s) => s.id === id);
  }
  if (/\b(timeline|chronology|chronological)\b/.test(q))
    return sources.filter((s) => s.area === 'Timeline');
  if (/\b(gaps?|unsupported|unexplained|missing)\b/.test(q)) {
    return sources.filter((s) => s.area === 'Overview' && /unsupported|no record/i.test(s.text));
  }
  if (
    /\b(summary|summarize|briefing|overview|findings)\b/.test(q) &&
    /\b(case|findings|summary|overview)\b/.test(q)
  ) {
    return sources.filter((s) => s.area === 'Overview');
  }
  const category = /\bleads?\b/.test(q)
    ? 'Leads'
    : /\bpeople\b/.test(q)
      ? 'People'
      : /\bevidence\b/.test(q)
        ? 'Evidence'
        : undefined;
  const candidates = category
    ? sources.filter(
        (s) =>
          s.area === category &&
          !(category === 'Leads' && /\bopen\b/.test(q) && s.detail === 'done'),
      )
    : sources;
  const terms = [...new Set(words(q).filter((w) => w.length > 2 && !filler.has(w)))];
  if (!terms.length) {
    if (
      previous.length &&
      /\b(that|those|this|these|them|it|more)\b/.test(q) &&
      !q.includes('this case')
    ) {
      return selectedSources(candidates, previous);
    }
    return category ? candidates : [];
  }
  return candidates
    .map((source) => {
      const tokens = new Set(words(sourceText(source)));
      const score =
        terms.reduce((n, t) => n + Number(tokens.has(t)), 0) + (q.includes(source.id) ? 5 : 0);
      return { source, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((item) => item.source);
}

export type SearchAnswer = { kind: 'review' | 'records' | 'empty'; ids: string[] };

export function searchCase(
  sources: CaseSource[],
  question: string,
  scope: string[],
  previous: string[] = [],
): SearchAnswer {
  if (decisions.test(question)) return { kind: 'review', ids: [] };
  const prompt =
    prompts.find((p) => p.command === question.trim().toLowerCase())?.question ?? question;
  const result = scope.length
    ? selectedSources(sources, [...new Set(scope)])
    : matches(sources, prompt, previous);
  return { kind: result.length ? 'records' : 'empty', ids: result.map((s) => s.id) };
}
