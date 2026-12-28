/**
 * Shared TypeScript contracts, validators, and pure helpers for the
 * policy-gated treg OSINT connector across web console and desktop harness.
 */

const TREG_OPERATIONS = [
  'peopleSearch',
  'peopleEnrich',
  'identityResolve',
  'emailVerify',
  'companyEnrich',
  'companyAutocompleteFree',
  'domainWhois',
  'webSearch',
] as const;
export type TregOperation = (typeof TREG_OPERATIONS)[number];

const TREG_ROUTE_VARIANTS = ['pro', 'flash'] as const;
export type TregRouteVariant = (typeof TREG_ROUTE_VARIANTS)[number];

const TREG_SURFACES = [
  'console-people',
  'console-person',
  'console-intelligence',
  'desktop-harness',
] as const;
export type TregSurface = (typeof TREG_SURFACES)[number];

export type TregResearchRequest = {
  operation: TregOperation;
  surface: TregSurface;
  routeVariant: TregRouteVariant;
  caseId?: string | undefined;
  subjectId?: string | undefined;
  query?: string | undefined;
  fullName?: string | undefined;
  email?: string | undefined;
  linkedinUrl?: string | undefined;
  domain?: string | undefined;
  companyDomain?: string | undefined;
  title?: string | undefined;
  location?: string | undefined;
  limit?: number | undefined;
  maxCostUsd?: number | undefined;
};

export type TregResearchRecord = {
  id: string;
  title: string;
  subtitle: string | null;
  summary: string | null;
  url: string | null;
  email: string | null;
  emailVerdict: string | null;
  domain: string | null;
  sourceLabel: string;
};

export type TregResearchStatus =
  | 'ok'
  | 'empty'
  | 'unconfigured'
  | 'invalidRequest'
  | 'policyBlocked'
  | 'optedOut'
  | 'budgetExceeded'
  | 'upstreamError';

export type TregResearchResponse = {
  ok: boolean;
  status: TregResearchStatus;
  operation: TregOperation;
  endpointId: string;
  servedBy: string | null;
  callId: string | null;
  costMicro: number | null;
  resultState: string | null;
  optedOutRows: number;
  verificationVerdict: string | null;
  domainMatch: boolean | null;
  epistemicStatus: 'reported';
  requiresHumanReview: true;
  message: string;
  records: TregResearchRecord[];
  rawPreview: string | null;
  fetchedAt: string;
};

export type TregConnectorStatus = {
  configured: boolean;
  baseUrl: string;
  maxCostUsd: number;
  note: string;
};

type ValidationIssue = {
  path: string[];
  message: string;
};

type SafeParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: ValidationIssue[] } };

const TREG_OPERATION_SET = new Set<string>(TREG_OPERATIONS);
const TREG_ROUTE_VARIANT_SET = new Set<string>(TREG_ROUTE_VARIANTS);
const TREG_SURFACE_SET = new Set<string>(TREG_SURFACES);
const PLACEHOLDER_VALUES = new Set(['n/a', 'na', 'unknown', 'none', '-', '--', 'null', 'nil']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return false;
  return PLACEHOLDER_VALUES.has(value.trim().toLowerCase());
}

function cleanOptionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function safeParseTregResearchRequest(input: unknown): SafeParseResult<TregResearchRequest> {
  const issues: ValidationIssue[] = [];
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return {
      success: false,
      error: { issues: [{ path: [], message: 'Invalid research request.' }] },
    };
  }
  const raw = input as Record<string, unknown>;

  if (typeof raw.operation !== 'string' || !TREG_OPERATION_SET.has(raw.operation)) {
    issues.push({ path: ['operation'], message: 'Select a valid research operation.' });
  }

  let surface: TregSurface = 'console-intelligence';
  if (raw.surface !== undefined) {
    if (typeof raw.surface !== 'string' || !TREG_SURFACE_SET.has(raw.surface)) {
      issues.push({ path: ['surface'], message: 'Invalid research surface.' });
    } else {
      surface = raw.surface as TregSurface;
    }
  }

  let routeVariant: TregRouteVariant = 'pro';
  if (raw.routeVariant !== undefined) {
    if (typeof raw.routeVariant !== 'string' || !TREG_ROUTE_VARIANT_SET.has(raw.routeVariant)) {
      issues.push({ path: ['routeVariant'], message: 'Invalid routing profile.' });
    } else {
      routeVariant = raw.routeVariant as TregRouteVariant;
    }
  }

  const readBoundedText = (field: string): string | undefined => {
    const cleaned = cleanOptionalText(raw[field]);
    if (cleaned !== undefined && cleaned.length > 300) {
      issues.push({ path: [field], message: `${field} must be 300 characters or fewer.` });
      return undefined;
    }
    return cleaned;
  };

  const caseId = readBoundedText('caseId');
  const subjectId = readBoundedText('subjectId');
  const query = readBoundedText('query');
  const fullName = readBoundedText('fullName');
  const domain = readBoundedText('domain');
  const companyDomain = readBoundedText('companyDomain');
  const title = readBoundedText('title');
  const location = readBoundedText('location');

  const email = cleanOptionalText(raw.email);
  if (email !== undefined && (email.length > 254 || !EMAIL_PATTERN.test(email))) {
    issues.push({ path: ['email'], message: 'Enter a valid email address.' });
  }

  const linkedinUrl = cleanOptionalText(raw.linkedinUrl);
  if (linkedinUrl !== undefined && (linkedinUrl.length > 500 || !isValidUrl(linkedinUrl))) {
    issues.push({ path: ['linkedinUrl'], message: 'Enter a valid LinkedIn URL.' });
  }

  let limit: number | undefined;
  if (raw.limit !== undefined) {
    if (
      typeof raw.limit !== 'number' ||
      !Number.isInteger(raw.limit) ||
      raw.limit < 1 ||
      raw.limit > 25
    ) {
      issues.push({ path: ['limit'], message: 'Limit must be an integer between 1 and 25.' });
    } else {
      limit = raw.limit;
    }
  }

  let maxCostUsd: number | undefined;
  if (raw.maxCostUsd !== undefined) {
    if (
      typeof raw.maxCostUsd !== 'number' ||
      !Number.isFinite(raw.maxCostUsd) ||
      raw.maxCostUsd < 0 ||
      raw.maxCostUsd > 1
    ) {
      issues.push({
        path: ['maxCostUsd'],
        message: 'Max cost must be a number between 0 and 1 USD.',
      });
    } else {
      maxCostUsd = raw.maxCostUsd;
    }
  }

  if (issues.length > 0) {
    return { success: false, error: { issues } };
  }

  const req: TregResearchRequest = {
    operation: raw.operation as TregOperation,
    surface,
    routeVariant,
    ...(caseId !== undefined ? { caseId } : {}),
    ...(subjectId !== undefined ? { subjectId } : {}),
    ...(query !== undefined ? { query } : {}),
    ...(fullName !== undefined ? { fullName } : {}),
    ...(email !== undefined ? { email } : {}),
    ...(linkedinUrl !== undefined ? { linkedinUrl } : {}),
    ...(domain !== undefined ? { domain } : {}),
    ...(companyDomain !== undefined ? { companyDomain } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(location !== undefined ? { location } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(maxCostUsd !== undefined ? { maxCostUsd } : {}),
  };

  const checkPlaceholder = (
    field: 'query' | 'fullName' | 'domain' | 'companyDomain' | 'title' | 'location',
    val: string | undefined,
  ) => {
    if (isPlaceholder(val)) {
      issues.push({
        path: [field],
        message: `Provide a real value instead of placeholder "${val}".`,
      });
    }
  };

  checkPlaceholder('query', req.query);
  checkPlaceholder('fullName', req.fullName);
  checkPlaceholder('domain', req.domain);
  checkPlaceholder('companyDomain', req.companyDomain);
  checkPlaceholder('title', req.title);
  checkPlaceholder('location', req.location);

  switch (req.operation) {
    case 'peopleSearch': {
      if (!req.query && !req.fullName && !req.companyDomain && !req.title) {
        issues.push({
          path: ['query'],
          message: 'Enter a query, full name, company domain, or job title.',
        });
      }
      break;
    }
    case 'peopleEnrich': {
      const hasNameAndDomain = Boolean(req.fullName && (req.domain ?? req.companyDomain));
      if (!req.email && !req.linkedinUrl && !hasNameAndDomain) {
        issues.push({
          path: ['email'],
          message: 'Provide an email, LinkedIn URL, or full name together with a company domain.',
        });
      }
      break;
    }
    case 'identityResolve':
    case 'emailVerify': {
      if (!req.email) {
        issues.push({
          path: ['email'],
          message: 'Enter a valid email address.',
        });
      }
      break;
    }
    case 'companyEnrich': {
      if (!req.domain && !req.companyDomain && !req.query) {
        issues.push({
          path: ['domain'],
          message: 'Provide a company domain or name.',
        });
      }
      break;
    }
    case 'companyAutocompleteFree': {
      if (!req.query) {
        issues.push({
          path: ['query'],
          message: 'Enter a company name or domain prefix.',
        });
      } else if (req.query.length > 100) {
        issues.push({
          path: ['query'],
          message: 'Company autocomplete query must be 100 characters or fewer.',
        });
      }
      break;
    }
    case 'domainWhois': {
      if (!req.domain && !req.companyDomain) {
        issues.push({
          path: ['domain'],
          message: 'Enter a domain name (for example, example.com).',
        });
      }
      break;
    }
    case 'webSearch': {
      if (!req.query) {
        issues.push({
          path: ['query'],
          message: 'Enter a search query.',
        });
      }
      break;
    }
  }

  if (issues.length > 0) {
    return { success: false, error: { issues } };
  }

  return { success: true, data: req };
}

export const tregResearchRequestSchema = {
  safeParse: safeParseTregResearchRequest,
  parse(input: unknown): TregResearchRequest {
    const res = safeParseTregResearchRequest(input);
    if (!res.success) {
      throw new Error(res.error.issues[0]?.message ?? 'Invalid treg research request.');
    }
    return res.data;
  },
};

export type TregOperationMeta = {
  id: TregOperation;
  label: string;
  description: string;
  costHint: string;
  supportsRouteVariant: boolean;
  isFree: boolean;
};

export const TREG_OPERATION_META: Record<TregOperation, TregOperationMeta> = {
  peopleSearch: {
    id: 'peopleSearch',
    label: 'People search',
    description: 'Search public professional profiles by description, name, domain, or title.',
    costHint: 'Routed · variable (capped)',
    supportsRouteVariant: true,
    isFree: false,
  },
  peopleEnrich: {
    id: 'peopleEnrich',
    label: 'Enrich person',
    description: 'Enrich a person profile from email, LinkedIn URL, or name + company domain.',
    costHint: 'Routed · ~$0.0009+ (capped)',
    supportsRouteVariant: true,
    isFree: false,
  },
  identityResolve: {
    id: 'identityResolve',
    label: 'Reverse email → LinkedIn',
    description: 'Resolve a work email address to a linked professional profile.',
    costHint: 'Routed · ~$0.04 on hit',
    supportsRouteVariant: false,
    isFree: false,
  },
  emailVerify: {
    id: 'emailVerify',
    label: 'Verify email',
    description: 'Check whether an email address is deliverable, invalid, or catch-all.',
    costHint: 'Routed · ~$0.0008 (capped)',
    supportsRouteVariant: false,
    isFree: false,
  },
  companyEnrich: {
    id: 'companyEnrich',
    label: 'Enrich company',
    description: 'Look up firmographics, domain details, and linked profiles for an organization.',
    costHint: 'Routed · ~$0.0007+ (capped)',
    supportsRouteVariant: false,
    isFree: false,
  },
  companyAutocompleteFree: {
    id: 'companyAutocompleteFree',
    label: 'Company autocomplete (free)',
    description: 'Match company names and domains on the verified $0.00 public route.',
    costHint: '$0.00 free route',
    supportsRouteVariant: false,
    isFree: true,
  },
  domainWhois: {
    id: 'domainWhois',
    label: 'Domain WHOIS',
    description: 'Retrieve registrar, creation, and update dates from the domain registry.',
    costHint: '~$0.00064 per call',
    supportsRouteVariant: false,
    isFree: false,
  },
  webSearch: {
    id: 'webSearch',
    label: 'Open-web search',
    description: 'Search live open-web results with structured snippets via routed providers.',
    costHint: 'Routed · ~$0.0009+ (capped)',
    supportsRouteVariant: false,
    isFree: false,
  },
};

/** Normalize roster-style `"Last, First M."` names to `"First M. Last"` for lookups. */
export function normalizePersonNameForLookup(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx <= 0) return trimmed;
  const last = trimmed.slice(0, commaIdx).trim();
  const rest = trimmed.slice(commaIdx + 1).trim();
  if (!last || !rest) return trimmed;
  return `${rest} ${last}`;
}

/** Sanitize a single `X-Treg-Meta` value (letters, digits, `. _ - :`, no emails, <= 128 chars). */
export function sanitizeTregMetaValue(raw: string): string {
  const withoutEmails = raw.replace(/@/g, '_');
  const cleaned = withoutEmails.replace(/[^A-Za-z0-9._:-]/g, '_').replace(/_+/g, '_');
  const trimmed = cleaned.replace(/^_+|_+$/g, '').slice(0, 128);
  return trimmed.length > 0 ? trimmed : 'unknown';
}

/** Build a compliant `X-Treg-Meta` header attributing calls by case, subject, and surface. */
export function buildTregMetaHeader(meta: {
  caseId?: string | undefined;
  subjectId?: string | undefined;
  surface: TregSurface;
}): string {
  const pairs: string[] = [`surface=${sanitizeTregMetaValue(meta.surface)}`];
  if (meta.caseId) {
    pairs.push(`case=${sanitizeTregMetaValue(meta.caseId)}`);
  }
  if (meta.subjectId) {
    pairs.push(`subject=${sanitizeTregMetaValue(meta.subjectId)}`);
  }
  return pairs.slice(0, 5).join(', ');
}

/** Format integer micro-USD charges cleanly for investigator UI. */
export function formatMicroUsd(micro: number | null): string {
  if (micro === null || !Number.isFinite(micro)) return '—';
  if (micro === 0) return '$0.00';
  const usd = micro / 1_000_000;
  if (usd < 0.01) return `$${usd.toFixed(6).replace(/0+$/, '')}`;
  return `$${usd.toFixed(4)}`;
}

export type TregEndpointSpec = {
  method: 'GET' | 'POST';
  endpointId: string;
  pathSegment: string;
  queryParams?: Record<string, string>;
  body?: Record<string, unknown>;
  isFree: boolean;
};

/** Resolve a validated research request into the exact treg catalog HTTP call specification. */
export function resolveTregEndpointSpec(req: TregResearchRequest): TregEndpointSpec {
  const variantSuffix = req.routeVariant === 'flash' ? ':flash' : '';
  switch (req.operation) {
    case 'peopleSearch': {
      const body: Record<string, unknown> = { limit: req.limit ?? 10 };
      if (req.query) body.q = req.query;
      if (req.fullName) body.full_name = req.fullName;
      if (req.companyDomain ?? req.domain) body.company_domain = req.companyDomain ?? req.domain;
      if (req.title) body.title = req.title;
      if (req.location) body.location = req.location;
      return {
        method: 'POST',
        endpointId: 'treg.people.search',
        pathSegment: `treg.people.search${variantSuffix}`,
        body,
        isFree: false,
      };
    }
    case 'peopleEnrich': {
      const body: Record<string, unknown> = {};
      if (req.fullName) body.full_name = req.fullName;
      if (req.email) body.email = req.email;
      if (req.linkedinUrl) body.linkedin_url = req.linkedinUrl;
      if (req.domain ?? req.companyDomain) body.domain = req.domain ?? req.companyDomain;
      return {
        method: 'POST',
        endpointId: 'treg.people.enrich',
        pathSegment: `treg.people.enrich${variantSuffix}`,
        body,
        isFree: false,
      };
    }
    case 'identityResolve':
      return {
        method: 'POST',
        endpointId: 'treg.people.identity.resolve',
        pathSegment: 'treg.people.identity.resolve',
        body: { email: req.email },
        isFree: false,
      };
    case 'emailVerify':
      return {
        method: 'POST',
        endpointId: 'treg.people.email.verify',
        pathSegment: 'treg.people.email.verify',
        body: { email: req.email },
        isFree: false,
      };
    case 'companyEnrich': {
      const body: Record<string, unknown> = {};
      if (req.domain ?? req.companyDomain) body.domain = req.domain ?? req.companyDomain;
      if (req.query) body.name = req.query;
      return {
        method: 'POST',
        endpointId: 'treg.companies.enrich',
        pathSegment: 'treg.companies.enrich',
        body,
        isFree: false,
      };
    }
    case 'companyAutocompleteFree':
      return {
        method: 'GET',
        endpointId: 'companyenrich.companies.autocomplete',
        pathSegment: 'companyenrich.companies.autocomplete:free',
        queryParams: { query: req.query ?? '' },
        isFree: true,
      };
    case 'domainWhois':
      return {
        method: 'POST',
        endpointId: 'crawl4ai.domains.whois.lookup',
        pathSegment: 'crawl4ai.domains.whois.lookup',
        body: { domain: req.domain ?? req.companyDomain },
        isFree: false,
      };
    case 'webSearch':
      return {
        method: 'POST',
        endpointId: 'treg.web.search',
        pathSegment: 'treg.web.search',
        body: { q: req.query, limit: req.limit ?? 10 },
        isFree: false,
      };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function joinParts(parts: Array<string | null>): string | null {
  const nonEmpty = parts.filter((p): p is string => p !== null && p.length > 0);
  return nonEmpty.length > 0 ? nonEmpty.join(' · ') : null;
}

function normalizeRow(
  row: Record<string, unknown>,
  index: number,
  sourceLabel: string,
  fallbackVerdict: string | null,
): TregResearchRecord {
  const title =
    readString(row, ['full_name', 'name', 'title', 'domain', 'email', 'company_name']) ??
    `Record ${index + 1}`;
  const subtitle = joinParts([
    readString(row, ['job_title', 'headline', 'role', 'registrar']),
    readString(row, ['company', 'company_name', 'organization', 'industry']),
    readString(row, ['location', 'country', 'city']),
  ]);
  const summary = readString(row, ['summary', 'description', 'snippet', 'bio', 'status']);
  const url = readString(row, ['linkedin_url', 'url', 'website', 'page_url', 'profile_url']);
  const email = readString(row, ['email', 'work_email']);
  const emailVerdict =
    readString(row, ['email_status', 'verdict', 'status']) ??
    (email || title.includes('@') ? fallbackVerdict : null);
  const domain = readString(row, ['domain', 'company_domain']);
  const id =
    readString(row, ['id', 'linkedin_url', 'url', 'domain', 'email']) ?? `row-${index + 1}`;

  return {
    id,
    title,
    subtitle,
    summary,
    url,
    email,
    emailVerdict,
    domain,
    sourceLabel,
  };
}

function buildBoundedPreview(payload: unknown): string | null {
  if (payload === null || payload === undefined) return null;
  try {
    const serialized = JSON.stringify(payload, null, 2);
    if (serialized.length <= 12_000) return serialized;
    return `${serialized.slice(0, 12_000)}\n… [truncated]`;
  } catch {
    return null;
  }
}

/** Normalize heterogeneous treg routed/direct JSON responses into bounded UI records. */
export function normalizeTregPayload(
  operation: TregOperation,
  payload: unknown,
  servedByHeader: string | null = null,
): {
  records: TregResearchRecord[];
  verificationVerdict: string | null;
  domainMatch: boolean | null;
  rawPreview: string | null;
} {
  const root = asRecord(payload);
  if (!root) {
    return { records: [], verificationVerdict: null, domainMatch: null, rawPreview: null };
  }

  const tregMeta = asRecord(root._treg);
  const verification = tregMeta ? asRecord(tregMeta.verification) : null;
  const outputObj = asRecord(root.output);
  const servedBy =
    servedByHeader ?? (tregMeta ? readString(tregMeta, ['served_by']) : null) ?? operation;

  const verificationVerdict =
    (verification ? readString(verification, ['verdict']) : null) ??
    (operation === 'emailVerify' && outputObj
      ? readString(outputObj, ['verdict', 'status'])
      : null) ??
    (operation === 'emailVerify' ? readString(root, ['verdict', 'status']) : null);

  const rawDomainMatch = tregMeta ? tregMeta.domain_match : undefined;
  const domainMatch = typeof rawDomainMatch === 'boolean' ? rawDomainMatch : null;

  const records: TregResearchRecord[] = [];
  const candidateArrays = [
    outputObj?.people,
    outputObj?.results,
    outputObj?.items,
    root.items,
    root.results,
    root.people,
  ];
  const matchedList = candidateArrays.find(Array.isArray);

  if (matchedList) {
    matchedList.slice(0, 25).forEach((entry, index) => {
      const row = asRecord(entry);
      if (row) {
        records.push(normalizeRow(row, index, servedBy, verificationVerdict));
      }
    });
  } else if (outputObj && Object.keys(outputObj).length > 0) {
    const hasMeaningfulField =
      readString(outputObj, [
        'full_name',
        'name',
        'title',
        'domain',
        'email',
        'linkedin_url',
        'verdict',
        'status',
        'registrar',
      ]) !== null;
    if (hasMeaningfulField) {
      records.push(normalizeRow(outputObj, 0, servedBy, verificationVerdict));
    }
  } else if (Object.keys(root).length > 0) {
    const hasDirectField =
      readString(root, ['domain', 'domainName', 'registrar', 'name', 'email', 'verdict']) !== null;
    if (hasDirectField) {
      records.push(
        normalizeRow(
          {
            ...root,
            name: readString(root, ['name', 'domainName', 'domain']),
          },
          0,
          servedBy,
          verificationVerdict,
        ),
      );
    }
  }

  return {
    records,
    verificationVerdict,
    domainMatch,
    rawPreview: buildBoundedPreview(payload),
  };
}
