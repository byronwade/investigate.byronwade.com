import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';

import '#/features/console/styles/console.css';

const WorkspaceShell = lazy(() =>
  import('#/features/workspace/workspace-shell').then((m) => ({
    default: m.WorkspaceShell,
  })),
);

export const Route = createFileRoute('/workspace')({
  head: () => ({
    meta: [
      { title: 'Workspace · Investigate' },
      {
        name: 'description',
        content:
          'Conversational investigative intelligence harness and dynamic artifact workspace.',
      },
    ],
  }),
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  return (
    <Suspense
      fallback={
        <div
          data-surface="console"
          className="flex h-dvh items-center justify-center bg-[var(--console-ground)] text-[13px] text-[var(--console-muted)]"
        >
          <output aria-live="polite">Loading workspace…</output>
        </div>
      }
    >
      <WorkspaceShell />
    </Suspense>
  );
}
