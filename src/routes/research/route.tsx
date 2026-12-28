import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Suspense } from 'react';
import { ResearchNav } from '#/features/research/components/research-nav';

const getRevision = createServerFn({ method: 'GET' }).handler(async () => {
  const { getResearchRevisionData } = await import('#/lib/server/research-view');
  return getResearchRevisionData();
});

function ResearchLayout() {
  const { revision } = Route.useLoaderData();
  return (
    <div data-research-revision={revision} className="min-h-[calc(100vh-var(--header-height))]">
      <div className="border-b border-border bg-[color-mix(in_oklab,var(--color-bg-elevated)_75%,transparent)]">
        <div className="container-content flex flex-wrap items-center justify-between gap-x-8 gap-y-1 py-2 sm:py-0">
          <Link
            to="/research"
            className="flex items-center gap-2 py-2 text-sm font-semibold no-underline"
          >
            <svg className="size-4 text-primary" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2.5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v8a1.25 1.25 0 0 0-1.25-1.25H2.5V3.5Zm11 0h-4A1.5 1.5 0 0 0 8 5v8a1.25 1.25 0 0 1 1.25-1.25h4.25V3.5Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            Investigate research
          </Link>
          <Suspense>
            <ResearchNav />
          </Suspense>
        </div>
      </div>
      <div className="container-content pb-20">
        <Outlet />
      </div>
    </div>
  );
}

export const Route = createFileRoute('/research')({
  loader: () => getRevision(),
  component: ResearchLayout,
});
