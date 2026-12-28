import { TanStackDevtools } from '@tanstack/react-devtools';
import type { ErrorComponentProps } from '@tanstack/react-router';
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  useRouterState,
} from '@tanstack/react-router';
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { SiteFooter } from '#/components/site-footer';
import { SiteHeader } from '#/components/site-header';
import { getPublicEnv } from '#/lib/shared/env';
import interUrl from '../styles/fonts/inter.woff2?url';
import appCss from '../styles.css?url';

const { VITE_APP_NAME, VITE_APP_URL } = getPublicEnv();

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1, viewport-fit=cover',
      },
      { title: VITE_APP_NAME },
      {
        name: 'description',
        content: `${VITE_APP_NAME} — casework, evidence and review in one workspace.`,
      },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
      { property: 'og:title', content: VITE_APP_NAME },
      { property: 'og:url', content: VITE_APP_URL },
      { name: 'color-scheme', content: 'light dark' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: 'anonymous', href: interUrl },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
    ],
  }),
  component: RootComponent,
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
  errorComponent: RootError,
  pendingComponent: RoutePending,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script src="/theme-boot.js" />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const hasOwnShell = useRouterState({
    select: ({ location: { pathname } }) =>
      pathname === '/console' ||
      pathname.startsWith('/console/') ||
      pathname === '/workspace' ||
      pathname.startsWith('/workspace/'),
  });

  return (
    <>
      <FocusOnNavigate />
      {hasOwnShell ? (
        <Outlet />
      ) : (
        <>
          <a
            tabIndex={0}
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-md)] focus:bg-[var(--color-bg-elevated)] focus:px-3 focus:py-2"
          >
            Skip to content
          </a>
          <SiteHeader />
          <main
            id="main-content"
            tabIndex={-1}
            className="min-h-[calc(100vh-var(--header-height))] outline-none"
          >
            <Outlet />
          </main>
          <SiteFooter />
          {import.meta.env.DEV ? (
            <TanStackDevtools
              config={{ position: 'bottom-right' }}
              plugins={[
                {
                  name: 'TanStack Router',
                  render: <TanStackRouterDevtoolsPanel />,
                },
              ]}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function FocusOnNavigate() {
  const pathname = useRouterState({
    select: (state) => state.resolvedLocation?.pathname ?? state.location.pathname,
  });
  const previousPath = useRef(pathname);

  useEffect(() => {
    // Avoid stealing initial Tab order from the skip link on first paint.
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;

    const main = document.getElementById('console-main') ?? document.getElementById('main-content');
    if (main instanceof HTMLElement) {
      main.dataset.route = pathname;
      main.focus({ preventScroll: true });
    }
  }, [pathname]);

  return null;
}

function RoutePending() {
  return (
    <div className="container-content space-y-6 py-16">
      <output className="block text-[var(--color-fg-muted)]" aria-live="polite">
        Loading route…
      </output>
    </div>
  );
}

function NotFound() {
  return (
    <div className="container-narrow py-20">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="site-title mt-3">Page not found</h1>
      <p className="mt-3 text-[var(--color-fg-muted)]">
        Check the address or return home to open the console.
      </p>
      <p className="mt-6">
        <a tabIndex={0} href="/" className="commit">
          Return home
        </a>
      </p>
    </div>
  );
}

function RootError({ error, reset }: ErrorComponentProps) {
  return (
    <div className="container-narrow py-20">
      <p className="font-mono text-sm text-[var(--color-danger)]">Error</p>
      <h1 className="site-title mt-3">Something went wrong</h1>
      <p className="mt-3 text-[var(--color-fg-muted)]">
        This page could not load. Try again or return home.
      </p>
      <div className="mt-6 flex items-center gap-5">
        <button type="button" className="commit" onClick={reset}>
          Try again
        </button>
        <a tabIndex={0} href="/" className="text-sm font-medium hover:underline">
          Return home
        </a>
      </div>
      {import.meta.env.DEV ? (
        <pre className="mt-6 overflow-auto rounded-[var(--radius-md)] bg-secondary p-4 text-sm text-foreground">
          {error instanceof Error ? error.message : String(error)}
        </pre>
      ) : null}
    </div>
  );
}
