// Offline, independent audit of Investigate research fixtures, probe, index, and saved evidence.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const readText = (relPath) => readFileSync(new URL(relPath, import.meta.url), 'utf8');
const sha = (data) => createHash('sha256').update(data).digest('hex');

const protocol = JSON.parse(readText('protocol.json'));
const golden = JSON.parse(readText('fixtures/golden.json'));
const fixture = JSON.parse(readText('fixtures/control-case.json'));
const probePath = fileURLToPath(new URL('probe.mjs', import.meta.url));
const kinds = ['custody', 'timeline', 'cross-ref'];

assert.deepEqual(protocol.conditions, kinds);
assert.deepEqual(protocol.seeds, [0x12345678, 1, 2, 3, 4, 5, 6, 7]);
assert.equal(protocol.segment_links, 16);
assert.ok(Array.isArray(golden) && golden.length > 0);
assert.ok(Array.isArray(fixture) && fixture.length > 0);

function nextByte(state) {
  const next = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return [next, next >>> 24];
}

function generateRecords(seed) {
  let state = seed >>> 0;
  const records = [];
  for (let i = 0; i < protocol.record_count; i += 1) {
    let kindByte;
    [state, kindByte] = nextByte(state);
    const buf = Buffer.alloc(8);
    for (let j = 0; j < 8; j += 1) {
      let byte;
      [state, byte] = nextByte(state);
      buf[j] = byte;
    }
    let refByte;
    [state, refByte] = nextByte(state);
    records.push({
      id: `rec-${String(i).padStart(4, '0')}`,
      seq: i,
      kind: kinds[kindByte % 3],
      payload: buf.toString('hex'),
      ref: `ref-${String(refByte % 16).padStart(2, '0')}`,
    });
  }
  return records;
}

function canonicalRecord(record) {
  return JSON.stringify([record.id, record.seq, record.kind, record.payload, record.ref]);
}

function runProbe(records) {
  const input = JSON.stringify({ segment_links: protocol.segment_links, records });
  const stdout = execFileSync(process.execPath, [probePath], {
    input,
    encoding: 'utf8',
    timeout: protocol.timeout_seconds * 1000,
  });
  return JSON.parse(stdout);
}

function splitSegments(records, traces) {
  assert.deepEqual(traces.direct, traces.incremental);
  let cursor = 0;
  const parts = [];
  for (const [offset, count, digest] of traces.direct) {
    assert.equal(offset, cursor);
    assert.ok(Number.isSafeInteger(count) && count > 0 && count <= 32);
    assert.ok(count >= 4 || offset + count === records.length);
    assert.match(digest, /^[a-f0-9]{64}$/);
    const slice = records.slice(offset, offset + count);
    const joined = slice.map((r) => `${canonicalRecord(r)}\n`).join('');
    assert.equal(sha(joined), digest);
    cursor += count;
    parts.push(JSON.stringify(slice.map(canonicalRecord)));
  }
  assert.equal(cursor, records.length);
  return parts;
}

function reused(before, after) {
  const known = new Set(before);
  let total = 0;
  for (const part of after) {
    if (known.has(part)) {
      total += JSON.parse(part).length;
    }
  }
  return total;
}

function flatBlocks(records) {
  const out = [];
  for (let i = 0; i < records.length; i += protocol.segment_links) {
    out.push(JSON.stringify(records.slice(i, i + protocol.segment_links).map(canonicalRecord)));
  }
  return out;
}

function compareRatio(record, numerator, denominator) {
  assert.match(record, /^-?\d+(\/[1-9]\d*)?$/);
  const [a, b = '1'] = record.split('/');
  assert.equal(BigInt(a) * BigInt(denominator), BigInt(b) * BigInt(numerator));
}

function verifyIndex() {
  const raw = readText('index.jsonl').trim();
  assert.ok(raw.length > 0, 'index.jsonl must not be empty');
  const lines = raw.split(/\r?\n/);
  const seen = new Set();
  for (const line of lines) {
    const entry = JSON.parse(line);
    assert.equal(typeof entry.id, 'string');
    assert.ok(!seen.has(entry.id), `duplicate index id: ${entry.id}`);
    assert.ok(Array.isArray(entry.parents));
    for (const parent of entry.parents) {
      assert.ok(seen.has(parent), `missing or out-of-order parent ${parent} for ${entry.id}`);
    }
    assert.ok(Array.isArray(entry.investigations));
    assert.ok(Array.isArray(entry.artifacts));
    seen.add(entry.id);
  }
  return lines.length;
}

function verifyGoldenAndFixture() {
  const seed0 = generateRecords(protocol.seeds[0]);
  const trace0 = runProbe(seed0);
  assert.deepEqual(trace0.direct, golden, 'golden vector mismatch');
  splitSegments(seed0, trace0);

  const traceFixture = runProbe(fixture);
  splitSegments(fixture, traceFixture);
}

function canonicalSort(value) {
  if (Array.isArray(value)) return value.map(canonicalSort);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalSort(value[key]);
    }
    return sorted;
  }
  return value;
}

function verifySavedEvidence() {
  const evidenceDir = new URL('evidence/', import.meta.url);
  if (!existsSync(evidenceDir)) return 0;
  const files = readdirSync(evidenceDir).filter((name) => name.endsWith('.json'));
  let checked = 0;
  for (const name of files) {
    const envelope = JSON.parse(readText(`evidence/${name}`));
    if (!envelope.manifest || !envelope.sha256) continue;
    const canonical = JSON.stringify(canonicalSort(envelope.manifest));
    assert.equal(sha(canonical), envelope.sha256, `manifest checksum mismatch: ${name}`);
    const condition = envelope.manifest.plan.condition;
    assert.ok(kinds.includes(condition));
    assert.deepEqual(envelope.manifest.plan.protocol, protocol);
    assert.equal(envelope.manifest.checkpoints.length, 11);

    const diffs = [];
    for (let i = 0; i < 9; i += 1) {
      const point = envelope.manifest.checkpoints[i + 1];
      const base = i === 8 ? fixture : generateRecords(protocol.seeds[i]);
      const inserted = {
        id: 'rec-edit',
        seq: 0,
        kind: condition,
        payload: 'ffffffffffffffff',
        ref: 'ref-edit',
      };
      const pos =
        condition === 'custody' ? 0 : condition === 'cross-ref' ? base.length : base.length >>> 1;
      const edited = [...base.slice(0, pos), inserted, ...base.slice(pos)];
      const oldParts = splitSegments(base, point.raw.original);
      const newParts = splitSegments(edited, point.raw.edited);
      const structured = reused(oldParts, newParts);
      const flat = reused(flatBlocks(base), flatBlocks(edited));
      assert.equal(point.metrics.structured_links, structured);
      assert.equal(point.metrics.flat_links, flat);
      assert.equal(point.metrics.total_links, edited.length);
      compareRatio(point.metrics.delta, structured - flat, edited.length);
      diffs.push(BigInt(structured - flat));
    }

    const finding = envelope.manifest.checkpoints.at(-1).finding;
    const fixtureDiff = diffs.pop();
    compareRatio(finding.fixture_delta, fixtureDiff, BigInt(fixture.length + 1));
    const total = diffs.reduce((acc, v) => acc + v, 0n);
    const den = BigInt(protocol.record_count + 1);
    compareRatio(finding.mean_delta, total, 8n * den);
    const reduced = diffs.map((d) => total - d);
    const minR = reduced.reduce((a, b) => (a < b ? a : b));
    const maxR = reduced.reduce((a, b) => (a > b ? a : b));
    compareRatio(finding.leave_one_out_range[0], minR, 7n * den);
    compareRatio(finding.leave_one_out_range[1], maxR, 7n * den);
    const verdict = reduced.every((x) => x > 0n)
      ? 'accepted'
      : reduced.every((x) => x <= 0n)
        ? 'rejected'
        : 'inconclusive';
    assert.equal(finding.verdict, verdict);
    checked += 1;
  }
  return checked;
}

const indexCount = verifyIndex();
verifyGoldenAndFixture();
const evidenceCount = verifySavedEvidence();
console.info(
  `Verified research/index.jsonl (${indexCount} records), golden vector, fixture trace, and ${evidenceCount} saved manifest(s).`,
);
