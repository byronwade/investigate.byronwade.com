import { ArrowUp } from '@phosphor-icons/react/dist/csr/ArrowUp';
import { At } from '@phosphor-icons/react/dist/csr/At';
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { LineSegment } from '@phosphor-icons/react/dist/csr/LineSegment';
import { MagnifyingGlass } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Sparkle } from '@phosphor-icons/react/dist/csr/Sparkle';
import { Stop } from '@phosphor-icons/react/dist/csr/Stop';
import { X } from '@phosphor-icons/react/dist/csr/X';
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '#/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu';
import { prompts, selectedSources, sourceText } from './case-search';
import { ChatAction } from './chat-action';
import { questionLimit } from './chat-intent';
import type { useCaseChat } from './use-case-chat';

type Picker = { token: '@' | '/'; start: number; end: number; index: number; toolbar?: boolean };

function tokenAt(text: string, end: number): Picker | null {
  const match = /(?:^|\s)([@/][^\s@/]*)$/.exec(text.slice(0, end));
  const token = match?.[1];
  if (!token) return null;
  return { token: token.startsWith('@') ? '@' : '/', start: end - token.length, end, index: 0 };
}

export function Composer({
  chat,
  input,
}: {
  chat: ReturnType<typeof useCaseChat>;
  input: RefObject<HTMLTextAreaElement | null>;
}) {
  const { active, running, update, sources, useDevice, available, setUseDevice, setup } = chat;
  const [confirmSetup, setConfirmSetup] = useState(false);
  const { draft } = active;
  const [picker, setPicker] = useState<Picker | null>(null);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const question = running ? '' : draft.question;
  const scope = running ? [] : draft.scope;
  const isSource = picker?.token === '@';
  const query = picker
    ? question.slice(picker.start + (picker.toolbar ? 0 : 1), picker.end).toLowerCase()
    : '';
  const choices = !picker
    ? []
    : isSource
      ? sources
          .filter((s) => !scope.includes(s.id) && sourceText(s).toLowerCase().includes(query))
          .map((s) => ({ value: s.id, label: `${s.area} · ${s.label}`, description: s.text }))
      : prompts
          .filter((p) => `${p.command} ${p.question}`.toLowerCase().includes(query))
          .map((p) => ({ value: p.command, label: p.command, description: p.question }));
  const showList = !!picker && choices.length > 0;

  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = 'auto';
    if (question) field.style.height = `${field.scrollHeight}px`;
  }, [input, question]);

  useEffect(() => {
    if (picker) list.current?.children.item(picker.index)?.scrollIntoView?.({ block: 'nearest' });
  }, [picker]);

  function placeCursor(at: number) {
    input.current?.focus();
    requestAnimationFrame(() => input.current?.setSelectionRange(at, at));
  }

  function choose(index: number) {
    const choice = choices[index];
    if (!picker || !choice) return;
    const before = question.slice(0, picker.start);
    const after = question.slice(picker.end);
    const space = before && !/\s$/.test(before) ? ' ' : '';
    const text = isSource ? '' : space + choice.description;
    const next = before + text + after;
    if (next.length > questionLimit) return;
    update({ draft: { question: next, scope: isSource ? [...scope, choice.value] : scope } });
    setPicker(null);
    placeCursor(before.length + text.length);
  }

  function openPicker(token: '@' | '/') {
    const start = input.current?.selectionStart ?? question.length;
    setPicker({ token, start, end: start, index: 0, toolbar: true });
    placeCursor(start);
  }

  function keydown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (picker && event.key === 'Escape') {
      event.preventDefault();
      setPicker(null);
      return;
    }
    if (picker && showList && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      setPicker({ ...picker, index: (picker.index + direction + choices.length) % choices.length });
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (picker) choose(picker.index);
      else void chat.send(draft);
    }
  }

  return (
    <form
      className="chat-compose"
      aria-label="Case question"
      onSubmit={(event) => {
        event.preventDefault();
        setPicker(null);
        void chat.send(draft);
        input.current?.focus();
      }}
    >
      {picker && (
        <div className="chat-picker">
          <div className="chat-kicker">{isSource ? 'Case sources' : 'Quick prompts'}</div>
          <div
            role="listbox"
            aria-label={isSource ? 'Case sources' : 'Quick prompts'}
            id={listId}
            ref={list}
          >
            {choices.map((choice, i) => (
              <button
                key={choice.value}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                aria-selected={picker.index === i}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(i)}
              >
                <span>{choice.label}</span>
                <span>{choice.description}</span>
              </button>
            ))}
          </div>
          {!showList && <p role="status">No matches. Try another word or press Escape.</p>}
        </div>
      )}
      {scope.length > 0 && (
        <fieldset className="chat-scope" aria-label="Selected sources">
          {selectedSources(sources, scope).map((s) => (
            <button
              type="button"
              key={s.id}
              aria-label={`Remove ${s.label}`}
              title={s.text}
              onClick={() => {
                update({ draft: { ...draft, scope: scope.filter((id) => id !== s.id) } });
                input.current?.focus();
              }}
            >
              <span>{s.label}</span>
              <X aria-hidden="true" />
            </button>
          ))}
        </fieldset>
      )}
      <textarea
        ref={input}
        value={question}
        rows={1}
        disabled={!chat.ready}
        readOnly={!!running}
        placeholder={running ? 'Drafting an answer…' : 'Ask about this case…'}
        aria-label="Ask the case"
        aria-autocomplete="list"
        aria-controls={picker ? listId : undefined}
        aria-activedescendant={showList ? `${listId}-${picker?.index}` : undefined}
        maxLength={questionLimit}
        onKeyDown={keydown}
        onChange={(event) => {
          const { value, selectionStart } = event.currentTarget;
          update({ draft: { ...draft, question: value } });
          if (
            picker?.toolbar &&
            selectionStart >= picker.start &&
            !/[\s@/]/.test(value.slice(picker.start, selectionStart))
          ) {
            setPicker({ ...picker, end: selectionStart, index: 0 });
          } else setPicker(tokenAt(value, selectionStart));
        }}
        onBlur={() => setPicker(null)}
        onClick={() => setPicker(null)}
        onKeyUp={(event) => {
          if (['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) setPicker(null);
        }}
      />
      <div className="chat-tools">
        <ChatAction
          label="Add a case source"
          disabled={!!running || !chat.ready}
          onClick={() => openPicker('@')}
        >
          <At aria-hidden="true" />
        </ChatAction>
        <ChatAction
          label="Quick prompts"
          disabled={!!running || !chat.ready}
          onClick={() => openPicker('/')}
        >
          <LineSegment aria-hidden="true" />
        </ChatAction>
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="console-action chat-mode"
              disabled={!!running || !chat.ready}
            >
              {useDevice ? (
                <Sparkle weight="duotone" aria-hidden="true" />
              ) : (
                <MagnifyingGlass weight="duotone" aria-hidden="true" />
              )}
              {useDevice ? 'On-device AI' : 'Case search'}
              <CaretDown className="size-3" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            data-surface="console"
            align="end"
            side="top"
            className="chat-mode-menu"
          >
            <DropdownMenuItem onSelect={() => setUseDevice(false)}>
              <strong>Case search</strong>
              <span>Show matching excerpts from this case.</span>
            </DropdownMenuItem>
            {setup.progress !== null ? (
              <DropdownMenuItem onSelect={setup.cancel}>
                <strong>Cancel setup</strong>
                <span>Preparing on-device AI · {setup.progress}%</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={setup.status === 'unavailable'}
                onSelect={() => (available ? setUseDevice(true) : setConfirmSetup(true))}
              >
                <strong>On-device AI</strong>
                <span>
                  {available
                    ? 'Draft from case records in this browser.'
                    : setup.status !== 'unavailable'
                      ? 'Set up a model in this browser.'
                      : 'Unavailable in this browser.'}
                </span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog open={confirmSetup} onOpenChange={setConfirmSetup}>
          <DialogContent data-surface="console" className="chat-dialog">
            <DialogTitle>Set up on-device AI?</DialogTitle>
            <DialogDescription>
              Your browser may download several gigabytes of model data. Use an unmetered
              connection. Setup sends no questions or case records. You can keep using case search
              while it runs.
            </DialogDescription>
            <div className="chat-dialog-actions justify-end">
              <DialogClose asChild>
                <Button type="button" variant="ghost" size="sm" className="console-action">
                  Cancel
                </Button>
              </DialogClose>
              <DialogClose asChild>
                <Button
                  type="button"
                  size="sm"
                  className="console-action"
                  onClick={() => void setup.start()}
                >
                  Start setup
                </Button>
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>
        {running ? (
          <ChatAction className="chat-send" label="Stop drafting" onClick={chat.stop}>
            <Stop weight="fill" aria-hidden="true" />
          </ChatAction>
        ) : (
          <ChatAction
            type="submit"
            className="chat-send"
            label="Send question"
            disabled={!chat.ready || !question.trim() || (!!picker && !picker.toolbar)}
          >
            <ArrowUp aria-hidden="true" />
          </ChatAction>
        )}
      </div>
    </form>
  );
}
