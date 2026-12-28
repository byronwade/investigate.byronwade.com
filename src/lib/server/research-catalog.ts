// Server-only wrapper enforcing SHA-256 verification of the generated public catalog.
import { createHash } from 'node:crypto';
import {
  type Catalog,
  canonicalJson,
  catalog,
  type Edition,
  lookup,
} from '#/lib/shared/research/catalog';

function checksum(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function verifyCatalogIntegrity(target: Catalog): void {
  if (checksum(target.editions) !== target.revision) {
    throw new Error('Public research catalog checksum mismatch');
  }
  for (const entry of target.editions) {
    if (checksum(entry.report) !== entry.sha256) {
      throw new Error('Invalid public research edition checksum');
    }
  }
}

verifyCatalogIntegrity(catalog);

export { canonicalJson, catalog, type Edition, lookup };
