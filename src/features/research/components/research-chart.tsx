import { useState } from 'react';
import { Button } from '#/components/ui/button';
import type { ChartStudyView } from '#/lib/server/research-view';

type Group = 'panel' | 'fixture';

const TICKS = Array.from({ length: 19 }, (_, i) => (i + 1) * 5);

function Track({ value, series }: { value: number; series: 1 | 2 }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-3">
      <svg
        role="img"
        aria-label={`${series === 1 ? 'Structured verification' : 'Flat 16-link hashing'} ${clamped.toFixed(2)}%`}
        className="h-3 min-w-0 flex-1 rounded-sm"
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
      >
        <rect width="100" height="10" fill="var(--color-neutral-200)" />
        <rect
          width={clamped}
          height="10"
          fill={series === 1 ? 'var(--color-primary)' : 'var(--color-accent)'}
        />
        {TICKS.map((tick) => (
          <path
            key={tick}
            d={`M ${tick} 0 v 10`}
            stroke="var(--color-bg-elevated)"
            strokeWidth="0.5"
          />
        ))}
      </svg>
      <span className="w-16 text-right font-mono text-xs tabular-nums">{clamped.toFixed(2)}%</span>
    </div>
  );
}

export function ResearchChart({ studies }: { studies: ChartStudyView[] }) {
  const [group, setGroup] = useState<Group>('panel');
  const isPanel = group === 'panel';
  return (
    <figure className="surface min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <figcaption className="text-lg font-semibold tracking-tight">
          Verified link recovery
        </figcaption>
        <fieldset className="inline-flex gap-1 border-0 p-0">
          <legend className="sr-only">Select dataset view</legend>
          <Button
            type="button"
            size="xs"
            variant={isPanel ? 'default' : 'outline'}
            aria-pressed={isPanel}
            onClick={() => setGroup('panel')}
          >
            8 inputs
          </Button>
          <Button
            type="button"
            size="xs"
            variant={!isPanel ? 'default' : 'outline'}
            aria-pressed={!isPanel}
            onClick={() => setGroup('fixture')}
          >
            Fixture
          </Button>
        </fieldset>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" />
          Structured
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-accent" />
          Flat 16 links
        </span>
        <span className="ml-auto font-mono">0–100%</span>
      </div>
      <div aria-live="polite" className="mt-5 space-y-5">
        {studies.map((study) => (
          <div key={study.id} className="space-y-1">
            <div className="mb-2 flex justify-between text-sm font-medium">
              <span>{study.label}</span>
              <span className="font-mono tabular-nums">
                {isPanel ? study.meanDeltaLabel : study.fixtureDeltaLabel}
              </span>
            </div>
            <Track series={1} value={isPanel ? study.panelStructured : study.fixtureStructured} />
            <Track series={2} value={isPanel ? study.panelFlat : study.fixtureFlat} />
          </div>
        ))}
      </div>
      <p className="mt-5 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">
        {isPanel
          ? 'Mean of eight deterministic synthetic sequences.'
          : 'One separate holdout fixture, excluded from the panel mean.'}{' '}
        The difference is structured minus flat in percentage points (pp).
      </p>
    </figure>
  );
}
