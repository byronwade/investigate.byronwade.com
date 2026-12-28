import { useRouterState } from '@tanstack/react-router';
import { StatusDot } from '#/features/console/ui/status-dot';
import { ConsoleLink } from './console-link';
import { caseTabs, resolveCaseNavTo } from './nav';

export function CaseTabs({ caseId, reviewDueLabel }: { caseId: string; reviewDueLabel?: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav aria-label="Case" className="hidden shrink-0 items-center gap-4 px-5 pt-4 lg:flex">
      <div className="console-h-scroll flex min-w-0 flex-1 gap-1 overflow-x-auto p-1">
        {caseTabs.map((tab) => {
          const Icon = tab.icon;
          const href = resolveCaseNavTo(tab.to, caseId);
          return (
            <ConsoleLink
              key={tab.label}
              to={href}
              activeOptions={{ exact: true }}
              className="console-case-tab"
              activeProps={{ 'aria-current': 'page' }}
            >
              <Icon
                aria-hidden="true"
                weight={pathname === href ? 'fill' : 'regular'}
                className="size-4"
              />
              {tab.label}
            </ConsoleLink>
          );
        })}
      </div>
      {reviewDueLabel ? (
        <div className="hidden shrink-0 items-center gap-2 text-xs text-muted-foreground xl:flex">
          <StatusDot tone="sensor" />
          {reviewDueLabel}
        </div>
      ) : null}
    </nav>
  );
}
