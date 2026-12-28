import { describe, expect, it } from 'vitest';
import {
  active,
  all,
  canonicalJson,
  catalog,
  editionsOf,
  lookup,
  parseCatalog,
  proposals,
  studies,
} from '#/lib/shared/research/catalog';

describe('research catalog', () => {
  it('loads the initial proposed baseline cleanly', () => {
    expect(catalog.schema).toBe(1);
    expect(catalog.editions).toHaveLength(1);
    expect(all).toHaveLength(1);
    expect(proposals).toHaveLength(1);
    expect(studies).toHaveLength(0);
    expect(active).toHaveLength(0);
    expect(lookup('INV-RES-0001')?.report.status).toBe('proposed');
    expect(lookup('INV-RES-0001', '1')?.version).toBe(1);
    expect(lookup('INV-RES-0001', '99')).toBeUndefined();
    expect(editionsOf('INV-RES-0001')).toHaveLength(1);
    expect(editionsOf('INV-RES-9999')).toHaveLength(0);
  });

  it('produces recursively sorted canonical JSON', () => {
    const out = canonicalJson({ z: 1, a: { d: 2, b: [3, { y: 4, x: 5 }] } });
    expect(out).toBe('{"a":{"b":[3,{"x":5,"y":4}],"d":2},"z":1}');
  });

  it('rejects duplicate versions, mismatched rounds, and invalid withdrawals', () => {
    const base = {
      version: 1,
      issued: '2026-12-27T00:00:00Z',
      notice: 'initial' as const,
      sha256: 'a'.repeat(64),
      report: { id: 'INV-RES-0002', status: 'proposed' as const, question: 'Question?' },
    };

    expect(() =>
      parseCatalog({
        schema: 1,
        revision: 'b'.repeat(64),
        editions: [base, { ...base, version: 1 }],
      }),
    ).toThrow(/Invalid public research edition/);

    expect(() =>
      parseCatalog({
        schema: 1,
        revision: 'b'.repeat(64),
        editions: [
          {
            ...base,
            report: {
              id: 'INV-RES-0002',
              status: 'active',
              condition: 'custody',
              round: 'INV-RES-0003-R01',
              question: 'Question?',
              hypothesis: 'H1',
              milestones: [],
            },
          },
        ],
      }),
    ).toThrow(/Invalid public research edition/);

    expect(() =>
      parseCatalog({
        schema: 1,
        revision: 'b'.repeat(64),
        editions: [
          {
            ...base,
            notice: 'withdrawal',
            report: { id: 'INV-RES-0002', status: 'withdrawn' },
          },
        ],
      }),
    ).toThrow(/Invalid public research edition/);

    expect(() =>
      parseCatalog({
        schema: 1,
        revision: 'b'.repeat(64),
        editions: [
          base,
          {
            ...base,
            version: 2,
            notice: 'withdrawal',
            removed: [{ version: 1, issued: '2026-12-27T00:00:00Z', sha256: 'a'.repeat(64) }],
            report: { id: 'INV-RES-0002', status: 'withdrawn' },
          },
        ],
      }),
    ).toThrow(/Invalid public research edition/);
  });

  it('accepts a standalone withdrawn tombstone with removed citations', () => {
    const parsed = parseCatalog({
      schema: 1,
      revision: 'c'.repeat(64),
      editions: [
        {
          version: 2,
          issued: '2026-12-27T00:00:00Z',
          notice: 'withdrawal',
          sha256: 'a'.repeat(64),
          removed: [{ version: 1, issued: '2026-12-26T00:00:00Z', sha256: 'd'.repeat(64) }],
          report: { id: 'INV-RES-0002', status: 'withdrawn' },
        },
      ],
    });
    expect(parsed.editions[0]?.report.status).toBe('withdrawn');
  });
});
