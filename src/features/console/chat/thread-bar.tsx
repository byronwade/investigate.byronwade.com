import { ArrowBendUpLeft } from '@phosphor-icons/react/dist/csr/ArrowBendUpLeft';
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { Clock } from '@phosphor-icons/react/dist/csr/Clock';
import { PencilSimple } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { Trash } from '@phosphor-icons/react/dist/csr/Trash';
import { useState } from 'react';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog';
import { selectedSources, sourceText } from './case-search';
import { ChatAction } from './chat-action';
import { type Thread, threadTitle } from './threads';
import type { useCaseChat } from './use-case-chat';

type Chat = ReturnType<typeof useCaseChat>;

export function ThreadBar({ chat, focus }: { chat: Chat; focus: () => void }) {
  const { active, threads, running } = chat;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<'rename' | 'delete' | null>(null);
  const parent = threads.find((t) => t.id === active.parentId);
  const term = query.trim().toLowerCase();
  function matches(thread: Thread) {
    if (!term) return true;
    return [
      threadTitle(thread),
      thread.draft.question,
      ...thread.turns.flatMap((t) => [
        t.question,
        t.answer.text ?? '',
        ...selectedSources(chat.sources, t.answer.ids).map(sourceText),
      ]),
    ].some((text) => text.toLowerCase().includes(term));
  }
  const filtered = open ? threads.filter(matches) : [];

  return (
    <header className="chat-bar">
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          setQuery('');
          setEditing(null);
        }}
      >
        <h1 className="min-w-0" aria-label={`Case chat · ${threadTitle(active).slice(0, 100)}`}>
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="console-action chat-history"
              title="Thread history"
              aria-label="Thread history"
              disabled={!!running || !chat.ready}
            >
              <Clock aria-hidden="true" weight="duotone" />
              <span className="truncate">
                {active.title || active.turns.length || active.parentId
                  ? threadTitle(active).slice(0, 100)
                  : 'Thread history'}
              </span>
              <CaretDown aria-hidden="true" className="size-3" />
            </Button>
          </DialogTrigger>
        </h1>
        <DialogContent data-surface="console" className="chat-dialog">
          <div>
            <DialogTitle>Thread history</DialogTitle>
            <DialogDescription>Saved in this tab for the current case.</DialogDescription>
          </div>
          <input
            aria-label="Search threads"
            className="console-field"
            placeholder="Search questions and answers"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="console-list chat-threads">
            {!filtered.length && <p role="status">No matching threads.</p>}
            {filtered.map((thread) => (
              <div className="chat-thread" key={thread.id}>
                <button
                  type="button"
                  className="console-row"
                  aria-current={thread.id === active.id ? 'true' : undefined}
                  onClick={() => {
                    chat.switchTo(thread.id);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{threadTitle(thread).slice(0, 100)}</span>
                  <span className="console-meta">
                    {thread.draft.question
                      ? 'Draft'
                      : thread.turns.length + (thread.turns.length === 1 ? ' turn' : ' turns')}
                  </span>
                </button>
                {thread.id === active.id && (
                  <>
                    <ChatAction label="Rename thread" onClick={() => setEditing('rename')}>
                      <PencilSimple aria-hidden="true" />
                    </ChatAction>
                    <ChatAction label="Delete thread" onClick={() => setEditing('delete')}>
                      <Trash aria-hidden="true" />
                    </ChatAction>
                  </>
                )}
              </div>
            ))}
          </div>
          {editing === 'rename' && (
            <form
              className="chat-dialog-actions"
              onSubmit={(event) => {
                event.preventDefault();
                const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
                if (title) {
                  chat.update({ title });
                  setEditing(null);
                  setQuery('');
                }
              }}
            >
              <input
                className="console-field"
                name="title"
                required
                pattern={/.*\S.*/.source}
                title="Enter a thread name"
                maxLength={100}
                aria-label="Thread name"
                defaultValue={threadTitle(active).slice(0, 100)}
              />
              <Button size="sm" className="console-action" type="submit">
                Save
              </Button>
              <Button
                size="sm"
                className="console-action"
                type="button"
                variant="ghost"
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
            </form>
          )}
          {editing === 'delete' && (
            <div className="chat-dialog-actions">
              <span>Delete this thread and its draft?</span>
              <Button
                className="console-action"
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
              <Button
                className="console-action"
                type="button"
                size="sm"
                onClick={() => {
                  chat.remove(active.id);
                  setEditing(null);
                  setQuery('');
                }}
              >
                Delete
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <div className="flex-1" />
      {parent && (
        <ChatAction
          label="Return to original thread"
          disabled={!!running}
          onClick={() => {
            chat.switchTo(parent.id);
            focus();
          }}
        >
          <ArrowBendUpLeft aria-hidden="true" />
        </ChatAction>
      )}
      <Button
        type="button"
        className="console-action chat-new"
        variant="ghost"
        size="sm"
        disabled={!!running || !chat.ready}
        onClick={() => {
          chat.start();
          focus();
        }}
      >
        <Plus aria-hidden="true" weight="bold" /> New thread
      </Button>
    </header>
  );
}
