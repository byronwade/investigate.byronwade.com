import { describe, expect, it } from 'vitest';
import { caseSources } from './case-search';
import { addThread, emptyThread, readThreads, threadTitle, versionsFor } from './threads';

const sources = caseSources('northridge');
const first = emptyThread('a');
const thread = {
  ...first,
  draft: { question: 'Still writing', scope: ['ev-0091'] },
  turns: [
    {
      id: 'invoice',
      question: 'Check invoice 8812',
      scope: [],
      answer: { kind: 'records' as const, ids: ['finding-2'] },
    },
    {
      id: 'dunn',
      question: 'What about Dunn?',
      scope: ['ev-0091'],
      answer: { kind: 'records' as const, ids: ['ev-0091'] },
    },
  ],
};

describe('thread retention', () => {
  it('forks an edit before the selected turn without overwriting later turns or unsent text', () => {
    const threads = addThread([thread], 'b', 1);
    expect(threads[0]?.turns).toEqual(thread.turns.slice(0, 1));
    expect(threads[0]?.draft).toEqual({ question: 'What about Dunn?', scope: ['ev-0091'] });
    expect(threads[0]?.parentId).toBe('a');
    expect(threads[1]).toEqual(thread);
    expect(threadTitle(threads[0] ?? first)).toContain('Dunn');
    const branch = threads[0];
    if (!branch) throw new Error('Missing branch');
    expect(threadTitle({ ...branch, draft: { question: 'What about Vance?', scope: [] } })).toBe(
      'Branch · What about Vance?',
    );
    expect(addThread([{ ...first, title: 'Save for later' }], 'next')).toHaveLength(2);
    expect(addThread([thread], 'new')[0]).toEqual(emptyThread('new'));
  });

  it('restores only valid case-bound history and rejects a damaged or stale record', () => {
    const data = JSON.stringify([thread]);
    expect(readThreads(data, sources)).toEqual({ threads: [thread], skipped: false });
    expect(readThreads(data, [])).toBeNull();
    expect(readThreads('broken', sources)).toBeNull();
    expect(readThreads('[{}]', sources)).toBeNull();
    expect(readThreads(JSON.stringify([thread, thread]), sources)).toBeNull();
  });

  it('isolates invalid, ambiguous and out-of-scope entries from the other saved threads', () => {
    const duplicate = emptyThread('duplicate');
    const stale = { ...emptyThread('other'), draft: { question: 'Check', scope: ['missing'] } };
    const raw = JSON.stringify([duplicate, stale, thread, {}, duplicate, emptyThread('tail')]);
    expect(readThreads(raw, sources)).toEqual({
      threads: [thread, emptyThread('tail')],
      skipped: true,
    });
  });

  it('links saved revisions in a stable order and ignores shared history and unsent edits', () => {
    const original = thread.turns[1];
    if (!original) throw new Error('Missing original');
    const [branch] = addThread([thread], 'branch', 1);
    if (!branch) throw new Error('Missing branch');
    expect(versionsFor([branch, thread], original, 1)).toBeUndefined();
    const revised = {
      ...original,
      id: 'turn-b',
      versionOf: original.id,
      question: 'What about Vance?',
    };
    const next = { ...branch, turns: [...branch.turns, revised] };
    const third = { ...next, id: 'other', turns: [...branch.turns, { ...revised, id: 'turn-c' }] };
    expect(versionsFor([third, thread, next], revised, 1)).toEqual({
      previous: 'a',
      next: 'other',
      label: '2 / 3',
    });
    expect(versionsFor([thread, third, next], revised, 1)).toEqual({
      previous: 'a',
      next: 'other',
      label: '2 / 3',
    });
    expect(versionsFor([next, third], revised, 1)?.label).toBe('1 / 2');
    const shared = thread.turns[0];
    if (!shared) throw new Error('Missing first exchange');
    expect(versionsFor([thread, third, next], shared, 0)).toBeUndefined();
    expect(addThread([next], 'again', 1)[0]?.branchOf).toBe(original.id);
  });
});
