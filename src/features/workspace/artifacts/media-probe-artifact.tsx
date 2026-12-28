'use client';

import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Warning } from '@phosphor-icons/react/dist/csr/Warning';
import type * as React from 'react';

import { Badge } from '#/components/ui/badge';
import { ScrollArea } from '#/components/ui/scroll-area';
import type {
  MediaProbeResultDto,
  SearchResponseDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';

export function MediaProbeArtifact({
  artifact,
}: {
  artifact: WorkspaceArtifactDto;
}): React.JSX.Element {
  const probe = artifact.payloadJson as unknown as MediaProbeResultDto;
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const timestamps = Array.isArray(probe.timestamps) ? probe.timestamps : [];
  const conflicts = Array.isArray(probe.timestampConflicts) ? probe.timestampConflicts : [];

  return (
    <ScrollArea className="h-full">
      <div className="space-y-4 p-4">
        <div className="console-metric-strip">
          <div className="console-metric-cell">
            <span className="console-meta">Container</span>
            <span className="text-[13px] font-semibold">{probe.formatName ?? 'unknown'}</span>
          </div>
          <div className="console-metric-cell">
            <span className="console-meta">Duration</span>
            <span className="text-[13px] font-semibold">
              {typeof probe.durationSeconds === 'number'
                ? `${probe.durationSeconds.toFixed(2)} s`
                : '—'}
            </span>
          </div>
          <div className="console-metric-cell">
            <span className="console-meta">Streams</span>
            <span className="text-[13px] font-semibold">{streams.length}</span>
          </div>
          <div className="console-metric-cell">
            <span className="console-meta">Timestamp skew</span>
            <span className="text-[13px] font-semibold">{conflicts.length} conflict(s)</span>
          </div>
        </div>

        {conflicts.length > 0 ? (
          <div className="console-panel console-panel-pad space-y-2 border-[var(--console-sensor)]">
            <div className="flex items-center gap-2 text-[var(--console-sensor)]">
              <Warning aria-hidden="true" weight="duotone" className="size-4" />
              <span className="text-[12px] font-semibold">
                Conflicting timestamps preserved (never silently normalized)
              </span>
            </div>
            <ul className="space-y-1 text-[12px] text-[var(--console-ink)]">
              {conflicts.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">
            Documented timestamp sources
          </h3>
          <ul className="console-list">
            {timestamps.map((ts) => (
              <li key={`${ts.source}-${ts.value}`} className="console-row justify-between py-1.5">
                <span className="console-meta">{ts.source}</span>
                <span className="console-meta text-[var(--console-ink)]">{ts.value}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">Streams</h3>
          <ul className="console-list">
            {streams.map((s) => (
              <li key={s.index} className="console-row justify-between py-1.5">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="rounded-md text-[11px]">
                    {s.codecType}
                  </Badge>
                  <span className="text-[13px] font-medium">{s.codecName}</span>
                </div>
                <span className="console-meta">
                  {s.width && s.height
                    ? `${s.width}×${s.height} ${s.frameRate ?? ''}`
                    : s.sampleRate
                      ? `${s.sampleRate} Hz · ${s.channels ?? '?'}ch`
                      : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ScrollArea>
  );
}

export function SearchResultsArtifact({
  artifact,
  onSelectEvidence,
}: {
  artifact: WorkspaceArtifactDto;
  onSelectEvidence: (evidenceId: string) => void;
}): React.JSX.Element {
  const resp = artifact.payloadJson as unknown as SearchResponseDto;
  const hits = Array.isArray(resp.hits) ? resp.hits : [];

  return (
    <ScrollArea className="h-full">
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--console-hairline)] pb-2">
          <div className="flex items-center gap-2">
            <MagnifyingGlass aria-hidden="true" className="size-3.5 text-[var(--console-muted)]" />
            <span className="text-[13px] font-medium text-[var(--console-ink)]">
              {resp.query || 'Search results'}
            </span>
          </div>
          <span className="console-meta">
            {resp.totalHits ?? hits.length} hit(s) · {resp.latencyUs ?? 0} µs
          </span>
        </div>
        {hits.length === 0 ? (
          <p className="text-[13px] text-[var(--console-muted)]">No matching indexed passages.</p>
        ) : (
          <ul className="console-list">
            {hits.map((hit) => (
              <li key={hit.docId}>
                <button
                  type="button"
                  onClick={() => onSelectEvidence(hit.evidenceId)}
                  className="console-row flex-col items-stretch gap-1 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--console-ink)]">
                      {hit.title}
                    </span>
                    <span className="console-meta shrink-0">p.{hit.pageNumber}</span>
                  </div>
                  <p className="text-[12px] leading-5 text-[var(--console-body)]">{hit.snippet}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ScrollArea>
  );
}
