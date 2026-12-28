import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ThemeToggle } from '#/components/theme-toggle';
import { ActionButton } from '#/components/ui/action-button';
import { Avatar, AvatarFallback } from '#/components/ui/avatar';
import { Button } from '#/components/ui/button';
import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import type { CaseRecord } from '#/features/console/data/types';
import paletteUrl from './command-palette.tsx?control-url';
import { ConsoleLink } from './console-link';
import { lazyControl } from './lazy-control';
import { paperReferenceNav, shortCaseTitle } from './nav';
import newMenuUrl from './new-menu.tsx?control-url';

const { Control: NewMenu, preload: loadNewMenu } = lazyControl(
  'create',
  newMenuUrl,
  () => import('./new-menu'),
);
const { Control: CommandPalette, preload: loadPalette } = lazyControl(
  'commands',
  paletteUrl,
  () => import('./command-palette'),
);

export function TopBar({ caseRecord, crumb }: { caseRecord?: CaseRecord; crumb?: string }) {
  const title = caseRecord ? shortCaseTitle(caseRecord.title) : crumb;
  const [commandOpen, setCommandOpen] = useState(false);
  const search = useRef<HTMLButtonElement>(null);
  const caseId = caseRecord?.id ?? DEFAULT_CASE_ID;
  const [shortcut, setShortcut] = useState('⌘K');

  useEffect(() => {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('Ctrl K');
    function togglePalette(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || event.repeat)
        return;
      if (document.querySelector('dialog[open]')) return;
      if (!commandOpen && document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      setCommandOpen(!commandOpen);
    }
    window.addEventListener('keydown', togglePalette);
    return () => window.removeEventListener('keydown', togglePalette);
  }, [commandOpen]);

  return (
    <header className="console-topbar">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <ConsoleLink to="/console/command-center" className="hidden shrink-0 rounded-sm lg:block">
          <img src="/favicon.svg" width="22" height="22" alt="Investigate" />
        </ConsoleLink>
        <div className="min-w-0 lg:hidden">
          <p className="truncate text-base font-medium tracking-tight">{title}</p>
          <p className="truncate font-mono text-[11px] text-muted-foreground">
            {caseRecord?.number ?? 'FBI Chicago'}
          </p>
        </div>
        <div className="hidden min-w-0 items-center gap-2 text-[13px] text-muted-foreground lg:flex">
          <span className="shrink-0">FBI Chicago</span>
          {caseRecord ? (
            <>
              <span aria-hidden="true">/</span>
              <span className="shrink-0 font-mono text-xs">{caseRecord.number}</span>
            </>
          ) : null}
          {title ? (
            <>
              <span aria-hidden="true">/</span>
              <span className="truncate font-medium text-foreground">{title}</span>
            </>
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 md:gap-2 lg:min-w-0 lg:flex-1">
        <ActionButton
          ref={search}
          type="button"
          aria-label="Open command palette"
          aria-haspopup="dialog"
          aria-expanded={commandOpen}
          aria-keyshortcuts="Control+k Meta+k"
          onPointerEnter={() => void loadPalette()}
          onFocus={() => void loadPalette()}
          onClick={() => setCommandOpen(true)}
          className="flex size-11 items-center justify-center gap-2 rounded-full text-foreground hover:bg-accent lg:h-8 lg:min-w-0 lg:flex-1 lg:justify-start lg:rounded-md lg:border lg:border-border lg:bg-[var(--well)] lg:px-3 lg:text-[13px] lg:text-muted-foreground"
        >
          <MagnifyingGlass aria-hidden="true" className="size-5 shrink-0 lg:size-4" />
          <span className="hidden truncate lg:block">Ask the case…</span>
          <kbd className="ml-auto hidden shrink-0 font-mono text-[11px] lg:block">{shortcut}</kbd>
        </ActionButton>
        <CreationMenu caseId={caseId} />
      </div>
      <div className="hidden shrink-0 items-center justify-end gap-1 text-[13px] text-muted-foreground md:flex lg:flex-1 lg:gap-3">
        <span className="hidden xl:inline">Federal · FBI</span>
        <span className="hidden items-center gap-1.5 lg:flex">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--color-success)]" />
          Local
        </span>
        <ConsoleLink
          to={paperReferenceNav.to}
          className="inline-flex min-h-8 items-center hover:text-foreground"
        >
          {paperReferenceNav.label}
        </ConsoleLink>
        <ThemeToggle />
        <Avatar className="hidden size-7 md:flex">
          <AvatarFallback className="bg-primary text-[11px] font-medium text-primary-foreground">
            DO
          </AvatarFallback>
        </Avatar>
      </div>
      {commandOpen ? (
        <Suspense
          fallback={
            <output className="fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-md bg-popover px-4 py-2 text-sm">
              Loading commands…
            </output>
          }
        >
          <CommandPalette caseId={caseId} onOpenChange={setCommandOpen} trigger={search} />
        </Suspense>
      ) : null}
    </header>
  );
}

function CreationMenu({ caseId }: { caseId: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [activation, setActivation] = useState<'keyboard' | 'pointer'>();
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="size-11 rounded-full px-0 lg:h-8 lg:w-auto lg:rounded-md lg:bg-primary lg:px-3 lg:text-[13px] lg:text-primary-foreground lg:hover:bg-primary/90 lg:hover:text-primary-foreground"
      aria-label="New"
      ref={button}
      {...(activation
        ? {}
        : {
            'aria-haspopup': 'menu',
            'aria-expanded': false,
            onFocus: () => void loadNewMenu(),
            onPointerEnter: () => void loadNewMenu(),
            onClick: (event) => setActivation(event.detail === 0 ? 'keyboard' : 'pointer'),
            onKeyDown: (event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActivation('keyboard');
              }
            },
          })}
    >
      <Plus aria-hidden="true" className="size-5 lg:size-4" />
      <span className="hidden lg:inline">New</span>
      <CaretDown aria-hidden="true" className="hidden size-3 lg:block" />
    </Button>
  );
  if (activation)
    return (
      <Suspense fallback={<span aria-busy="true">{trigger}</span>}>
        <NewMenu
          caseId={caseId}
          keyboard={activation === 'keyboard'}
          trigger={button}
          onOpenChange={() => setActivation(undefined)}
        >
          {trigger}
        </NewMenu>
      </Suspense>
    );
  return trigger;
}
