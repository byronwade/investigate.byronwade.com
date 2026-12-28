import { useRouterState } from '@tanstack/react-router';
import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import { cn } from '#/lib/utils';
import { ConsoleLink } from './console-link';
import { agencySidebarGroups, paperReferenceNav, resolveCaseNavTo, sidebarGroups } from './nav';

export function SidebarNav({
  variant = 'case',
  caseId = DEFAULT_CASE_ID,
  showReference = false,
  onNavigate,
  className,
}: {
  variant?: 'agency' | 'case';
  caseId?: string;
  showReference?: boolean;
  onNavigate?: (changesPage: boolean) => void;
  className?: string;
}) {
  const groups = variant === 'agency' ? agencySidebarGroups : sidebarGroups;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const ReferenceIcon = paperReferenceNav.icon;
  return (
    <div className={cn('flex h-full min-h-0 w-full flex-col', className)}>
      <nav
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 [scrollbar-width:thin]"
        aria-label="Primary"
      >
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group.id} className="flex flex-col gap-0.5">
              <p className="console-nav-heading">{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const href = resolveCaseNavTo(item.to, caseId);
                return (
                  <ConsoleLink
                    key={item.label}
                    to={href}
                    activeOptions={{ exact: true }}
                    {...(onNavigate ? { onClick: () => onNavigate(href !== path) } : {})}
                    className="console-destination"
                    activeProps={{ 'aria-current': 'page' }}
                  >
                    <Icon
                      aria-hidden="true"
                      weight={path === href ? 'fill' : 'regular'}
                      className="size-5 shrink-0 lg:size-4"
                    />
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {item.badge ? <span className="console-meta">{item.badge}</span> : null}
                  </ConsoleLink>
                );
              })}
            </div>
          ))}
        </div>
      </nav>
      <div className="shrink-0 px-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] empty:hidden">
        {variant === 'agency' ? (
          <div className="space-y-1 px-3 py-2">
            <p className="text-[13px] font-medium">SA D. Okonjo-Ramirez</p>
            <p className="font-mono text-[11px] leading-4 text-balance text-muted-foreground">
              TS/SCI · CJIS-VERIFIED · MFA
            </p>
          </div>
        ) : null}
        {showReference ? (
          <ConsoleLink
            to={paperReferenceNav.to}
            {...(onNavigate ? { onClick: () => onNavigate(paperReferenceNav.to !== path) } : {})}
            className="console-destination"
            activeProps={{ 'aria-current': 'page' }}
          >
            <ReferenceIcon aria-hidden="true" weight="regular" className="size-5" />
            {paperReferenceNav.label}
          </ConsoleLink>
        ) : null}
      </div>
    </div>
  );
}
