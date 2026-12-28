import type * as React from 'react';
import type { OverviewModel } from '#/features/console/data/types';
import { StatusDot } from '#/features/console/ui/status-dot';
import { cn } from '#/lib/utils';
export function OverviewRailPanel({
  rail,
  className,
}: {
  rail: OverviewModel['rail'];
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn('space-y-8', className ?? 'p-6')}>
      <div className="space-y-4">
        <h2 className="text-sm font-medium">Techniques at this level</h2>
        <ul className="space-y-3">
          {rail.techniques.map((technique) => (
            <li key={technique.id} className="flex items-center gap-2.5 text-[13px]">
              <StatusDot
                tone={technique.ok ? 'ok' : 'danger'}
                label={technique.ok ? 'Allowed' : 'Blocked'}
              />
              <span
                className={
                  technique.ok ? 'text-[var(--console-ink)]' : 'text-[var(--console-muted)]'
                }
              >
                {technique.label}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-4">
        <h2 className="text-sm font-medium">Your access</h2>
        <ul className="space-y-3">
          {rail.access.map((item) => (
            <li key={item.id} className="flex items-center gap-2.5 text-[13px]">
              <StatusDot tone="ok" label="Granted" />
              <span className="text-[var(--console-ink)]">{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
