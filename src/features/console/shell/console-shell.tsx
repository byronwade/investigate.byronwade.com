import { type ReactNode, Suspense, useRef, useState } from 'react';
import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import type { CaseRecord } from '#/features/console/data/types';
import { ConsoleToastProvider } from '#/features/console/ui/console-toast';
import { cn } from '#/lib/utils';
import { CaseTabs } from './case-tabs';
import { ClassificationStrip } from './classification-strip';
import { lazyControl } from './lazy-control';
import mobileNavUrl from './mobile-nav.tsx?control-url';
import { MobileTabBar } from './mobile-tab-bar';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

const { Control: MobileNav } = lazyControl('more', mobileNavUrl, () => import('./mobile-nav'));

export type ShellContent = { children: ReactNode; rail?: ReactNode };
type ShellProps = ShellContent &
  ({ variant: 'agency'; crumb: string } | { variant: 'case'; caseRecord: CaseRecord });

export function ConsoleShell(props: ShellProps) {
  return (
    <ConsoleToastProvider>
      <ShellLayout {...props} />
    </ConsoleToastProvider>
  );
}

function ShellLayout(props: ShellProps) {
  const { variant, children, rail } = props;
  const [open, setOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const record = variant === 'case' ? props.caseRecord : undefined;
  const caseId = record?.id ?? DEFAULT_CASE_ID;

  return (
    <div className={cn('console-frame', variant === 'case' && 'console-case-shell')}>
      <ClassificationStrip />
      <TopBar
        {...(props.variant === 'case' ? { caseRecord: props.caseRecord } : { crumb: props.crumb })}
      />
      <div className="console-body">
        <Sidebar variant={variant} caseId={caseId} />
        <div className="console-shell">
          {record ? <CaseTabs caseId={caseId} reviewDueLabel={record.reviewDueLabel} /> : null}
          <main
            id="console-main"
            tabIndex={-1}
            className="console-shell-main"
            data-scroll-restoration-id="console-workspace"
          >
            {children}
          </main>
        </div>
        {rail ? (
          <aside aria-label="Inspector" className="console-inspector">
            {rail}
          </aside>
        ) : null}
      </div>
      <MobileTabBar
        variant={variant}
        caseId={caseId}
        onMore={() => setOpen(true)}
        moreButton={moreButton}
      />
      {open ? (
        <Suspense
          fallback={
            <output className="console-toast fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-md p-3 text-sm">
              Loading destinations…
            </output>
          }
        >
          <MobileNav
            open={open}
            onOpenChange={setOpen}
            variant={variant}
            caseId={caseId}
            trigger={moreButton}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
