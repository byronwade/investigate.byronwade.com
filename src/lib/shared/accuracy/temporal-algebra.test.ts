import { describe, expect, it } from 'vitest';
import {
  allenRelation,
  calibrateTimestamp,
  evaluateAchMatrix,
  evaluateIntervalAlibi,
  evaluateNaivePointAlibi,
} from './temporal-algebra.ts';

describe('temporal-algebra', () => {
  it('calibrates offset, uncertainty, drift, precision, and DST/timezone padding', () => {
    const baseModel = {
      sourceClockId: 'dvr-cam-03',
      offsetMs: 60_000,
      uncertaintyMs: 10_000,
      driftPpm: 50,
      elapsedFromAnchorMs: 10_000_000,
    };
    const explicit = calibrateTimestamp({
      rawTimestampStr: '2026-01-09T18:41:00Z',
      nominalEpochMs: 1_000_000,
      precisionWindowMs: 2_000,
      tzCertainty: 'explicit_utc',
      skewModel: baseModel,
    });
    expect(explicit.totalUncertaintyMs).toBe(11_500);
    expect(explicit.minMs).toBe(940_000 - 11_500);
    expect(explicit.maxMs).toBe(940_000 + 11_500);

    const dst = calibrateTimestamp({
      rawTimestampStr: '2026-11-01 01:30',
      nominalEpochMs: 1_000_000,
      precisionWindowMs: 0,
      tzCertainty: 'local_ambiguous_dst',
      skewModel: { ...baseModel, offsetMs: 0, uncertaintyMs: 0, driftPpm: 0 },
    });
    expect(dst.totalUncertaintyMs).toBe(3_600_000);

    const unknownTz = calibrateTimestamp({
      rawTimestampStr: '2026-01-09 18:40',
      nominalEpochMs: 1_000_000,
      precisionWindowMs: 0,
      tzCertainty: 'unknown_tz',
      skewModel: { ...baseModel, offsetMs: 0, uncertaintyMs: 0, driftPpm: 0 },
    });
    expect(unknownTz.totalUncertaintyMs).toBe(12 * 3_600_000);
  });

  it('classifies all key Allen interval relations accurately', () => {
    const iv = (minMs: number, maxMs: number) => ({
      rawTimestampStr: '',
      sourceClockId: 'c',
      minMs,
      maxMs,
      totalUncertaintyMs: 0,
    });
    expect(allenRelation(iv(1, 2), iv(3, 4))).toBe('before');
    expect(allenRelation(iv(1, 3), iv(3, 5))).toBe('meets');
    expect(allenRelation(iv(1, 4), iv(3, 5))).toBe('overlaps');
    expect(allenRelation(iv(1, 5), iv(3, 5))).toBe('finished_by');
    expect(allenRelation(iv(1, 6), iv(3, 5))).toBe('contains');
    expect(allenRelation(iv(3, 4), iv(3, 5))).toBe('starts');
    expect(allenRelation(iv(3, 5), iv(3, 5))).toBe('equals');
    expect(allenRelation(iv(3, 6), iv(3, 5))).toBe('started_by');
    expect(allenRelation(iv(4, 5), iv(3, 6))).toBe('during');
    expect(allenRelation(iv(4, 6), iv(3, 6))).toBe('finishes');
    expect(allenRelation(iv(4, 7), iv(3, 6))).toBe('overlapped_by');
    expect(allenRelation(iv(6, 8), iv(3, 6))).toBe('met_by');
    expect(allenRelation(iv(7, 8), iv(3, 6))).toBe('after');
    expect(allenRelation(iv(1, 1), iv(1, 1))).toBe('equals');
  });

  it('eliminates false-alibi contradictions under skewed clocks while keeping provable ones', () => {
    const skewedA = calibrateTimestamp({
      rawTimestampStr: '18:40',
      nominalEpochMs: 100_000,
      precisionWindowMs: 0,
      tzCertainty: 'explicit_utc',
      skewModel: {
        sourceClockId: 'badge',
        offsetMs: 0,
        uncertaintyMs: 5_000,
        driftPpm: 0,
        elapsedFromAnchorMs: 0,
      },
    });
    const skewedB = calibrateTimestamp({
      rawTimestampStr: '18:42',
      nominalEpochMs: 220_000,
      precisionWindowMs: 0,
      tzCertainty: 'explicit_utc',
      skewModel: {
        sourceClockId: 'dvr',
        offsetMs: 300_000,
        uncertaintyMs: 10_000,
        driftPpm: 0,
        elapsedFromAnchorMs: 0,
      },
    });

    // Raw points look 120s apart (< 180s travel), so naive point alibi falsely triggers
    expect(evaluateNaivePointAlibi(100_000, 220_000, 180_000)).toBe('contradiction');
    // Once DVR offset (+300s -> center -80s ±10s) is modeled, separation spans [165s, 195s]
    // straddling 180s travel time — genuinely ambiguous rather than a false contradiction
    const result = evaluateIntervalAlibi(skewedA, skewedB, 180_000);
    expect(result.status).toBe('ambiguous_verify_clock');

    // Tightly synchronized impossible overlap still flags contradiction
    const tightA = calibrateTimestamp({
      rawTimestampStr: '18:40:00Z',
      nominalEpochMs: 100_000,
      precisionWindowMs: 1_000,
      tzCertainty: 'explicit_utc',
      skewModel: {
        sourceClockId: 'ntp-1',
        offsetMs: 0,
        uncertaintyMs: 1_000,
        driftPpm: 0,
        elapsedFromAnchorMs: 0,
      },
    });
    const tightB = calibrateTimestamp({
      rawTimestampStr: '18:40:20Z',
      nominalEpochMs: 120_000,
      precisionWindowMs: 1_000,
      tzCertainty: 'explicit_utc',
      skewModel: {
        sourceClockId: 'ntp-2',
        offsetMs: 0,
        uncertaintyMs: 1_000,
        driftPpm: 0,
        elapsedFromAnchorMs: 0,
      },
    });
    expect(evaluateIntervalAlibi(tightA, tightB, 300_000).status).toBe(
      'provably_disjoint_contradiction',
    );
    expect(evaluateIntervalAlibi(tightA, tightB, 0).status).toBe('provably_disjoint_contradiction');
  });

  it('scores ACH inconsistency weights and flags diagnostic evidence items', () => {
    const ach = evaluateAchMatrix({
      hypotheses: ['H1_present', 'H2_absent'],
      evidenceItems: [
        {
          id: 'EV-0091',
          ratings: { H1_present: 'strong_inconsistent', H2_absent: 'consistent' },
        },
        {
          id: 'BG-100',
          ratings: { H1_present: 'neutral', H2_absent: 'neutral' },
        },
      ],
    });
    expect(ach.inconsistencyScores).toEqual({ H1_present: 2, H2_absent: 0 });
    expect(ach.leastInconsistentHypothesis).toBe('H2_absent');
    expect(ach.diagnosticEvidenceIds).toEqual(['EV-0091']);

    const deduped = evaluateAchMatrix({
      hypotheses: ['A', 'A', 'B'],
      evidenceItems: [
        {
          id: 'E1',
          ratings: { A: 'inconsistent', B: 'inconsistent' },
        },
      ],
    });
    expect(deduped.inconsistencyScores).toEqual({ A: 1, B: 1 });
  });
});
