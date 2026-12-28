import { describe, expect, it } from 'vitest';
import { DEFAULT_CASE_ID } from '#/features/console/data/case-id';
import { getOverview } from '#/features/console/data/getters';
import { caseSources, searchCase } from './case-search';

const sources = caseSources(DEFAULT_CASE_ID);

describe('case assistant scope and provenance', () => {
  it('never includes other cases, sealed items or inaccessible record contents', () => {
    expect(caseSources('unknown')).toEqual([]);
    expect(JSON.stringify(sources)).not.toMatch(/Dell latitude|NR-2291|E-88417/i);
    expect(searchCase(sources, 'NR-2291', []).ids).toEqual([]);
    expect(new Set(sources.map((source) => source.id)).size).toBe(sources.length);
  });

  it('finds the invoice discrepancy and links to the real case record', () => {
    const result = searchCase(sources, 'Why was invoice 8812 flagged?', []);
    expect(result.ids).toContain('finding-2');
    expect(result.ids).toContain('de-1183');
    expect(sources.find((source) => source.id === 'finding-2')).toMatchObject({
      text: expect.stringContaining('11 days'),
      area: 'Overview',
    });
    expect(searchCase(sources, 'EV-0091', []).ids).toContain('ev-0091');
    expect(searchCase(sources, 'Who is Curtis Vance?', []).ids[0]).toBe('person-vance');
  });

  it('keeps explicit context strict and does not broaden stale selections', () => {
    expect(searchCase(sources, 'Summarize this', ['ev-0091']).ids).toEqual(['ev-0091']);
    expect(searchCase(sources, 'What about the invoice?', ['missing']).ids).toEqual([]);
    expect(searchCase(sources, 'What about Dunn?', ['ev-0091', 'ev-0091']).ids).toEqual([
      'ev-0091',
    ]);
    expect(searchCase(sources, 'Tell me more about that', [], ['finding-2']).ids).toEqual([
      'finding-2',
    ]);
    expect(searchCase(sources, 'unknown zebra unicorn', [], ['finding-2']).ids).toEqual([]);
    expect(searchCase(sources, 'Explain zebra', [], ['finding-2']).ids).toEqual([]);
  });

  it('keeps case commands chronological and human decisions read-only', () => {
    expect(searchCase(sources, '/timeline', []).ids).toEqual([
      'tl-tip',
      'tl-opened',
      'tl-warrant',
      'tl-assistant',
    ]);
    expect(searchCase(sources, 'Give me a case summary', []).ids).toContain('finding-1');
    expect(searchCase(sources, 'What gaps remain?', []).ids).toContain('finding-3');
    expect(searchCase(sources, 'Approve the warrant', ['ev-0091']).kind).toBe('review');
    expect(searchCase(sources, 'Who should we charge?', []).kind).toBe('review');
    expect(searchCase(sources, 'When was the warrant executed?', []).ids[0]).toBe('tl-warrant');
    expect(searchCase(sources, 'What is the issue with invoice 8812?', []).ids).toContain(
      'finding-2',
    );
    expect(searchCase(sources, 'Issue a warrant', []).kind).toBe('review');
    const requests = getOverview(DEFAULT_CASE_ID)?.assistant.humanOnly ?? [];
    expect(requests).not.toHaveLength(0);
    for (const { label } of requests) {
      expect(searchCase(sources, label, []).kind).toBe('review');
    }
  });

  it('narrows related records and resolves numbered follow-ups against the previous reply', () => {
    const previous = searchCase(sources, 'Explain invoice 8812', []).ids;
    expect(searchCase(sources, 'Show source 2', [], previous).ids).toEqual(previous.slice(1, 2));
    expect(searchCase(sources, 'Who owns that lead?', [], previous).ids).toEqual([
      'lead-invoice-sequence',
    ]);
    expect(searchCase(sources, 'Show lead for invoice 8812', []).ids).toEqual([
      'lead-invoice-sequence',
    ]);
    expect(searchCase(sources, 'Show source 30', [], previous).ids).toEqual([]);
    expect(searchCase(sources, 'What does finding 3 say?', []).ids).toEqual(['finding-3']);
    expect(searchCase(sources, 'What is in the evidence log?', []).ids).toContain('ev-0091');
    expect(searchCase(sources, 'Show the people in this case', []).ids).toHaveLength(4);
  });
});
