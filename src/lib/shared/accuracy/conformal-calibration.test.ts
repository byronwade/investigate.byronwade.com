import { describe, expect, it } from 'vitest';
import {
  evaluateCognitiveForcingGate,
  fitSplitConformal,
  predictConformalSet,
} from './conformal-calibration.ts';

describe('conformal-calibration', () => {
  it('computes exact finite-sample split conformal quantile and prediction sets', () => {
    const cal = fitSplitConformal([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9], 0.2);
    expect(cal.quantileThreshold).toBe(0.8);
    expect(cal.sampleCount).toBe(9);

    const single = predictConformalSet(
      [
        { label: 'A', nonconformityScore: 0.4 },
        { label: 'B', nonconformityScore: 0.95 },
      ],
      cal,
    );
    expect(single.action).toBe('auto_accept');
    expect(single.predictionSet).toEqual(['A']);
    expect(single.coverageTarget).toBeCloseTo(0.8, 6);

    const review = predictConformalSet(
      [
        { label: 'A', nonconformityScore: 0.4 },
        { label: 'B', nonconformityScore: 0.7 },
      ],
      cal,
    );
    expect(review.action).toBe('human_review_set');

    const empty = predictConformalSet([{ label: 'A', nonconformityScore: 0.99 }], cal);
    expect(empty.action).toBe('abstain_empty');
  });

  it('returns +Infinity threshold when finite-sample rank exceeds sample count', () => {
    const cal = fitSplitConformal([0.2], 0.05);
    expect(cal.quantileThreshold).toBe(Number.POSITIVE_INFINITY);
    expect(cal.sampleCount).toBe(1);
    const review = predictConformalSet(
      [
        { label: 'A', nonconformityScore: 0.1 },
        { label: 'B', nonconformityScore: 0.99 },
      ],
      cal,
    );
    expect(review.action).toBe('human_review_set');
    expect(review.predictionSet).toEqual(['A', 'B']);
  });

  it('rejects invalid alpha and empty calibration sets', () => {
    expect(() => fitSplitConformal([], 0.1)).toThrow(RangeError);
    expect(() => fitSplitConformal([0.2], 0)).toThrow(RangeError);
    expect(() => fitSplitConformal([0.2], 1)).toThrow(RangeError);
  });

  it('gates humanOnly reveal and submission via cognitive forcing checks', () => {
    const blocked = evaluateCognitiveForcingGate({
      requiredSpanIds: ['EV-0091', 'TIP-4402'],
      viewedSpanIds: ['EV-0091'],
      writtenRationale: 'Short',
      aiSynthesisRevealed: false,
    });
    expect(blocked.canRevealAiSynthesis).toBe(false);
    expect(blocked.canSubmitDecision).toBe(false);
    expect(blocked.missingSpanIds).toEqual(['TIP-4402']);
    expect(blocked.rationaleTooShort).toBe(true);

    const ready = evaluateCognitiveForcingGate({
      requiredSpanIds: ['EV-0091', 'TIP-4402'],
      viewedSpanIds: ['EV-0091', 'TIP-4402'],
      writtenRationale: 'Badge log EV-0091 places Dunn off-site prior to vote time.',
      aiSynthesisRevealed: true,
    });
    expect(ready.canRevealAiSynthesis).toBe(true);
    expect(ready.canSubmitDecision).toBe(true);
    expect(ready.missingSpanIds).toEqual([]);
    expect(ready.rationaleTooShort).toBe(false);
  });
});
