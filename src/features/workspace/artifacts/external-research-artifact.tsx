'use client';

import { Globe } from '@phosphor-icons/react/dist/csr/Globe';
import type * as React from 'react';

import { Badge } from '#/components/ui/badge';
import { ScrollArea } from '#/components/ui/scroll-area';
import type { WorkspaceArtifactDto } from '#/lib/shared/harness-types';
import { formatMicroUsd, type TregResearchResponse } from '#/lib/shared/treg-research';

export function ExternalResearchArtifact({
  artifact,
}: {
  artifact: WorkspaceArtifactDto;
}): React.JSX.Element {
  const res = artifact.payloadJson as unknown as Partial<TregResearchResponse>;
  const records = Array.isArray(res.records) ? res.records : [];

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--console-hairline)] pb-2">
          <div className="flex items-center gap-2">
            <Globe
              aria-hidden="true"
              weight="duotone"
              className="size-4 text-[var(--console-muted)]"
            />
            <span className="text-[13px] font-semibold text-[var(--console-ink)]">
              {res.endpointId ?? artifact.title}
            </span>
          </div>
          <Badge variant="outline" className="rounded-md text-[10px]">
            reported · review required
          </Badge>
        </div>

        <dl className="console-metric-strip">
          <div className="console-metric-cell">
            <dt className="console-meta">Status</dt>
            <dd className="text-[13px] font-semibold">{res.status ?? 'unknown'}</dd>
          </div>
          <div className="console-metric-cell">
            <dt className="console-meta">Provider</dt>
            <dd className="truncate text-[13px] font-semibold">
              {res.servedBy ?? res.endpointId ?? '—'}
            </dd>
          </div>
          <div className="console-metric-cell">
            <dt className="console-meta">Cost</dt>
            <dd className="text-[13px] font-semibold">
              {formatMicroUsd(typeof res.costMicro === 'number' ? res.costMicro : null)}
            </dd>
          </div>
          <div className="console-metric-cell">
            <dt className="console-meta">Call ID</dt>
            <dd className="truncate font-mono text-[11px]">{res.callId ?? '—'}</dd>
          </div>
        </dl>

        {res.message ? (
          <p className="text-[12px] leading-5 text-[var(--console-body)]">{res.message}</p>
        ) : null}

        {typeof res.optedOutRows === 'number' && res.optedOutRows > 0 ? (
          <p className="text-[12px] text-[var(--console-sensor)]">
            {res.optedOutRows} row(s) omitted due to subject opt-out suppression.
          </p>
        ) : null}

        {res.domainMatch === false ? (
          <p className="text-[12px] text-[var(--console-sensor)]">
            Domain mismatch detected — returned contact may belong to a former employer.
          </p>
        ) : null}

        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">
            Returned records ({records.length})
          </h3>
          {records.length === 0 ? (
            <p className="text-[12px] text-[var(--console-muted)]">No matching records returned.</p>
          ) : (
            <ul className="console-list">
              {records.map((rec) => (
                <li key={rec.id} className="space-y-1 py-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                        {rec.title}
                      </p>
                      {rec.subtitle ? <p className="console-meta">{rec.subtitle}</p> : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline" className="rounded-md text-[10px]">
                        reported
                      </Badge>
                      {rec.emailVerdict ? (
                        <Badge variant="secondary" className="rounded-md text-[10px]">
                          {rec.emailVerdict}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  {rec.summary ? (
                    <p className="text-[12px] leading-5 text-[var(--console-body)]">
                      {rec.summary}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--console-muted)]">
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
          )}
        </section>

        {res.rawPreview ? (
          <details className="rounded-[4px] border border-[var(--console-hairline)] bg-[var(--console-strip)] p-2.5 text-[12px]">
            <summary className="cursor-pointer font-medium text-[var(--console-ink)]">
              Raw response preview
            </summary>
            <pre className="mt-2 max-h-60 overflow-auto font-mono text-[11px] leading-5 text-[var(--console-body)]">
              {typeof res.rawPreview === 'string'
                ? res.rawPreview
                : JSON.stringify(res.rawPreview, null, 2)}
            </pre>
          </details>
        ) : null}
      </div>
    </ScrollArea>
  );
}
