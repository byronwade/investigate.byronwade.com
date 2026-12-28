import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  catalog,
  lookup,
  verifyCatalogIntegrity,
} from '#/lib/server/research-catalog';

describe('server research catalog verification', () => {
  it('verifies the checked-in catalog and exposes lookup', () => {
    expect(() => verifyCatalogIntegrity(catalog)).not.toThrow();
    expect(lookup('INV-RES-0001')?.version).toBe(1);
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
  });

  it('throws on tampered catalog revision or edition digest', () => {
    expect(() => verifyCatalogIntegrity({ ...catalog, revision: '0'.repeat(64) })).toThrow(
      /checksum mismatch/,
    );
    const first = catalog.editions[0];
    if (!first) throw new Error('missing baseline edition');
    expect(() =>
      verifyCatalogIntegrity({
        ...catalog,
        editions: [{ ...first, sha256: '0'.repeat(64) }],
      }),
    ).toThrow(/checksum/);
  });
});
