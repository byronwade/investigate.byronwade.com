import { ArrowBendUpLeft } from '@phosphor-icons/react/dist/csr/ArrowBendUpLeft';
import { ArrowCounterClockwise } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CaretLeft } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Copy } from '@phosphor-icons/react/dist/csr/Copy';
import { GitBranch } from '@phosphor-icons/react/dist/csr/GitBranch';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import { memo, type ReactNode, useRef } from 'react';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog';
import { ConsoleLink } from '#/features/console/shell/console-link';
import { useConsoleToast } from '#/features/console/ui/console-toast';
import { type CaseSource, selectedSources, sourceText } from './case-search';
import { ChatAction } from './chat-action';
import type { Turn, versionsFor } from './threads';
import type { useCaseChat } from './use-case-chat';

const messages = {
  review:
    'This decision requires human review. You can check the case record or open the approvals queue.',
  empty: 'No matching records in this case. Try a name, an evidence ID or a different source.',
  stopped: 'Draft stopped.',
  error: 'On-device drafting failed. Try again or search the records directly.',
};

function Citation({
  source,
  caseId,
  number,
  onUse,
  inline = false,
  row = false,
}: {
  source: CaseSource;
  caseId: string;
  number: number;
  onUse: ((id: string) => void) | undefined;
  inline?: boolean;
  row?: boolean;
}) {
  const carry = useRef(false);
  const page = source.area === 'People' ? `people/${source.id}` : source.area.toLowerCase();
  const detail =
    source.area === 'Leads' || source.area === 'Timeline' || source.area === 'People'
      ? ` · ${source.detail}`
      : '';
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={row ? 'chat-record' : inline ? 'chat-inline-citation' : 'chat-citation'}
          aria-label={`${inline ? 'View reference' : 'Inspect'} ${source.label}, source ${number}${row ? `, ${source.area}${detail}. ${source.text}` : ''}`}
        >
          {row ? (
            <>
              <span className="chat-record-heading">
                <span>{number}</span>
                {source.area} · {source.label}
                {detail}
              </span>
              <span>{source.text}</span>
              <CaretRight aria-hidden="true" />
            </>
          ) : inline ? (
            `[${number}]`
          ) : (
            <>
              <span>{number}</span> {source.label}
            </>
          )}
        </button>
      </DialogTrigger>
      <DialogContent
        data-surface="console"
        className="chat-dialog"
        onCloseAutoFocus={(event) => {
          if (!carry.current) return;
          carry.current = false;
          event.preventDefault();
          onUse?.(source.id);
        }}
      >
        <div>
          <DialogTitle>{source.label}</DialogTitle>
          <DialogDescription>
            {source.area} · {source.detail}
          </DialogDescription>
        </div>
        <p className="chat-excerpt">{source.text}</p>
        <div className="chat-dialog-actions">
          <Button asChild variant="outline" size="sm" className="console-action">
            <ConsoleLink to={`/console/cases/${caseId}/${page}`}>Open {source.area}</ConsoleLink>
          </Button>
          {onUse && (
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="sm"
                className="console-action"
                onClick={() => {
                  carry.current = true;
                }}
              >
                Use this source
              </Button>
            </DialogClose>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const Exchange = memo(function Exchange({
  caseId,
  chat,
  turn,
  index,
  pending = false,
  focus,
  versions,
  openVersion,
}: {
  caseId: string;
  chat: ReturnType<typeof useCaseChat>['transcript'];
  turn: Turn;
  index: number;
  pending?: boolean;
  focus: () => void;
  versions?: ReturnType<typeof versionsFor>;
  openVersion?: (id: string, index: number) => void;
}) {
  const { push } = useConsoleToast();
  const { answer, question, scope } = turn;
  const records = selectedSources(chat.sources, answer.ids);
  const first = records[0];
  const showExcerpt =
    records.length === 1 ||
    (first?.area === 'Overview' && records.some((s) => s.area !== 'Overview'));
  const related = showExcerpt ? records.slice(1) : records;
  const { busy } = chat;
  function followUp(ids: string[]) {
    chat.addSources(ids);
    focus();
  }
  const onUse = busy ? undefined : (id: string) => followUp([id]);
  const device = answer.kind === 'device';
  const failure = answer.kind === 'error' || answer.kind === 'stopped';
  const message =
    answer.kind === 'records' || answer.kind === 'device' ? answer.text : messages[answer.kind];

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      push('Copied', 'ok');
    } catch {
      push('Copy failed. Select the text to copy it manually.', 'warn');
    }
  }
  function copyAnswer() {
    const lines = records.map((s, i) => `[${i + 1}] ${sourceText(s)}`);
    if (device) lines.unshift('On-device AI draft · Check against the records');
    if (message) lines.unshift(message);
    void copy(lines.join('\n\n'));
  }

  // Only turn a reference into a control when it maps to a supplied record.
  function renderDraft(text: string) {
    const parts: ReactNode[] = [];
    let from = 0;
    for (const match of text.matchAll(/\[(\d{1,3})\]/g)) {
      const number = Number(match[1]);
      const source = records[number - 1];
      if (!source) continue;
      parts.push(
        text.slice(from, match.index),
        <Citation
          key={match.index}
          inline
          source={source}
          caseId={caseId}
          number={number}
          onUse={onUse}
        />,
      );
      from = match.index + match[0].length;
    }
    return [...parts, text.slice(from)];
  }

  return (
    <article className="chat-exchange" aria-label={`Exchange ${index + 1}`} tabIndex={-1}>
      <div className="chat-question">
        {scope.length > 0 && (
          <div className="chat-context">
            {selectedSources(chat.sources, scope)
              .map((s) => s.label)
              .join(' · ')}
          </div>
        )}
        <p>{question}</p>
        <fieldset aria-label="Question actions" className="chat-tools">
          {versions && (
            <div className="chat-versions console-meta">
              <ChatAction
                label="Previous version"
                disabled={busy || !versions.previous}
                onClick={() => versions.previous && openVersion?.(versions.previous, index)}
              >
                <CaretLeft aria-hidden="true" />
              </ChatAction>
              <span>{versions.label}</span>
              <ChatAction
                label="Next version"
                disabled={busy || !versions.next}
                onClick={() => versions.next && openVersion?.(versions.next, index)}
              >
                <CaretRight aria-hidden="true" />
              </ChatAction>
            </div>
          )}
          <ChatAction label="Copy question" onClick={() => void copy(question)}>
            <Copy aria-hidden="true" />
          </ChatAction>
          <ChatAction
            label="Edit as new branch"
            disabled={busy}
            onClick={() => {
              chat.start(index);
              focus();
            }}
          >
            <GitBranch aria-hidden="true" />
          </ChatAction>
        </fieldset>
      </div>
      <div className="chat-answer">
        <div className="chat-byline">
          <Sparkle aria-hidden="true" weight="duotone" />
          {device ? 'On-device draft' : failure ? 'On-device AI' : 'Case search'}
          {device && <span>Check against the records</span>}
        </div>
        {pending && !message && <p role="status">Drafting from case records…</p>}
        {message && (
          <p className="chat-prose">{device && !pending ? renderDraft(message) : message}</p>
        )}
        {answer.kind === 'review' && (
          <ConsoleLink className="chat-link" to={`/console/cases/${caseId}/approvals`}>
            Open approvals
          </ConsoleLink>
        )}
        {answer.kind === 'records' && showExcerpt && first && (
          <div className="chat-match">
            <p>{first.text}</p>
            <Citation source={first} caseId={caseId} number={1} onUse={onUse} />
            <span className="chat-origin">
              {first.area}
              {first.area === 'Leads' ? ` · ${first.detail}` : ''}
            </span>
          </div>
        )}
        {answer.kind === 'records' && related.length > 0 && (
          <div className="chat-related">
            {showExcerpt && <p>Related records</p>}
            {related.map((source, i) => (
              <Citation
                key={source.id}
                source={source}
                caseId={caseId}
                number={i + (showExcerpt ? 2 : 1)}
                onUse={onUse}
                row
              />
            ))}
          </div>
        )}
        {device && !pending && (
          <details className="chat-sources">
            <summary>
              {records.length} {records.length === 1 ? 'source' : 'sources'} provided
            </summary>
            {records.map((source, i) => (
              <Citation
                key={source.id}
                source={source}
                caseId={caseId}
                number={i + 1}
                onUse={onUse}
              />
            ))}
          </details>
        )}
        {!pending && (
          <fieldset aria-label="Answer actions" className="chat-tools">
            {!failure && (
              <ChatAction label="Copy answer with sources" onClick={copyAnswer}>
                <Copy aria-hidden="true" />
              </ChatAction>
            )}
            {records.length > 0 && (
              <ChatAction
                label="Follow up on these sources"
                disabled={busy}
                onClick={() => followUp(answer.ids)}
              >
                <ArrowBendUpLeft aria-hidden="true" />
              </ChatAction>
            )}
            {(device || failure) && (
              <ChatAction
                label="Revise draft in a new branch"
                disabled={busy}
                onClick={() => {
                  chat.start(index);
                  chat.setUseDevice(chat.available);
                  focus();
                }}
              >
                <ArrowCounterClockwise aria-hidden="true" />
              </ChatAction>
            )}
            {failure && (
              <Button
                className="console-action"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  chat.start(index);
                  chat.setUseDevice(false);
                  focus();
                }}
              >
                Use case search
              </Button>
            )}
          </fieldset>
        )}
      </div>
    </article>
  );
});
