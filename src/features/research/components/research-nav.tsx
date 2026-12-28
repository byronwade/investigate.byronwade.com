import { Link, useLocation } from '@tanstack/react-router';
import { cn } from '#/lib/utils';

const pages = [
  { label: 'Overview', to: '/research' },
  { label: 'Findings', to: '/research/findings' },
  { label: 'Experiments', to: '/research/experiments' },
  { label: 'Timeline', to: '/research/timeline' },
  { label: 'Roadmap', to: '/research/roadmap' },
] as const;

export function ResearchNav() {
  const path = useLocation({ select: (location) => location.pathname });
  return (
    <nav
      aria-label="Research"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:gap-7 sm:text-sm"
    >
      {pages.map((page, index) => {
        const active = path === page.to || (index === 0 && path.startsWith('/research/INV-RES-'));
        return (
          <Link
            key={page.label}
            to={page.to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'border-b-2 py-2 no-underline transition-colors sm:py-4',
              active
                ? 'border-primary font-semibold text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {page.label}
          </Link>
        );
      })}
      {import.meta.env.DEV ? (
        <a
          href="http://127.0.0.1:8765/research/operator"
          rel="noreferrer"
          className="ml-auto font-medium text-foreground hover:underline"
        >
          Local operator ↗
        </a>
      ) : null}
    </nav>
  );
}
