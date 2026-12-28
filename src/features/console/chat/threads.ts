import type { CaseSource } from './case-search';
import { questionLimit } from './chat-intent';

export const answerLimit = 8000;

export type AnswerKind = 'records' | 'review' | 'empty' | 'device' | 'stopped' | 'error';

export type Answer = {
  kind: AnswerKind;
  ids: string[];
  text?: string | undefined;
};

export type Turn = {
  id: string;
  versionOf?: string | undefined;
  question: string;
  scope: string[];
  answer: Answer;
};

export type Draft = {
  question: string;
  scope: string[];
};

export type Thread = {
  id: string;
  parentId?: string | undefined;
  branchOf?: string | undefined;
  title?: string | undefined;
  draft: Draft;
  turns: Turn[];
};

const ANSWER_KINDS = new Set<string>(['records', 'review', 'empty', 'device', 'stopped', 'error']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isAnswerKind(value: unknown): value is AnswerKind {
  return typeof value === 'string' && ANSWER_KINDS.has(value);
}

function parseTurn(value: unknown): Turn | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || value.id.length < 1) return null;
  if (value.versionOf !== undefined && typeof value.versionOf !== 'string') return null;
  if (
    typeof value.question !== 'string' ||
    value.question.length < 1 ||
    value.question.length > questionLimit
  ) {
    return null;
  }
  if (!isStringArray(value.scope)) return null;
  if (!isRecord(value.answer)) return null;
  if (!isAnswerKind(value.answer.kind)) return null;
  if (!isStringArray(value.answer.ids)) return null;
  if (
    value.answer.text !== undefined &&
    (typeof value.answer.text !== 'string' || value.answer.text.length > answerLimit)
  ) {
    return null;
  }
  const answer: Answer = { kind: value.answer.kind, ids: [...value.answer.ids] };
  if (typeof value.answer.text === 'string') answer.text = value.answer.text;
  const turn: Turn = { id: value.id, question: value.question, scope: [...value.scope], answer };
  if (typeof value.versionOf === 'string') turn.versionOf = value.versionOf;
  return turn;
}

function parseThread(value: unknown): Thread | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || value.id.length < 1) return null;
  if (value.parentId !== undefined && typeof value.parentId !== 'string') return null;
  if (value.branchOf !== undefined && typeof value.branchOf !== 'string') return null;
  if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > 100)) {
    return null;
  }
  if (!isRecord(value.draft)) return null;
  if (typeof value.draft.question !== 'string' || value.draft.question.length > questionLimit) {
    return null;
  }
  if (!isStringArray(value.draft.scope)) return null;
  if (!Array.isArray(value.turns)) return null;
  const turns: Turn[] = [];
  for (const rawTurn of value.turns) {
    const turn = parseTurn(rawTurn);
    if (!turn) return null;
    turns.push(turn);
  }
  const thread: Thread = {
    id: value.id,
    draft: { question: value.draft.question, scope: [...value.draft.scope] },
    turns,
  };
  if (typeof value.parentId === 'string') thread.parentId = value.parentId;
  if (typeof value.branchOf === 'string') thread.branchOf = value.branchOf;
  if (typeof value.title === 'string') thread.title = value.title;
  return thread;
}

export function emptyThread(id: string): Thread {
  return { id, turns: [], draft: { question: '', scope: [] } };
}

export function threadTitle(thread: Thread): string {
  if (thread.title) return thread.title;
  const draft = thread.draft.question.trim();
  if (thread.branchOf) {
    const edited = thread.turns.find((turn) => turn.versionOf === thread.branchOf);
    return `Branch · ${edited?.question || draft || 'New question'}`;
  }
  return thread.turns[0]?.question || draft || 'New thread';
}

export function addThread(threads: Thread[], id: string, editIndex?: number): Thread[] {
  const next = emptyThread(id);
  const active = threads[0];
  if (editIndex !== undefined && active) {
    const turn = active.turns[editIndex];
    if (turn) {
      next.turns = active.turns.slice(0, editIndex);
      next.draft = { question: turn.question, scope: turn.scope };
      next.parentId = active.id;
      next.branchOf = turn.versionOf ?? turn.id;
    }
  }
  return [
    next,
    ...threads.filter((t) => t.title || t.turns.length || t.draft.question || t.draft.scope.length),
  ];
}

/** A copied prefix can occur in several threads. Count each saved question only once. */
export function versionsFor(threads: Thread[], turn: Turn, index: number) {
  if (threads.length < 2) return;
  const group = turn.versionOf ?? turn.id;
  const choices = new Map<string, string>();
  for (const thread of threads) {
    const other = thread.turns[index];
    if (!other || (other.versionOf ?? other.id) !== group) continue;
    if (!choices.has(other.id) || thread.branchOf === other.versionOf) {
      choices.set(other.id, thread.id);
    }
  }
  if (choices.size < 2) return;
  const ids = [...choices.keys()].sort((a, b) =>
    a === group ? -1 : b === group ? 1 : a.localeCompare(b),
  );
  const at = ids.indexOf(turn.id);
  return {
    previous: choices.get(ids[at - 1] ?? ''),
    next: choices.get(ids[at + 1] ?? ''),
    label: `${at + 1} / ${ids.length}`,
  };
}

/** Discard a stale conversation as a unit. Later turns can refer back to removed records. */
export function readThreads(raw: string, sources: CaseSource[]) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(value)) return null;
  const entries: unknown[] = value;
  const candidates = new Map<string, Thread | null>();
  const valid = new Set(sources.map((s) => s.id));
  const known = (id: string) => valid.has(id);
  for (const entry of entries) {
    const thread = parseThread(entry);
    if (!thread) continue;
    const safe =
      !candidates.has(thread.id) &&
      thread.draft.scope.every(known) &&
      new Set(thread.turns.map((turn) => turn.id)).size === thread.turns.length &&
      thread.turns.every((turn) => turn.scope.every(known) && turn.answer.ids.every(known));
    candidates.set(thread.id, safe ? thread : null);
  }
  const threads = [...candidates.values()].filter((thread) => thread !== null);
  return threads.length ? { threads, skipped: threads.length !== entries.length } : null;
}
