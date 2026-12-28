'use client';

import { Lock } from '@phosphor-icons/react/dist/csr/Lock';
import { Paperclip } from '@phosphor-icons/react/dist/csr/Paperclip';
import { PaperPlaneRight } from '@phosphor-icons/react/dist/csr/PaperPlaneRight';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import { StopCircle } from '@phosphor-icons/react/dist/csr/StopCircle';
import { X } from '@phosphor-icons/react/dist/csr/X';
import type * as React from 'react';
import { useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import { epistemicLabel } from '#/lib/shared/harness-display';
import type {
  CaseRecordDto,
  ChatMessageDto,
  EvidenceItemDto,
  ProgressEventDto,
} from '#/lib/shared/harness-types';

const QUICK_PROMPTS = [
  'Read text and inspect metadata on attached evidence',
  'Verify vault BLAKE3/SHA-256 hashes and custody chain',
  'Open Photo Lab for non-destructive enhancement and redaction',
];

export function ConversationPane({
  activeCase,
  messages,
  evidenceMap,
  attachedIds,
  progress,
  busy,
  onAttachFiles,
  onRemoveAttachment,
  onSend,
  onCancel,
  onOpenEvidenceCitation,
}: {
  activeCase: CaseRecordDto | undefined;
  messages: ChatMessageDto[];
  evidenceMap: Map<string, EvidenceItemDto>;
  attachedIds: string[];
  progress: ProgressEventDto | null;
  busy: boolean;
  onAttachFiles: () => void;
  onRemoveAttachment: (id: string) => void;
  onSend: (prompt: string) => Promise<void>;
  onCancel: () => void;
  onOpenEvidenceCitation: (evidenceId: string) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    await onSend(text);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--console-ground)]">
      <header className="flex min-h-[var(--console-topbar-height)] shrink-0 items-center justify-between gap-2 border-b border-[var(--console-hairline)] px-4">
        <div className="min-w-0">
          <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--console-ink)]">
            {activeCase?.title ?? 'Investigate Workspace'}
          </h1>
          <p className="console-meta truncate">
            {activeCase?.number} · {activeCase?.sensitivity ?? 'confidential'} ·{' '}
            {activeCase?.authorizationScope ?? 'local scope'}
          </p>
        </div>
        {activeCase?.isSyntheticDemo ? (
          <Badge variant="outline" className="shrink-0 rounded-md text-[11px]">
            synthetic demo
          </Badge>
        ) : null}
      </header>

      <ScrollArea className="min-h-0 flex-1 px-4 py-5">
        <div className="mx-auto max-w-2xl space-y-6 wrap-anywhere">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <article
                key={msg.id}
                className={
                  isUser
                    ? 'ml-auto max-w-[85%] rounded-lg border border-[var(--console-hairline)] bg-[var(--console-strip)] px-3.5 py-2.5'
                    : 'space-y-3'
                }
              >
                {!isUser ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkle
                      aria-hidden="true"
                      weight="duotone"
                      className="size-3.5 text-[var(--console-offence)]"
                    />
                    <span className="text-[12px] font-semibold text-[var(--console-ink)]">
                      Investigative harness
                    </span>
                    {msg.epistemicStatus ? (
                      <Badge
                        variant="outline"
                        className="rounded-md font-[family-name:var(--console-font-mono)] text-[10px]"
                      >
                        {epistemicLabel(msg.epistemicStatus)}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}

                {msg.steps.length > 0 ? (
                  <ol className="space-y-1 rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)] p-2.5 text-[12px]">
                    {msg.steps.map((step) => (
                      <li key={step.id} className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--console-ink)]">
                            {step.label}
                          </span>
                          {step.detail ? (
                            <p className="console-meta truncate">{step.detail}</p>
                          ) : null}
                        </div>
                        <span className="console-meta shrink-0">
                          {step.engine} · {step.durationMs}ms
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : null}

                <p className="whitespace-pre-wrap text-[14px] leading-6 text-[var(--console-ink)]">
                  {msg.content}
                </p>

                {!isUser && msg.citations.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {msg.citations.map((cid) => {
                      const ev = evidenceMap.get(cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => onOpenEvidenceCitation(cid)}
                          className="console-filter workspace-prompt font-[family-name:var(--console-font-mono)] text-[11px]"
                        >
                          {ev?.originalFilename ?? cid.slice(0, 10)}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </article>
            );
          })}

          {busy && progress ? (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--console-ink)]">
                  {progress.message}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 text-[11px]"
                  onClick={onCancel}
                >
                  <StopCircle aria-hidden="true" className="size-3.5" />
                  Stop
                </Button>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-[var(--console-hairline)]">
                <div
                  className="h-full bg-[var(--console-offence)] transition-all"
                  style={{
                    width: `${progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 25}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {messages.length <= 1 ? (
            <div className="space-y-2 pt-2">
              <p className="console-meta">Quick objectives</p>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void onSend(q);
                    }}
                    className="console-filter workspace-prompt"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </ScrollArea>

      <div className="shrink-0 border-t border-[var(--console-hairline)] p-3">
        <form onSubmit={handleSubmit} className="mx-auto max-w-2xl space-y-2">
          {attachedIds.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {attachedIds.map((id) => {
                const ev = evidenceMap.get(id);
                return (
                  <span
                    key={id}
                    className="inline-flex max-w-full items-center gap-1 rounded-md wrap-anywhere border border-[var(--console-hairline)] bg-[var(--console-strip)] px-2 py-0.5 font-[family-name:var(--console-font-mono)] text-[11px]"
                  >
                    {ev?.originalFilename ?? id.slice(0, 8)}
                    <button
                      type="button"
                      aria-label={`Remove ${ev?.originalFilename ?? id}`}
                      onClick={() => onRemoveAttachment(id)}
                      className="text-[var(--console-muted)] hover:text-[var(--console-ink)]"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}

          <div className="flex items-end gap-2 rounded-lg border border-[var(--console-hairline)] bg-[var(--console-ground)] p-1.5 focus-within:border-[var(--console-ink)]">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 shrink-0"
              aria-label="Attach evidence files"
              onClick={onAttachFiles}
            >
              <Paperclip aria-hidden="true" weight="duotone" className="size-4" />
            </Button>
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (draft.trim() && !busy) {
                    const text = draft.trim();
                    setDraft('');
                    void onSend(text);
                  }
                }
              }}
              placeholder="Describe the investigative objective — tools, OCR, hashing & artifacts open automatically…"
              aria-label="Investigative objective"
              className="max-h-40 min-h-[42px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[14px] text-[var(--console-ink)] placeholder:text-[var(--console-muted)] focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              className="console-action h-9 shrink-0 gap-1.5"
              disabled={busy || !draft.trim()}
            >
              <PaperPlaneRight aria-hidden="true" weight="duotone" className="size-4" />
              Run
            </Button>
          </div>

          <p className="flex items-center gap-1.5 text-[11px] text-[var(--console-muted)]">
            <Lock aria-hidden="true" className="size-3 shrink-0" />
            Human investigators retain authority over all conclusions. Restricted evidence never
            leaves this machine without case-level authorization.
          </p>
        </form>
      </div>
    </div>
  );
}
