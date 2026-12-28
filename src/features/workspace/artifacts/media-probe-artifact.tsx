'use client';

import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Warning } from '@phosphor-icons/react/dist/csr/Warning';
import type * as React from 'react';
import { useId, useRef, useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { ScrollArea } from '#/components/ui/scroll-area';
import { desktopBridge } from '#/lib/client/tauri-bridge';
import type {
  AlibiEvaluationDto,
  MediaProbeResultDto,
  SearchResponseDto,
  TzCertaintyDto,
  WorkspaceArtifactDto,
} from '#/lib/shared/harness-types';

function formatAlibiStatus(status: AlibiEvaluationDto['status']): string {
  switch (status) {
    case 'ambiguous_verify_clock':
      return 'Ambiguous — verify clock';
    case 'provably_disjoint_contradiction':
      return 'Provably disjoint contradiction';
    case 'consistent_overlap':
      return 'Consistent overlap';
    case 'interval_separation_only':
      return 'Disjoint intervals (no travel constraint)';
  }
}

export function MediaProbeArtifact({
  caseId,
  artifact,
}: {
  caseId?: string;
  artifact: WorkspaceArtifactDto;
}): React.JSX.Element {
  const probe = (
    artifact.payloadJson && typeof artifact.payloadJson === 'object' ? artifact.payloadJson : null
  ) as Partial<MediaProbeResultDto> | null;
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  const timestamps = Array.isArray(probe?.timestamps) ? probe.timestamps : [];
  const conflicts = Array.isArray(probe?.timestampConflicts) ? probe.timestampConflicts : [];

  const sourceAInputId = useId();
  const sourceBInputId = useId();
  const tzInputId = useId();
  const offsetInputId = useId();
  const uncertaintyInputId = useId();
  const travelInputId = useId();
  const [sourceAIdx, setSourceAIdx] = useState(0);
  const [sourceBIdx, setSourceBIdx] = useState(1);
  const [tzCertainty, setTzCertainty] = useState<TzCertaintyDto>('explicit_utc');
  const [offsetMs, setOffsetMs] = useState('0');
  const [uncertaintyMs, setUncertaintyMs] = useState('15000');
  const [requiredTravelMs, setRequiredTravelMs] = useState('0');
  const [alibiResult, setAlibiResult] = useState<AlibiEvaluationDto | null>(null);
  const [alibiError, setAlibiError] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const evalSeqRef = useRef(0);

  function invalidateCalibration() {
    evalSeqRef.current += 1;
    setAlibiResult(null);
    setAlibiError(null);
    setEvaluating(false);
  }

  if (!probe || (streams.length === 0 && timestamps.length === 0 && !probe.formatName)) {
    return (
      <div className="p-4 text-[13px] text-[var(--console-muted)]">
        Media probe data is unavailable for this evidence item.
      </div>
    );
  }

  async function handleEvaluateAlibi() {
    const seq = ++evalSeqRef.current;
    setAlibiResult(null);
    setAlibiError(null);
    if (sourceAIdx === sourceBIdx) {
      setAlibiError('Choose two distinct timestamp sources before calibrating intervals.');
      return;
    }
    const tsA = timestamps[sourceAIdx];
    const tsB = timestamps[sourceBIdx];
    if (!tsA || !tsB) {
      setAlibiError('Selected timestamp sources are unavailable.');
      return;
    }
    const epochA = Date.parse(tsA.value);
    const epochB = Date.parse(tsB.value);
    if (!Number.isFinite(epochA) || !Number.isFinite(epochB)) {
      setAlibiError('Selected timestamps must be valid ISO/date strings to calibrate intervals.');
      return;
    }
    const parsedOffset = Number(offsetMs);
    const parsedUncertainty = Number(uncertaintyMs);
    const parsedTravel = Number(requiredTravelMs);
    if (
      !Number.isFinite(parsedOffset) ||
      !Number.isFinite(parsedUncertainty) ||
      parsedUncertainty < 0 ||
      !Number.isFinite(parsedTravel) ||
      parsedTravel < 0
    ) {
      setAlibiError('Offset must be numeric; uncertainty and travel gap must be >= 0 ms.');
      return;
    }
    setEvaluating(true);
    try {
      const result = await desktopBridge.evaluateTemporalAlibi(
        caseId ?? 'local',
        {
          rawTimestampStr: tsA.value,
          nominalEpochMs: epochA,
          precisionWindowMs: 1000,
          tzCertainty,
          skewModel: {
            sourceClockId: tsA.source,
            offsetMs: 0,
            uncertaintyMs: 0,
            driftPpm: 0,
            elapsedFromAnchorMs: 0,
          },
        },
        {
          rawTimestampStr: tsB.value,
          nominalEpochMs: epochB,
          precisionWindowMs: 1000,
          tzCertainty,
          skewModel: {
            sourceClockId: tsB.source,
            offsetMs: parsedOffset,
            uncertaintyMs: parsedUncertainty,
            driftPpm: 0,
            elapsedFromAnchorMs: 0,
          },
        },
        parsedTravel,
      );
      if (seq !== evalSeqRef.current) return;
      setAlibiResult(result);
    } catch (err) {
      if (seq !== evalSeqRef.current) return;
      setAlibiError(err instanceof Error ? err.message : 'Temporal interval evaluation failed.');
    } finally {
      if (seq === evalSeqRef.current) {
        setEvaluating(false);
      }
    }
  }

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

        {timestamps.length >= 2 ? (
          <section
            aria-labelledby="clock-skew-check-heading"
            className="space-y-3 rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)] p-3"
          >
            <div className="space-y-0.5">
              <h3
                id="clock-skew-check-heading"
                className="text-[12px] font-semibold text-[var(--console-ink)]"
              >
                Clock-skew interval calibration
              </h3>
              <p className="console-meta">
                Same-file timestamps often compare container metadata and filesystem creation time —
                they do not by themselves represent human travel events. Select explicit sources,
                timezone certainty, and any verified travel gap before evaluating.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor={sourceAInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Source A
                </label>
                <select
                  id={sourceAInputId}
                  value={sourceAIdx}
                  onChange={(e) => {
                    setSourceAIdx(Number(e.target.value));
                    invalidateCalibration();
                  }}
                  className="console-field h-8 w-full rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2 text-[12px] text-[var(--console-ink)]"
                >
                  {timestamps.map((ts, idx) => (
                    <option key={`${ts.source}-${ts.value}`} value={idx}>
                      {ts.source}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={sourceBInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Source B
                </label>
                <select
                  id={sourceBInputId}
                  value={sourceBIdx}
                  onChange={(e) => {
                    setSourceBIdx(Number(e.target.value));
                    invalidateCalibration();
                  }}
                  className="console-field h-8 w-full rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2 text-[12px] text-[var(--console-ink)]"
                >
                  {timestamps.map((ts, idx) => (
                    <option key={`${ts.source}-${ts.value}`} value={idx}>
                      {ts.source}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={tzInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Timezone certainty
                </label>
                <select
                  id={tzInputId}
                  value={tzCertainty}
                  onChange={(e) => {
                    setTzCertainty(e.target.value as TzCertaintyDto);
                    invalidateCalibration();
                  }}
                  className="console-field h-8 w-full rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2 text-[12px] text-[var(--console-ink)]"
                >
                  <option value="explicit_utc">Explicit UTC</option>
                  <option value="explicit_offset">Explicit offset</option>
                  <option value="local_ambiguous_dst">Ambiguous DST (±1h)</option>
                  <option value="unknown_tz">Unknown timezone (±12h)</option>
                </select>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor={offsetInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Clock B offset (ms)
                </label>
                <Input
                  id={offsetInputId}
                  type="number"
                  value={offsetMs}
                  onChange={(e) => {
                    setOffsetMs(e.target.value);
                    invalidateCalibration();
                  }}
                  className="console-field h-8 bg-[var(--console-ground)]"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={uncertaintyInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Clock B uncertainty (± ms)
                </label>
                <Input
                  id={uncertaintyInputId}
                  type="number"
                  min={0}
                  value={uncertaintyMs}
                  onChange={(e) => {
                    setUncertaintyMs(e.target.value);
                    invalidateCalibration();
                  }}
                  className="console-field h-8 bg-[var(--console-ground)]"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={travelInputId}
                  className="block text-[11px] font-medium text-[var(--console-ink)]"
                >
                  Required travel gap (ms)
                </label>
                <Input
                  id={travelInputId}
                  type="number"
                  min={0}
                  value={requiredTravelMs}
                  onChange={(e) => {
                    setRequiredTravelMs(e.target.value);
                    invalidateCalibration();
                  }}
                  className="console-field h-8 bg-[var(--console-ground)]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="console-action"
                disabled={evaluating}
                onClick={() => {
                  void handleEvaluateAlibi();
                }}
              >
                {evaluating ? 'Evaluating…' : 'Evaluate interval alibi'}
              </Button>
              {alibiResult ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--console-ink)]"
                >
                  <Badge
                    variant="outline"
                    className={
                      alibiResult.status === 'ambiguous_verify_clock'
                        ? 'rounded-md border-[var(--console-sensor)] text-[10px] text-[var(--console-sensor)]'
                        : 'rounded-md text-[10px]'
                    }
                  >
                    {formatAlibiStatus(alibiResult.status)}
                  </Badge>
                  <span className="console-meta">
                    relation: {alibiResult.relation} · gap: {alibiResult.gapMs} ms
                  </span>
                </div>
              ) : null}
            </div>
            {alibiError ? (
              <p role="alert" className="text-[12px] text-[var(--console-danger)]">
                {alibiError}
              </p>
            ) : null}
          </section>
        ) : null}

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
        {resp.denseTruncated ? (
          <p className="console-meta">
            Semantic scan reached the document cap — refine terms for exhaustive coverage.
          </p>
        ) : null}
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
