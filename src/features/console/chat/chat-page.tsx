import { ArrowDown } from '@phosphor-icons/react/dist/csr/ArrowDown';
import { ArrowUpRight } from '@phosphor-icons/react/dist/csr/ArrowUpRight';
import { Clock } from '@phosphor-icons/react/dist/csr/Clock';
import { Package } from '@phosphor-icons/react/dist/csr/Package';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import { Users } from '@phosphor-icons/react/dist/csr/Users';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaseRecord } from '#/features/console/data/types';
import { shortCaseTitle } from '#/features/console/shell/nav';
import { ChatAction } from './chat-action';
import { questionLimit } from './chat-intent';
import { Composer } from './composer';
import { ThreadBar } from './thread-bar';
import { versionsFor } from './threads';
import { Exchange } from './transcript';
import { useCaseChat } from './use-case-chat';

const starters = [
  { icon: Package, question: 'Why was invoice 8812 flagged?' },
  { icon: Users, question: 'What contradicts the original tip about Dunn?' },
  { icon: Clock, question: 'Build a timeline of this case' },
];

export function ChatPage({ caseRecord }: { caseRecord: CaseRecord }) {
  const caseId = caseRecord.id;
  const chat = useCaseChat(caseId);
  const { active, running, switchTo } = chat;
  const input = useRef<HTMLTextAreaElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const follow = useRef(true);
  const destination = useRef<number | null>(null);
  const openVersion = useCallback(
    (id: string, index: number) => {
      destination.current = index;
      switchTo(id);
    },
    [switchTo],
  );
  const lastTurn = running ?? active.turns.at(-1);
  const anchor = lastTurn && `${active.id}:${lastTurn.id}`;
  const focus = useCallback(() => requestAnimationFrame(() => input.current?.focus()), []);
  const latest = useCallback(() => {
    const el = viewport.current;
    if (el) el.scrollTop = el.scrollHeight;
    follow.current = true;
    setAway(false);
  }, []);

  useEffect(() => {
    const el = thread.current;
    if (!el || !anchor) return;
    const target = destination.current === null ? null : el.children.item(destination.current);
    destination.current = null;
    if (target instanceof HTMLElement) {
      follow.current = false;
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'start' });
    } else latest();
    const observer = new ResizeObserver(() => {
      if (follow.current) latest();
    });
    observer.observe(el);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [anchor, latest]);

  return (
    <section className="case-chat" aria-label="Case assistant">
      <ThreadBar chat={chat} focus={focus} />
      {chat.storageWarning && (
        <p className="chat-warning" role="alert">
          {chat.storageWarning}
        </p>
      )}
      <div className="chat-body">
        <div
          className="chat-scroll"
          ref={viewport}
          onScroll={(event) => {
            const el = event.currentTarget;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 64;
            setAway(!follow.current);
          }}
        >
          {lastTurn ? (
            <div
              className="chat-column chat-log"
              ref={thread}
              role="log"
              aria-label="Conversation"
              aria-live="off"
            >
              {active.turns.map((turn, i) => (
                <Exchange
                  key={turn.id}
                  caseId={caseId}
                  chat={chat.transcript}
                  turn={turn}
                  index={i}
                  versions={versionsFor(chat.threads, turn, i)}
                  openVersion={openVersion}
                  focus={focus}
                />
              ))}
              {running && (
                <Exchange
                  caseId={caseId}
                  chat={chat.transcript}
                  turn={running}
                  index={active.turns.length}
                  pending
                  focus={focus}
                />
              )}
            </div>
          ) : (
            <div className="chat-column chat-empty">
              <div className="chat-intro">
                <Sparkle weight="duotone" aria-hidden="true" />
                <h2>Ask about {shortCaseTitle(caseRecord.title)}</h2>
                <p>Search the case file and inspect the records behind each answer.</p>
              </div>
              <div className="chat-starters">
                {starters.map(({ icon: Icon, question }) => (
                  <button
                    key={question}
                    type="button"
                    disabled={!chat.ready}
                    onClick={() => {
                      if (active.draft.question.trim()) chat.start(undefined, question);
                      else chat.update({ draft: { ...active.draft, question } });
                      focus();
                    }}
                  >
                    <Icon weight="duotone" aria-hidden="true" />
                    <span>{question}</span>
                    <ArrowUpRight aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {lastTurn && away && (
          <ChatAction label="Jump to latest" className="chat-latest" onClick={latest}>
            <ArrowDown aria-hidden="true" />
          </ChatAction>
        )}
      </div>
      <div className="chat-column chat-dock">
        <Composer key={active.id} input={input} chat={chat} />
        <div className="chat-note">
          <span>Sample case · This tab only</span>
          {chat.setup.progress !== null ? (
            <span role="status">AI setup · {chat.setup.progress}%</span>
          ) : !running && active.draft.question.length > questionLimit - 200 ? (
            <span role="status">{questionLimit - active.draft.question.length} left</span>
          ) : (
            <span className="chat-shortcut">Shift + Enter for a new line</span>
          )}
        </div>
      </div>
      <span className="sr-only" role="status">
        {running ? 'Drafting' : active.turns.length ? `Answer ${active.turns.length} ready` : ''}
      </span>
    </section>
  );
}
