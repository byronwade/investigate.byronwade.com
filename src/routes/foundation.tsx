import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { StatusPanel } from '#/features/demo/status-panel';
import { AppQueryProvider } from '#/integrations/tanstack-query/root-provider';
import { getSystemStatus } from '#/lib/server/system-status';
import { getPublicEnv } from '#/lib/shared/env';

const getStatus = createServerFn({ method: 'GET' }).handler(async () => {
  return getSystemStatus(getPublicEnv().VITE_APP_NAME);
});

export const Route = createFileRoute('/foundation')({
  loader: () => getStatus(),
  preloadStaleTime: 15_000,
  pendingComponent: FoundationPending,
  component: FoundationPage,
  head: () => ({
    meta: [
      { title: 'Foundation · Investigate' },
      {
        name: 'description',
        content:
          'Check server status and explore how Investigate renders pages, validates data and refreshes results.',
      },
    ],
  }),
});

function FoundationPending() {
  return (
    <div className="container-content py-16">
      <output className="block text-muted-foreground">Loading foundation status…</output>
      <div aria-hidden="true" className="mt-8 h-56 rounded-lg bg-secondary" />
    </div>
  );
}

function FoundationPage() {
  const status = Route.useLoaderData();
  return (
    <div className="container-content py-12 sm:py-20">
      <header>
        <h1 className="site-title">Platform foundation</h1>
        <p className="mt-5 max-w-[55ch] text-lg leading-relaxed text-muted-foreground">
          Check the server behind this page. Refreshing runs the status check again and keeps the
          rest of the page in place.
        </p>
      </header>
      <div className="site-chapter">
        <AppQueryProvider>
          <StatusPanel initialStatus={status} fetchStatus={() => getStatus()} />
        </AppQueryProvider>
        <section aria-labelledby="rendering-heading" className="space-y-5">
          <h2 id="rendering-heading">How the page loads</h2>
          <dl className="space-y-5 leading-relaxed">
            <div>
              <dt className="font-medium">Server rendering</dt>
              <dd className="mt-1 text-muted-foreground">
                A TanStack Start loader runs the status check on the server. The first response
                includes the result.
              </dd>
            </div>
            <div>
              <dt className="font-medium">Updates</dt>
              <dd className="mt-1 text-muted-foreground">
                TanStack Query keeps the result fresh for 15 seconds. Refresh requests a new reading
                immediately.
              </dd>
            </div>
            <div>
              <dt className="font-medium">Interface</dt>
              <dd className="mt-1 text-muted-foreground">
                The site and console share type, spacing, focus indicators and light and dark
                themes.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
