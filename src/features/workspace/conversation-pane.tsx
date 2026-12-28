'use client';

import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { Lock } from '@phosphor-icons/react/dist/csr/Lock';
import { Paperclip } from '@phosphor-icons/react/dist/csr/Paperclip';
import { PaperPlaneRight } from '@phosphor-icons/react/dist/csr/PaperPlaneRight';
import { ShieldWarning } from '@phosphor-icons/react/dist/csr/ShieldWarning';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import { StopCircle } from '@phosphor-icons/react/dist/csr/StopCircle';
import { X } from '@phosphor-icons/react/dist/csr/X';
import type * as React from 'react';
import { useState } from 'react';

import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { ScrollArea } from '#/components/ui/scroll-area';
import { evaluateCognitiveForcingGate } from '#/lib/shared/accuracy/conformal-calibration';
import { epistemicLabel } from '#/lib/shared/harness-display';
import type {
  CaseRecordDto,
  ChatMessageDto,
  EvidenceItemDto,
  FindingRecordDto,
  HumanReviewInputDto,
  HumanReviewStatus,
  ProgressEventDto,
} from '#/lib/shared/harness-types';

const MIN_REVIEW_RATIONALE_CHARS = 24;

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
  onRecordHumanReview,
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
  onOpenEvidenceCitation: (evidenceId: string) => Promise<boolean>;
  onRecordHumanReview?: (input: HumanReviewInputDto) => Promise<FindingRecordDto | undefined>;
}): React.JSX.Element {
  const [draft, setDraft] = useState('');
  const [viewedByMsg, setViewedByMsg] = useState<Record<string, string[]>>({});
  const [openReviewMsgId, setOpenReviewMsgId] = useState<string | null>(null);
  const [rationalesByMsg, setRationalesByMsg] = useState<Record<string, string>>({});
  const [statusByMsg, setStatusByMsg] = useState<Record<string, HumanReviewStatus>>({});
  const [submittingMsgId, setSubmittingMsgId] = useState<string | null>(null);
  const [errorByMsg, setErrorByMsg] = useState<Record<string, string | null>>({});
  const [submittedByMsg, setSubmittedByMsg] = useState<
    Record<string, { at: string; citationCount: number; epistemicStatus: HumanReviewStatus }>
  >({});

  function markCitationViewed(msgId: string, citationId: string) {
    setViewedByMsg((prev) => {
      const existing = prev[msgId] ?? [];
      if (existing.includes(citationId)) return prev;
      return { ...prev, [msgId]: [...existing, citationId] };
    });
  }

  async function handleInspectCitation(msgId: string, citationId: string) {
    const opened = await onOpenEvidenceCitation(citationId);
    if (opened) {
      markCitationViewed(msgId, citationId);
    } else {
      setErrorByMsg((prev) => ({
        ...prev,
        [msgId]: `Unable to open evidence ${citationId} for inspection.`,
      }));
    }
  }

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
            const hasCitationWarning = !isUser && msg.content.includes('[Citation Gate Warning]');
            const hasSecurityNotice = !isUser && msg.content.includes('[Security Notice]');
            const hasPremiseConflict =
              !isUser && msg.content.includes('[Contra-Factual Premise Check]');
            const hasCrossConflict = !isUser && msg.content.includes('[Cross-Document Conflict]');
            const viewedForMsg = viewedByMsg[msg.id] ?? [];
            const viewedSet = new Set(viewedForMsg);
            const isReviewOpen = openReviewMsgId === msg.id;
            const rationale = rationalesByMsg[msg.id] ?? '';
            const selectedStatus: HumanReviewStatus = statusByMsg[msg.id] ?? 'verified';
            const reviewError = errorByMsg[msg.id] ?? null;
            const isSubmitting = submittingMsgId === msg.id;
            const submitted = submittedByMsg[msg.id];
            const reviewGate = !isUser
              ? evaluateCognitiveForcingGate(
                  {
                    requiredSpanIds: msg.citations,
                    viewedSpanIds: viewedForMsg,
                    writtenRationale: rationale,
                    aiSynthesisRevealed: true,
                  },
                  MIN_REVIEW_RATIONALE_CHARS,
                )
              : null;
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

                {hasCitationWarning ||
                hasSecurityNotice ||
                hasPremiseConflict ||
                hasCrossConflict ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)] px-3 py-2 text-[12px] text-[var(--console-ink)]"
                  >
                    <ShieldWarning
                      aria-hidden="true"
                      weight="duotone"
                      className="mt-0.5 size-4 shrink-0 text-[var(--console-sensor)]"
                    />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        {[
                          hasCitationWarning ? 'Citation Gate Warning' : null,
                          hasSecurityNotice ? 'Security Notice' : null,
                          hasPremiseConflict ? 'Contra-Factual Premise Check' : null,
                          hasCrossConflict ? 'Cross-Document Conflict' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p className="console-meta">
                        Verify primary evidence directly before relying on this synthesis.
                      </p>
                    </div>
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
                  <div className="space-y-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.citations.map((cid) => {
                        const ev = evidenceMap.get(cid);
                        const inspected = viewedSet.has(cid);
                        return (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => {
                              void handleInspectCitation(msg.id, cid);
                            }}
                            aria-label={`${ev?.originalFilename ?? cid.slice(0, 10)}${inspected ? ' (inspected)' : ''}`}
                            className="console-filter workspace-prompt inline-flex items-center gap-1 font-[family-name:var(--console-font-mono)] text-[11px]"
                          >
                            {inspected ? (
                              <CheckCircle
                                aria-hidden="true"
                                weight="duotone"
                                className="size-3 text-[var(--console-activity)]"
                              />
                            ) : null}
                            <span>{ev?.originalFilename ?? cid.slice(0, 10)}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-expanded={isReviewOpen}
                        aria-controls={`review-gate-${msg.id}`}
                        onClick={() => setOpenReviewMsgId(isReviewOpen ? null : msg.id)}
                        className="console-filter text-[11px]"
                      >
                        Human review gate
                      </button>
                    </div>

                    {submitted ? (
                      <p
                        role="status"
                        className="flex items-center gap-1.5 text-[12px] text-[var(--console-activity)]"
                      >
                        <CheckCircle aria-hidden="true" weight="duotone" className="size-3.5" />
                        <span>
                          Human review recorded ({epistemicLabel(submitted.epistemicStatus)} ·{' '}
                          {submitted.citationCount} citation
                          {submitted.citationCount === 1 ? '' : 's'} inspected · {submitted.at}).
                        </span>
                      </p>
                    ) : null}

                    {isReviewOpen && reviewGate ? (
                      <div
                        id={`review-gate-${msg.id}`}
                        className="space-y-3 rounded-md border border-[var(--console-hairline)] bg-[var(--console-strip)] p-3"
                      >
                        <div className="space-y-1">
                          <p className="text-[12px] font-semibold text-[var(--console-ink)]">
                            Independent evidence verification
                          </p>
                          <p className="console-meta">
                            Open every cited item and record your factual basis before signing off.
                          </p>
                        </div>

                        {reviewGate.missingSpanIds.length > 0 ? (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-medium text-[var(--console-sensor)]">
                              Uninspected citations ({reviewGate.missingSpanIds.length} remaining):
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {reviewGate.missingSpanIds.map((cid) => {
                                const ev = evidenceMap.get(cid);
                                const label = ev?.originalFilename ?? cid.slice(0, 10);
                                return (
                                  <button
                                    key={cid}
                                    type="button"
                                    onClick={() => {
                                      void handleInspectCitation(msg.id, cid);
                                    }}
                                    className="console-filter workspace-prompt font-[family-name:var(--console-font-mono)] text-[11px]"
                                  >
                                    Inspect {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <p className="text-[12px] text-[var(--console-activity)]">
                            All {msg.citations.length} cited evidence item(s) inspected.
                          </p>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`review-rationale-${msg.id}`}
                              className="text-[12px] font-medium text-[var(--console-ink)]"
                            >
                              Written factual basis (min {MIN_REVIEW_RATIONALE_CHARS} characters)
                            </label>
                            <span className="console-meta font-[family-name:var(--console-font-mono)]">
                              {rationale.trim().length}/{MIN_REVIEW_RATIONALE_CHARS}
                            </span>
                          </div>
                          <textarea
                            id={`review-rationale-${msg.id}`}
                            rows={2}
                            value={rationale}
                            onChange={(e) =>
                              setRationalesByMsg((prev) => ({ ...prev, [msg.id]: e.target.value }))
                            }
                            placeholder="Record the specific source facts checked from the primary evidence…"
                            className="console-field w-full resize-y rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2.5 py-1.5 text-[12px] text-[var(--console-ink)] placeholder:text-[var(--console-muted)]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor={`review-status-${msg.id}`}
                            className="block text-[12px] font-medium text-[var(--console-ink)]"
                          >
                            Adjudication status
                          </label>
                          <select
                            id={`review-status-${msg.id}`}
                            value={selectedStatus}
                            onChange={(e) =>
                              setStatusByMsg((prev) => ({
                                ...prev,
                                [msg.id]: e.target.value as HumanReviewStatus,
                              }))
                            }
                            className="console-field h-8 w-full rounded-md border border-[var(--console-hairline)] bg-[var(--console-ground)] px-2 text-[12px] text-[var(--console-ink)] sm:w-52"
                          >
                            <option value="verified">Verified</option>
                            <option value="corroborated">Corroborated</option>
                            <option value="conflicting">Conflicting</option>
                            <option value="unknown">Unknown</option>
                          </select>
                        </div>

                        {reviewError ? (
                          <p role="alert" className="text-[12px] text-[var(--console-danger)]">
                            {reviewError}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="console-meta">
                            {reviewGate.canSubmitDecision
                              ? 'Ready to record investigator review.'
                              : 'Requires all citations viewed and written rationale.'}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            className="console-action"
                            disabled={!reviewGate.canSubmitDecision || isSubmitting}
                            onClick={() => {
                              void (async () => {
                                setErrorByMsg((prev) => ({ ...prev, [msg.id]: null }));
                                if (onRecordHumanReview && activeCase) {
                                  setSubmittingMsgId(msg.id);
                                  try {
                                    await onRecordHumanReview({
                                      caseId: activeCase.id,
                                      messageId: msg.id,
                                      requiredEvidenceIds: msg.citations,
                                      viewedEvidenceIds: viewedForMsg,
                                      rationale: rationale.trim(),
                                      epistemicStatus: selectedStatus,
                                    });
                                  } catch (err) {
                                    setErrorByMsg((prev) => ({
                                      ...prev,
                                      [msg.id]:
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to record human review',
                                    }));
                                    return;
                                  } finally {
                                    setSubmittingMsgId(null);
                                  }
                                }
                                setSubmittedByMsg((prev) => ({
                                  ...prev,
                                  [msg.id]: {
                                    at: new Date().toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    }),
                                    citationCount: msg.citations.length,
                                    epistemicStatus: selectedStatus,
                                  },
                                }));
                              })();
                            }}
                          >
                            {isSubmitting ? 'Recording…' : 'Record human review'}
                          </Button>
                        </div>
                      </div>
                    ) : null}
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
