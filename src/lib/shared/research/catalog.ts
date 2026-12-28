// Pure client-safe public research catalog parser. Server entrypoints import
// #/lib/server/research-catalog to enforce SHA-256 verification via node:crypto.
import { z } from 'zod';
import raw from './catalog.json';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const studyId = z.string().regex(/^INV-RES-\d{4}$/);
const roundId = z.string().regex(/^INV-RES-\d{4}-R\d{2}$/);
const condition = z.enum(['custody', 'timeline', 'cross-ref']);
const ratio = z.string().regex(/^-?\d{1,12}(?:\/[1-9]\d{0,11})?$/);
const utc = z.iso.datetime();
const sourcePin = z.strictObject({
  bytes: z.int().positive(),
  git_commit: commit,
  sha256: hash,
});
const pair = z.strictObject({
  seed: z.int().nonnegative().nullable(),
  length: z.int().positive(),
  original: hash,
  edited: hash,
  structured: z.int().nonnegative(),
  flat: z.int().nonnegative(),
  delta: ratio,
});
const milestonesSchema = z.array(
  z.strictObject({
    kind: z.enum([
      'protocol-approval',
      'experiment-start',
      'failure',
      'review',
      'engineering-proposal',
      'product-improvement',
      'contradiction',
      'correction',
      'independent-verification',
    ]),
    date: z.iso.date(),
    evidence: z.array(sourcePin).min(1).max(8),
  }),
);
const version = z.string().regex(/^v?\d+\.\d+\.\d+$/);

const publishedSchema = z.strictObject({
  id: studyId,
  round: roundId,
  status: z.literal('completed'),
  condition,
  question: z.string().min(1),
  hypothesis: z.string().min(1),
  alternative: z.string().min(1),
  equation: z.string().min(1),
  limits: z.string().min(1),
  segmentLinks: z.int().positive(),
  commit,
  manifestSha256: hash,
  started: utc,
  completed: utc,
  reviewDate: z.iso.date().nullable(),
  hardware: z.strictObject({
    arch: z.enum(['AMD64', 'x86_64', 'arm64', 'aarch64']),
    threads: z.int().positive(),
    system: z.enum(['Windows', 'Linux', 'Darwin']),
    release: z.string().regex(/^[0-9]+(?:\.[0-9]+){0,3}(?:-[0-9]+(?:-generic)?)?$/),
  }),
  versions: z.strictObject({
    investigate: version,
    node: version,
    python: version,
    sqlite: version,
  }),
  source: z.strictObject({
    url: z.string().url(),
    paperSha256: hash,
  }),
  evidence: z.record(z.string(), sourcePin),
  panel: z.array(pair).length(9),
  milestones: milestonesSchema.optional(),
  result: z.strictObject({
    verdict: z.enum(['accepted', 'rejected', 'inconclusive']),
    mean_delta: ratio,
    fixture_delta: ratio,
    prefix_means: z.array(ratio).length(3),
    range: z.tuple([ratio, ratio]),
    leave_one_out_range: z.tuple([ratio, ratio]),
    counterexamples_to_strict_dominance: z.array(z.int().min(0).max(8)),
  }),
});

const reportSchema = z.discriminatedUnion('status', [
  publishedSchema,
  z.strictObject({ id: studyId, status: z.literal('withdrawn') }),
  z.strictObject({
    id: studyId,
    status: z.literal('active'),
    condition,
    round: roundId,
    question: z.string().min(1),
    hypothesis: z.string().min(1),
    milestones: milestonesSchema,
  }),
  z.strictObject({
    id: studyId,
    status: z.literal('proposed'),
    question: z.string().min(1),
  }),
]);

const citationSchema = z.strictObject({
  version: z.int().positive(),
  issued: utc,
  sha256: hash,
});

const editionSchema = citationSchema.extend({
  report: reportSchema,
  notice: z.enum(['initial', 'updated-evidence', 'correction', 'withdrawal']),
  removed: z.array(citationSchema).optional(),
});

const catalogSchema = z.strictObject({
  schema: z.literal(1),
  revision: hash,
  editions: z.array(editionSchema).min(1),
});

export type Report = z.infer<typeof reportSchema>;
export type Study = z.infer<typeof publishedSchema>;
export type Edition = z.infer<typeof editionSchema>;
export type Trial = Edition & { report: Study };
export type Milestone = z.infer<typeof milestonesSchema>[number];
export type Catalog = z.infer<typeof catalogSchema>;

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    }
    return item;
  });
}

export function parseCatalog(input: unknown): Catalog {
  const parsed = catalogSchema.parse(input);
  const latestByStudy = new Map<string, Edition>();
  for (const entry of parsed.editions) {
    const r = entry.report;
    if (
      (latestByStudy.get(r.id)?.version ?? 0) >= entry.version ||
      ('round' in r && !r.round.startsWith(`${r.id}-`)) ||
      (r.status === 'withdrawn') !== (entry.notice === 'withdrawal') ||
      (r.status === 'withdrawn') !== Boolean(entry.removed?.length) ||
      (r.status === 'withdrawn' && latestByStudy.has(r.id))
    ) {
      throw new Error('Invalid public research edition');
    }
    latestByStudy.set(r.id, entry);
  }
  return parsed;
}

export const catalog: Catalog = parseCatalog(raw);

const current = new Map<string, Edition>();
for (const entry of catalog.editions) {
  current.set(entry.report.id, entry);
}

export const all: Edition[] = Array.from(current.values());
export const studies: Trial[] = all.filter((e): e is Trial => e.report.status === 'completed');
export const proposals: Edition[] = all.filter((e) => e.report.status === 'proposed');
export const active: Edition[] = all.filter((e) => e.report.status === 'active');

export function editionsOf(key: string): Edition[] {
  return catalog.editions.filter((e) => e.report.id === key);
}

export function lookup(key: string, ver?: string): Edition | undefined {
  return ver === undefined
    ? current.get(key)
    : editionsOf(key).find((e) => String(e.version) === ver);
}
