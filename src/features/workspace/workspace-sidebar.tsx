'use client';

import { Books } from '@phosphor-icons/react/dist/csr/Books';
import { Briefcase } from '@phosphor-icons/react/dist/csr/Briefcase';
import { ClockCounterClockwise } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { GearSix } from '@phosphor-icons/react/dist/csr/GearSix';
import { Globe } from '@phosphor-icons/react/dist/csr/Globe';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Moon } from '@phosphor-icons/react/dist/csr/Moon';
import { Package } from '@phosphor-icons/react/dist/csr/Package';
import { PlugsConnected } from '@phosphor-icons/react/dist/csr/PlugsConnected';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { SquaresFour } from '@phosphor-icons/react/dist/csr/SquaresFour';
import { Sun } from '@phosphor-icons/react/dist/csr/Sun';
import { Users } from '@phosphor-icons/react/dist/csr/Users';
import type * as React from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import { useTheme } from '#/hooks/use-theme';
import type { CaseRecordDto, ConversationRecordDto } from '#/lib/shared/harness-types';
import { cn } from '#/lib/utils';

export type WorkspaceSection =
  | 'chat'
  | 'activity'
  | 'cases'
  | 'subjects'
  | 'evidence'
  | 'sources'
  | 'library'
  | 'workspaces'
  | 'connections'
  | 'settings';

/**
 * Default sidebar strictly following Master Prompt §3:
 * New chat, Search, Activity, Cases, Subjects, Evidence, Sources, Library,
 * Workspaces, Recent conversations, Connections, Settings.
 * Zero permanent nav items for OCR/image/video/mapping/financial tools.
 */
export function WorkspaceSidebar({
  activeSection,
  cases,
  activeCaseId,
  conversations,
  activeConversationId,
  isNativeRuntime,
  onSelectSection,
  onSelectCase,
  onSelectConversation,
  onNewChat,
  onOpenSearch,
}: {
  activeSection: WorkspaceSection;
  cases: CaseRecordDto[];
  activeCaseId: string;
  conversations: ConversationRecordDto[];
  activeConversationId: string | null;
  isNativeRuntime: boolean;
  onSelectSection: (section: WorkspaceSection) => void;
  onSelectCase: (caseId: string) => void;
  onSelectConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onOpenSearch: () => void;
}): React.JSX.Element {
  const { theme, toggleTheme } = useTheme();

  const navItems: Array<{ id: WorkspaceSection; label: string; icon: React.ElementType }> = [
    { id: 'activity', label: 'Activity', icon: ClockCounterClockwise },
    { id: 'cases', label: 'Cases', icon: Briefcase },
    { id: 'subjects', label: 'Subjects', icon: Users },
    { id: 'evidence', label: 'Evidence', icon: Package },
    { id: 'sources', label: 'Sources', icon: Globe },
    { id: 'library', label: 'Library', icon: Books },
    { id: 'workspaces', label: 'Workspaces', icon: SquaresFour },
  ];

  const footerItems: Array<{ id: WorkspaceSection; label: string; icon: React.ElementType }> = [
    { id: 'connections', label: 'Connections', icon: PlugsConnected },
    { id: 'settings', label: 'Settings', icon: GearSix },
  ];

  return (
    <aside
      aria-label="Workspace navigation"
      className="flex h-full w-full flex-col border-r border-[var(--console-hairline)] bg-[var(--console-sidebar)]"
    >
      <div className="flex h-[var(--console-topbar-height)] shrink-0 items-center justify-between gap-2 border-b border-[var(--console-hairline)] px-3">
        <span className="font-[family-name:var(--console-font-sans)] text-[14px] font-semibold tracking-[-0.01em] text-[var(--console-ink)]">
          Investigate
        </span>
        <Badge
          variant="outline"
          className="rounded-md font-[family-name:var(--console-font-mono)] text-[10px] font-normal"
        >
          {isNativeRuntime ? 'desktop' : 'preview'}
        </Badge>
      </div>

      <div className="space-y-1 border-b border-[var(--console-hairline)] p-2">
        <Button
          type="button"
          size="sm"
          className="console-action w-full justify-start gap-2"
          onClick={onNewChat}
        >
          <Plus aria-hidden="true" weight="bold" className="size-3.5" />
          New chat
        </Button>
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-8 w-full items-center gap-2 rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2.5 text-[12px] text-[var(--console-muted)] hover:bg-[var(--console-strip)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-ink)]"
        >
          <MagnifyingGlass aria-hidden="true" className="size-3.5" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="font-[family-name:var(--console-font-mono)] text-[10px]">⌘K</kbd>
        </button>
      </div>

      <div className="border-b border-[var(--console-hairline)] px-2 py-2">
        <label className="sr-only" htmlFor="active-case-select">
          Active case
        </label>
        <select
          id="active-case-select"
          value={activeCaseId}
          onChange={(e) => onSelectCase(e.target.value)}
          className="console-field h-8 w-full px-2 text-[12px] font-medium"
        >
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.number} · {c.title.slice(0, 34)}
            </option>
          ))}
        </select>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label="Primary" className="space-y-4 p-2">
          <ul className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onSelectSection(item.id)}
                    className={cn(
                      'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] text-[var(--console-body)] hover:bg-[var(--console-row-active)] hover:text-[var(--console-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-ink)]',
                      isActive &&
                        'bg-[var(--console-row-active)] font-medium text-[var(--console-ink)]',
                    )}
                  >
                    <Icon aria-hidden="true" weight="duotone" className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="space-y-1">
            <p className="px-2.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--console-muted)] uppercase">
              Recent conversations
            </p>
            {conversations.length === 0 ? (
              <p className="px-2.5 py-1 text-[12px] text-[var(--console-muted)]">No chats yet</p>
            ) : (
              <ul className="space-y-0.5">
                {conversations.slice(0, 10).map((c) => {
                  const isSel = activeSection === 'chat' && activeConversationId === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => onSelectConversation(c.id)}
                        className={cn(
                          'flex h-8 w-full items-center rounded-md px-2.5 text-left text-[12px] text-[var(--console-body)] hover:bg-[var(--console-row-active)] hover:text-[var(--console-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-ink)]',
                          isSel &&
                            'bg-[var(--console-row-active)] font-medium text-[var(--console-ink)]',
                        )}
                      >
                        <span className="truncate">{c.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </nav>
      </ScrollArea>

      <div className="shrink-0 space-y-0.5 border-t border-[var(--console-hairline)] p-2">
        {footerItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectSection(item.id)}
              className={cn(
                'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] text-[var(--console-body)] hover:bg-[var(--console-row-active)] hover:text-[var(--console-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-ink)]',
                isActive && 'bg-[var(--console-row-active)] font-medium text-[var(--console-ink)]',
              )}
            >
              <Icon aria-hidden="true" weight="duotone" className="size-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="flex items-center justify-between gap-2 px-2.5 pt-1.5">
          {!isNativeRuntime ? (
            <a
              href="/console"
              className="text-[11px] text-[var(--console-muted)] underline-offset-4 hover:text-[var(--console-ink)] hover:underline"
            >
              Classic console
            </a>
          ) : (
            <span className="console-meta">local vault</span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? (
              <Sun aria-hidden="true" weight="duotone" className="size-3.5" />
            ) : (
              <Moon aria-hidden="true" weight="duotone" className="size-3.5" />
            )}
          </Button>
        </div>
      </div>
    </aside>
  );
}
