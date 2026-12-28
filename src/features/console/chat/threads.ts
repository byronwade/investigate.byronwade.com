import { z } from 'zod';
import type { CaseSource } from './case-search';
import { questionLimit } from './chat-intent';

export const answerLimit = 8000;
const question = z.string().max(questionLimit);
const ids = z.array(z.string());
const threadSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().optional(),
  branchOf: z.string().optional(),
  title: z.string().max(100).optional(),
  draft: z.object({ question, scope: ids }),
  turns: z.array(
    z.object({
      id: z.string().min(1),
      versionOf: z.string().optional(),
      question: question.min(1),
      scope: ids,
      answer: z.object({
        kind: z.enum(['records', 'review', 'empty', 'device', 'stopped', 'error']),
        ids,
        text: z.string().max(answerLimit).optional(),
      }),
    }),
  ),
});
export type Thread = z.infer<typeof threadSchema>;
export type Draft = Thread['draft'];
export type Turn = Thread['turns'][number];
export type Answer = Turn['answer'];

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
    const result = threadSchema.safeParse(entry);
    if (!result.success) continue;
    const thread = result.data;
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
