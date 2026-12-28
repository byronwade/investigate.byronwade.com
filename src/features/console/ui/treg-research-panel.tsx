'use client';

import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import type * as React from 'react';
import { useId, useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { Separator } from '#/components/ui/separator';
import { consoleActionClass } from '#/features/console/ui/console-action';
import { SectionHeader } from '#/features/console/ui/section-header';
import { StatusDot } from '#/features/console/ui/status-dot';
import {
  formatMicroUsd,
  TREG_OPERATION_META,
  type TregConnectorStatus,
  type TregOperation,
  type TregResearchRequest,
  type TregResearchResponse,
  type TregRouteVariant,
  type TregSurface,
  tregResearchRequestSchema,
} from '#/lib/shared/treg-research';

const DEFAULT_OPERATIONS: TregOperation[] = [
  'peopleSearch',
  'peopleEnrich',
  'identityResolve',
  'emailVerify',
  'companyEnrich',
  'companyAutocompleteFree',
  'domainWhois',
  'webSearch',
];

function verdictTone(verdict: string | null): 'ok' | 'warn' | 'danger' | 'muted' {
  switch (verdict?.toLowerCase()) {
    case 'valid':
    case 'verified':
      return 'ok';
    case 'invalid':
      return 'danger';
    case 'catch_all':
    case 'catchall':
    case 'accept_all':
    case 'risky':
      return 'warn';
    default:
      return 'muted';
  }
}

export function TregResearchPanel({
  surface,
  caseId,
  subjectId,
  allowedOperations = DEFAULT_OPERATIONS,
  defaultOperation,
  initialFullName = '',
  initialQuery = '',
  initialDomain = '',
  status,
  onRunResearch,
  title = 'External OSINT research (treg)',
}: {
  surface: TregSurface;
  caseId?: string | undefined;
  subjectId?: string | undefined;
  allowedOperations?: TregOperation[];
  defaultOperation?: TregOperation;
  initialFullName?: string;
  initialQuery?: string;
  initialDomain?: string;
  status?: TregConnectorStatus | undefined;
  onRunResearch?: ((req: TregResearchRequest) => Promise<TregResearchResponse>) | undefined;
  title?: string;
}): React.JSX.Element {
  const firstOp = defaultOperation ?? allowedOperations[0] ?? 'peopleSearch';
  const [operation, setOperation] = useState<TregOperation>(firstOp);
  const [routeVariant, setRouteVariant] = useState<TregRouteVariant>('pro');
  const [query, setQuery] = useState(initialQuery);
  const [fullName, setFullName] = useState(initialFullName);
  const [email, setEmail] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [domain, setDomain] = useState(initialDomain);
  const [jobTitle, setJobTitle] = useState('');
  const [location, setLocation] = useState('');
  const [maxCostUsd, setMaxCostUsd] = useState(
    status ? Math.min(status.maxCostUsd, 0.05).toFixed(2) : '0.05',
  );

  const [pending, setPending] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<TregResearchResponse | null>(null);

  const formId = useId();
  const opMeta = TREG_OPERATION_META[operation];
  const configured = status?.configured ?? false;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setValidationError(null);

    const parsedCost = Number.parseFloat(maxCostUsd);
    const candidate = {
      operation,
      surface,
      routeVariant,
      caseId,
      subjectId,
      query,
      fullName,
      email,
      linkedinUrl,
      domain,
      companyDomain: operation === 'peopleSearch' ? domain : undefined,
      title: jobTitle,
      location,
      limit: 10,
      maxCostUsd: Number.isFinite(parsedCost) ? parsedCost : undefined,
    };

    const validated = tregResearchRequestSchema.safeParse(candidate);
    if (!validated.success) {
      setValidationError(validated.error.issues[0]?.message ?? 'Check your search inputs.');
      return;
    }

    if (!onRunResearch) {
      setValidationError(
        'Server research action is unavailable in this view. Open the route via the TanStack Start server.',
      );
      return;
    }

    setPending(true);
    setResult(null);
    try {
      const response = await onRunResearch(validated.data);
      setResult(response);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'External research request failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label={title} className="space-y-3">
      <SectionHeader
        title={title}
        hint={
          <span className="inline-flex items-center gap-2 text-[12px] text-[var(--console-muted)]">
            <StatusDot tone={configured ? 'ok' : 'warn'} />
            <span>{configured ? 'Configured' : 'Server token required'}</span>
          </span>
        }
      />

      <div className="console-panel console-panel-pad space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--console-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="rounded-md text-[11px]">
              Reported · human review required
            </Badge>
            <Badge variant="secondary" className="rounded-md text-[11px]">
              {opMeta.costHint}
            </Badge>
          </div>
          {status ? (
            <span className="console-meta">Cap ceiling: ${status.maxCostUsd.toFixed(2)}/call</span>
          ) : null}
        </div>

        {!configured ? (
          <p className="flex items-start gap-2 rounded-[4px] border border-[var(--console-hairline)] bg-[var(--console-strip)] px-3 py-2 text-[12px] text-[var(--console-body)]">
            <span className="mt-1.5 shrink-0">
              <StatusDot tone="warn" />
            </span>
            <span>
              {status?.note ??
                'Set server-only TREG_TOKEN (org-scoped token) to enable live OSINT lookups. Never expose treg tokens in VITE_* client variables.'}
            </span>
          </p>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={`${formId}-op`}
                className="block text-[12px] font-medium text-[var(--console-ink)]"
              >
                Lookup operation
              </label>
              <select
                id={`${formId}-op`}
                value={operation}
                onChange={(e) => {
                  setOperation(e.target.value as TregOperation);
                  setValidationError(null);
                }}
                className="console-field min-h-10 w-full px-2 text-[13px]"
              >
                {allowedOperations.map((op) => (
                  <option key={op} value={op}>
                    {TREG_OPERATION_META[op].label}
                  </option>
                ))}
              </select>
            </div>

            {opMeta.supportsRouteVariant ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-variant`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  Routing profile
                </label>
                <select
                  id={`${formId}-variant`}
                  value={routeVariant}
                  onChange={(e) => setRouteVariant(e.target.value as TregRouteVariant)}
                  className="console-field min-h-10 w-full px-2 text-[13px]"
                >
                  <option value="pro">Pro (verified best answer)</option>
                  <option value="flash">Flash (lower cost, unverified)</option>
                </select>
              </div>
            ) : !opMeta.isFree ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-cap`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  Max cost (USD)
                </label>
                <Input
                  id={`${formId}-cap`}
                  type="number"
                  min="0"
                  max={status?.maxCostUsd ?? 1}
                  step="0.01"
                  value={maxCostUsd}
                  onChange={(e) => setMaxCostUsd(e.target.value)}
                  className="console-field min-h-10"
                />
              </div>
            ) : null}
          </div>

          <p className="text-[12px] text-[var(--console-muted)]">{opMeta.description}</p>

          <div className="grid gap-3 sm:grid-cols-2">
            {operation === 'peopleSearch' ||
            operation === 'companyAutocompleteFree' ||
            operation === 'webSearch' ||
            operation === 'companyEnrich' ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-query`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  {operation === 'companyAutocompleteFree'
                    ? 'Company name or domain prefix'
                    : operation === 'companyEnrich'
                      ? 'Company name'
                      : 'Search query'}
                </label>
                <Input
                  id={`${formId}-query`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={
                    operation === 'companyAutocompleteFree'
                      ? 'stripe'
                      : operation === 'companyEnrich'
                        ? 'Harbor Freight LLC'
                        : 'Role, organization, or keywords'
                  }
                  aria-invalid={Boolean(validationError)}
                  aria-describedby={validationError ? `${formId}-error` : undefined}
                  className="console-field min-h-10"
                />
              </div>
            ) : null}

            {operation === 'peopleSearch' || operation === 'peopleEnrich' ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-name`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  Full name
                </label>
                <Input
                  id={`${formId}-name`}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="First Last"
                  className="console-field min-h-10"
                />
              </div>
            ) : null}

            {operation === 'peopleEnrich' ||
            operation === 'identityResolve' ||
            operation === 'emailVerify' ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-email`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  Email address
                </label>
                <Input
                  id={`${formId}-email`}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="person@example.com"
                  aria-invalid={Boolean(validationError)}
                  aria-describedby={validationError ? `${formId}-error` : undefined}
                  className="console-field min-h-10"
                />
              </div>
            ) : null}

            {operation === 'peopleEnrich' ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-linkedin`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  LinkedIn URL
                </label>
                <Input
                  id={`${formId}-linkedin`}
                  type="url"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/in/..."
                  className="console-field min-h-10"
                />
              </div>
            ) : null}

            {operation === 'peopleSearch' ||
            operation === 'peopleEnrich' ||
            operation === 'companyEnrich' ||
            operation === 'domainWhois' ? (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-domain`}
                  className="block text-[12px] font-medium text-[var(--console-ink)]"
                >
                  Domain
                </label>
                <Input
                  id={`${formId}-domain`}
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder="example.com"
                  aria-invalid={Boolean(validationError)}
                  aria-describedby={validationError ? `${formId}-error` : undefined}
                  className="console-field min-h-10"
                />
              </div>
            ) : null}

            {operation === 'peopleSearch' ? (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor={`${formId}-title`}
                    className="block text-[12px] font-medium text-[var(--console-ink)]"
                  >
                    Job title filter
                  </label>
                  <Input
                    id={`${formId}-title`}
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="Director of Operations"
                    className="console-field min-h-10"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`${formId}-location`}
                    className="block text-[12px] font-medium text-[var(--console-ink)]"
                  >
                    Location filter
                  </label>
                  <Input
                    id={`${formId}-location`}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Seattle, United States"
                    className="console-field min-h-10"
                  />
                </div>
              </>
            ) : null}
          </div>

          {validationError ? (
            <p
              id={`${formId}-error`}
              role="alert"
              className="text-[12px] font-medium text-[var(--console-sensor)]"
            >
              {validationError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              size="sm"
              disabled={pending}
              className={`${consoleActionClass} min-h-10 gap-1.5`}
            >
              <MagnifyingGlass aria-hidden="true" weight="duotone" className="size-4" />
              {pending ? 'Running lookup…' : 'Run lookup'}
            </Button>
            {pending ? (
              <output aria-live="polite" className="text-[12px] text-[var(--console-muted)]">
                Querying treg with server-enforced cost cap…
              </output>
            ) : null}
          </div>
        </form>

        {result ? (
          <>
            <Separator className="bg-[var(--console-hairline)]" />
            <div className="space-y-3" aria-live="polite">
              {result.status === 'optedOut' ? (
                <p
                  role="alert"
                  className="rounded-[4px] border border-[var(--console-sensor)] bg-[var(--console-strip)] px-3 py-2 text-[12px] text-[var(--console-ink)]"
                >
                  {result.message}
                </p>
              ) : !result.ok ? (
                <p
                  role="alert"
                  className="rounded-[4px] border border-[var(--console-hairline)] bg-[var(--console-strip)] px-3 py-2 text-[12px] text-[var(--console-ink)]"
                >
                  {result.message}
                </p>
              ) : (
                <p className="text-[12px] text-[var(--console-body)]">{result.message}</p>
              )}

              <dl className="console-metric-strip">
                <div className="console-metric-cell space-y-0.5">
                  <dt className="console-meta">Epistemic</dt>
                  <dd className="text-[13px] font-medium text-[var(--console-ink)]">Reported</dd>
                </div>
                <div className="console-metric-cell space-y-0.5">
                  <dt className="console-meta">Provider</dt>
                  <dd className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                    {result.servedBy ?? result.endpointId}
                  </dd>
                </div>
                <div className="console-metric-cell space-y-0.5">
                  <dt className="console-meta">Cost</dt>
                  <dd className="text-[13px] font-medium text-[var(--console-ink)]">
                    {formatMicroUsd(result.costMicro)}
                  </dd>
                </div>
                <div className="console-metric-cell space-y-0.5">
                  <dt className="console-meta">Call ID</dt>
                  <dd className="truncate font-mono text-[12px] text-[var(--console-ink)]">
                    {result.callId ?? '—'}
                  </dd>
                </div>
              </dl>

              {result.optedOutRows > 0 ? (
                <p className="text-[12px] text-[var(--console-sensor)]">
                  {result.optedOutRows} row(s) omitted due to subject opt-out suppression.
                </p>
              ) : null}

              {result.domainMatch === false ? (
                <p className="text-[12px] text-[var(--console-sensor)]">
                  Domain mismatch detected — returned contact may belong to a former employer.
                </p>
              ) : null}

              {result.records.length > 0 ? (
                <ul className="console-list">
                  {result.records.map((rec) => (
                    <li key={rec.id} className="py-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                            {rec.title}
                          </p>
                          {rec.subtitle ? <p className="console-meta">{rec.subtitle}</p> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="rounded-md text-[10px]">
                            reported
                          </Badge>
                          {rec.emailVerdict ? (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--console-hairline)] px-2 py-0.5 text-[11px] text-[var(--console-ink)]">
                              <StatusDot tone={verdictTone(rec.emailVerdict)} />
                              {rec.emailVerdict}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {rec.summary ? (
                        <p className="mt-1 text-[12px] leading-5 text-[var(--console-body)]">
                          {rec.summary}
                        </p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px] text-[var(--console-muted)]">
                        {rec.email ? <span>{rec.email}</span> : null}
                        {rec.domain ? <span>{rec.domain}</span> : null}
                        {rec.url ? (
                          <a
                            href={rec.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--console-offence)] underline-offset-4 hover:underline"
                          >
                            Open source
                          </a>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {result.rawPreview ? (
                <details className="rounded-[4px] border border-[var(--console-hairline)] bg-[var(--console-strip)] p-2.5 text-[12px]">
                  <summary className="cursor-pointer font-medium text-[var(--console-ink)]">
                    Raw response preview
                  </summary>
                  <pre className="mt-2 max-h-60 overflow-auto font-mono text-[11px] leading-5 text-[var(--console-body)]">
                    {result.rawPreview}
                  </pre>
                </details>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
