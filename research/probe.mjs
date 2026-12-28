#!/usr/bin/env node
// Deterministic offline integrity-verification probe for Investigate research.
// Uses Node.js built-ins only. Reads at most 2 MiB + 1 overflow sentinel byte.
import { createHash } from 'node:crypto';
import { readSync } from 'node:fs';

const MAX_BYTES = 2_097_152;
const MIN_LINKS = 4;
const MAX_LINKS = 32;
const CUT_MOD = 12;
const VALID_KINDS = new Set(['custody', 'timeline', 'cross-ref']);

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

function readBoundedStdin() {
  const chunks = [];
  let total = 0;
  const scratch = Buffer.alloc(65_536);
  for (;;) {
    let bytesRead = 0;
    try {
      bytesRead = readSync(0, scratch, 0, scratch.length, null);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'EAGAIN') {
        continue;
      }
      if (error && typeof error === 'object' && 'code' in error && error.code === 'EOF') {
        break;
      }
      throw error;
    }
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > MAX_BYTES) {
      fail('input exceeds 2097152 byte limit');
    }
    chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
  }
  return Buffer.concat(chunks, total);
}

function canonicalRecord(record) {
  return JSON.stringify([record.id, record.seq, record.kind, record.payload, record.ref]);
}

function validateRecord(record) {
  if (
    !record ||
    typeof record !== 'object' ||
    Array.isArray(record) ||
    typeof record.id !== 'string' ||
    record.id.length === 0 ||
    record.id.length > 64 ||
    !Number.isInteger(record.seq) ||
    record.seq < 0 ||
    !VALID_KINDS.has(record.kind) ||
    typeof record.payload !== 'string' ||
    !/^[a-f0-9]{16}$/.test(record.payload) ||
    typeof record.ref !== 'string' ||
    record.ref.length === 0 ||
    record.ref.length > 64
  ) {
    fail('invalid record schema');
  }
}

function isCut(recordDigest, length) {
  if (length < MIN_LINKS) return false;
  if (length >= MAX_LINKS) return true;
  return recordDigest[0] % CUT_MOD === 0;
}

function directTrace(records) {
  if (records.length === 0) return [];
  const digests = records.map((record) =>
    createHash('sha256').update(canonicalRecord(record), 'utf8').digest(),
  );
  const segments = [];
  let start = 0;
  for (let i = 0; i < records.length; i += 1) {
    const length = i - start + 1;
    const digest = digests[i];
    if (digest && (isCut(digest, length) || i === records.length - 1)) {
      const hash = createHash('sha256');
      for (let j = start; j <= i; j += 1) {
        hash.update(`${canonicalRecord(records[j])}\n`, 'utf8');
      }
      segments.push([start, length, hash.digest('hex')]);
      start = i + 1;
    }
  }
  return segments;
}

function incrementalTrace(records) {
  if (records.length === 0) return [];
  const segments = [];
  let start = 0;
  let length = 0;
  let hasher = createHash('sha256');
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    const encoded = canonicalRecord(record);
    const marker = createHash('sha256').update(encoded, 'utf8').digest();
    hasher.update(`${encoded}\n`, 'utf8');
    length += 1;
    if (isCut(marker, length) || i === records.length - 1) {
      segments.push([start, length, hasher.digest('hex')]);
      start = i + 1;
      length = 0;
      hasher = createHash('sha256');
    }
  }
  return segments;
}

function main() {
  const raw = readBoundedStdin();
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    fail('invalid JSON input');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    !Number.isInteger(parsed.segment_links) ||
    parsed.segment_links !== 16 ||
    !Array.isArray(parsed.records)
  ) {
    fail('invalid payload envelope');
  }
  for (const record of parsed.records) {
    validateRecord(record);
  }
  const result = {
    direct: directTrace(parsed.records),
    incremental: incrementalTrace(parsed.records),
  };
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main();
