import { createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import consoleCss from '#/features/console/styles/console.css?url';

const WorkspaceShell = lazy(() =>
  import('#/features/workspace/workspace-shell').then((m) => ({
    default: m.WorkspaceShell,
  })),
);

export const Route = createFileRoute('/workspace')({
  head: () => ({
    links: [{ rel: 'stylesheet', href: consoleCss }],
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
