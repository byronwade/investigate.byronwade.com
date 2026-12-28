import type * as React from 'react';

import { StatusDot } from '#/features/console/ui/status-dot';

export function ClassificationStrip(): React.JSX.Element {
  return (
    <section
      aria-label="Classification"
      className="hidden min-h-6 shrink-0 items-center justify-between gap-3 px-5 pt-1 text-muted-foreground lg:flex"
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot tone="ok" />
        <span className="truncate font-[family-name:var(--console-font-mono)] text-[10px] font-medium tracking-[0.06em] sm:text-[11px]">
          {'UNCLASSIFIED // LES'}
        </span>
        <span className="hidden font-[family-name:var(--console-font-mono)] text-[11px] tracking-[0.04em] text-[var(--console-muted)] sm:inline">
          FOUO · ORCON · NOFORN
        </span>
      </div>
      <span className="hidden font-[family-name:var(--console-font-mono)] text-[11px] tracking-[0.04em] text-[var(--console-muted)] md:inline">
        28 CFR 23 active · every action audited
      </span>
    </section>
  );
}
