import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { caseSources, searchCase, selectedSources } from './case-search';
import { ChatIntentContext } from './chat-intent';
import { draftAnswer } from './device';
import {
  type Answer,
  addThread,
  type Draft,
  emptyThread,
  readThreads,
  type Thread,
  type Turn,
} from './threads';
import { useDeviceSetup } from './use-device-setup';

function newId() {
  // Keep saved variants in creation order even when switching threads changes recency.
  return `${Date.now().toString(36)}-${crypto.randomUUID()}`;
}

export function useCaseChat(caseId: string) {
  const sources = useMemo(() => caseSources(caseId), [caseId]);
  const [threads, setThreads] = useState<Thread[]>(() => [emptyThread('initial')]);
  const [ready, setReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState('');
  const setup = useDeviceSetup();
  const available = setup.status === 'available';
  const [useDevice, setUseDevice] = useState(false);
  const [running, setRunning] = useState<Turn | null>(null);
  const request = useRef<AbortController | null>(null);
  const navigation = useContext(ChatIntentContext);
  const key = `investigate.chat.v1.${caseId}`;
  const active = threads[0] ?? emptyThread('initial');

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const saved = readThreads(raw, sources);
        if (saved) {
          setThreads(saved.threads);
          if (saved.skipped)
            setStorageWarning('Some threads could not be restored. Check the case records.');
        } else setStorageWarning('Saved history could not be read. Started a fresh thread.');
      }
    } catch {
      setStorageWarning('Tab history is unavailable. Keep this page open.');
    }
    setReady(true);
    return () => {
      const pending = request.current;
      request.current = null;
      pending?.abort();
    };
  }, [key, sources]);

  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(threads));
    } catch {
      setStorageWarning('Tab history is unavailable. Keep this page open.');
    }
  }, [ready, key, threads]);

  const start = useCallback((editIndex?: number, question = '') => {
    const id = newId();
    setThreads((current) => {
      const next = addThread(current, id, editIndex);
      if (question && next[0]) next[0].draft.question = question;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!ready || running || navigation?.intent?.caseId !== caseId) return;
    start(undefined, navigation.intent.question);
    navigation.setIntent(null);
  }, [caseId, navigation, ready, running, start]);

  const update = useCallback((patch: Partial<Thread>) => {
    setThreads((current) => current.map((thread, i) => (i ? thread : { ...thread, ...patch })));
  }, []);

  const addSources = useCallback((ids: string[]) => {
    setThreads((current) =>
      current.map((thread, i) => {
        if (i) return thread;
        const scope = [...new Set([...thread.draft.scope, ...ids])];
        return { ...thread, draft: { ...thread.draft, scope } };
      }),
    );
  }, []);

  // A keystroke or a streamed token should not render every earlier source dialog again.
  const busy = !!running;
  const transcript = useMemo(
    () => ({ sources, start, addSources, available, setUseDevice, busy }),
    [sources, start, addSources, available, busy],
  );

  const switchTo = useCallback((id: string) => {
    if (request.current) return;
    setThreads((current) => {
      const thread = current.find((t) => t.id === id);
      if (!thread) return current;
      return [
        thread,
        ...current.filter(
          (t) =>
            t.id !== id && (t.title || t.turns.length || t.draft.question || t.draft.scope.length),
        ),
      ];
    });
  }, []);

  function remove(id: string) {
    const rest = threads.filter((t) => t.id !== id);
    setThreads(rest.length ? rest : [emptyThread(newId())]);
  }

  async function send(draft: Draft, device = useDevice) {
    const question = draft.question.trim();
    if (!ready || !question || request.current) return;
    const scope = draft.scope;
    const id = newId();
    const found = searchCase(sources, question, scope, active.turns.at(-1)?.answer.ids);
    const versionOf =
      active.branchOf && !active.turns.some((turn) => turn.versionOf === active.branchOf)
        ? active.branchOf
        : undefined;
    const finish = (answer: Answer) =>
      update({
        turns: [...active.turns, { id, question, scope, answer, versionOf }],
        draft: { question: '', scope: [] },
      });
    if (
      !device ||
      found.kind === 'review' ||
      (!found.ids.length && (scope.length || /\b(source|finding)\s*#?\d+/i.test(question)))
    ) {
      finish(found);
      return;
    }
    // The tab retains the unsent draft until the model finishes or the user stops it.
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort('timeout'), 45000);
    // availability() has no AbortSignal. Release the controls even if the browser never settles.
    function settle(answer: Answer) {
      window.clearTimeout(timeout);
      controller.signal.removeEventListener('abort', interrupted);
      if (request.current !== controller) return;
      request.current = null;
      setRunning(null);
      finish(answer);
    }
    function interrupted() {
      settle({ kind: controller.signal.reason === 'stop' ? 'stopped' : 'error', ids: [] });
    }
    controller.signal.addEventListener('abort', interrupted, { once: true });
    const context = found.ids.length ? selectedSources(sources, found.ids) : sources;
    const ids = context.map((s) => s.id);
    const progress = (text: string) => {
      if (request.current === controller)
        setRunning({ id, question, scope, answer: { kind: 'device', ids, text } });
    };
    progress('');
    try {
      const prior = scope.length
        ? []
        : active.turns
            .slice(-2)
            .filter((turn) => turn.answer.ids.some((source) => ids.includes(source)))
            .map((turn) => turn.question.slice(0, 800));
      const text = await draftAnswer(question, context, controller.signal, progress, prior);
      settle({ kind: 'device', ids, text });
    } catch {
      interrupted();
    }
  }

  return {
    transcript,
    setup,
    sources,
    threads,
    active,
    available,
    useDevice,
    setUseDevice,
    ready,
    storageWarning,
    start,
    switchTo,
    remove,
    update,
    running,
    send,
    stop: () => request.current?.abort('stop'),
  };
}
