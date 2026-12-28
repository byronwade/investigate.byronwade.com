export type ClockSkewModel = {
  sourceClockId: string;
  offsetMs: number;
  uncertaintyMs: number;
  driftPpm: number;
  elapsedFromAnchorMs: number;
};

export type UncertainTimestamp = {
  rawTimestampStr: string;
  nominalEpochMs: number;
  precisionWindowMs: number;
  tzCertainty: 'explicit_utc' | 'explicit_offset' | 'local_ambiguous_dst' | 'unknown_tz';
  skewModel: ClockSkewModel;
};

export type CalibratedInterval = {
  rawTimestampStr: string;
  sourceClockId: string;
  minMs: number;
  maxMs: number;
  totalUncertaintyMs: number;
};

export type AllenRelation =
  | 'before'
  | 'meets'
  | 'overlaps'
  | 'finished_by'
  | 'contains'
  | 'starts'
  | 'equals'
  | 'started_by'
  | 'during'
  | 'finishes'
  | 'overlapped_by'
  | 'met_by'
  | 'after';

export type AlibiEvaluation = {
  status:
    | 'provably_disjoint_contradiction'
    | 'ambiguous_verify_clock'
    | 'consistent_overlap'
    | 'interval_separation_only';
  relation: AllenRelation;
  gapMs: number;
  requiredTravelMs: number;
};

export type AchCell = 'strong_inconsistent' | 'inconsistent' | 'neutral' | 'consistent';

export type AchMatrixInput = {
  hypotheses: string[];
  evidenceItems: Array<{
    id: string;
    ratings: Record<string, AchCell>;
  }>;
};

export type AchMatrixResult = {
  inconsistencyScores: Record<string, number>;
  leastInconsistentHypothesis: string | null;
  diagnosticEvidenceIds: string[];
};

const DST_AMBIGUITY_PAD_MS = 3_600_000;
const UNKNOWN_TZ_PAD_MS = 12 * 3_600_000;

export function calibrateTimestamp(ts: UncertainTimestamp): CalibratedInterval {
  const driftPadMs = Math.ceil(
    (Math.abs(ts.skewModel.elapsedFromAnchorMs) * Math.abs(ts.skewModel.driftPpm)) / 1_000_000,
  );
  const precisionPadMs = Math.ceil(Math.max(ts.precisionWindowMs, 0) / 2);
  let tzPadMs = 0;
  if (ts.tzCertainty === 'local_ambiguous_dst') {
    tzPadMs = DST_AMBIGUITY_PAD_MS;
  } else if (ts.tzCertainty === 'unknown_tz') {
    tzPadMs = UNKNOWN_TZ_PAD_MS;
  }

  const totalUncertaintyMs =
    Math.abs(ts.skewModel.uncertaintyMs) + driftPadMs + precisionPadMs + tzPadMs;
  const centerMs = ts.nominalEpochMs - ts.skewModel.offsetMs;

  return {
    rawTimestampStr: ts.rawTimestampStr,
    sourceClockId: ts.skewModel.sourceClockId,
    minMs: centerMs - totalUncertaintyMs,
    maxMs: centerMs + totalUncertaintyMs,
    totalUncertaintyMs,
  };
}

export function allenRelation(a: CalibratedInterval, b: CalibratedInterval): AllenRelation {
  if (a.maxMs < b.minMs) return 'before';
  if (a.minMs > b.maxMs) return 'after';
  if (a.minMs === b.minMs && a.maxMs === b.maxMs) return 'equals';
  if (a.maxMs === b.minMs) return 'meets';
  if (a.minMs === b.maxMs) return 'met_by';
  if (a.minMs === b.minMs && a.maxMs < b.maxMs) return 'starts';
  if (a.minMs === b.minMs && a.maxMs > b.maxMs) return 'started_by';
  if (a.minMs > b.minMs && a.maxMs === b.maxMs) return 'finishes';
  if (a.minMs < b.minMs && a.maxMs === b.maxMs) return 'finished_by';
  if (a.minMs > b.minMs && a.maxMs < b.maxMs) return 'during';
  if (a.minMs < b.minMs && a.maxMs > b.maxMs) return 'contains';
  if (a.minMs < b.minMs && a.maxMs < b.maxMs) return 'overlaps';
  return 'overlapped_by';
}

export function evaluateNaivePointAlibi(
  rawA: number,
  rawB: number,
  minGapMs: number,
): 'contradiction' | 'consistent' {
  return Math.abs(rawA - rawB) < minGapMs ? 'contradiction' : 'consistent';
}

export function evaluateIntervalAlibi(
  a: CalibratedInterval,
  b: CalibratedInterval,
  requiredTravelMs = 0,
): AlibiEvaluation {
  const relation = allenRelation(a, b);
  let gapMs = 0;
  if (relation === 'before') {
    gapMs = b.minMs - a.maxMs;
  } else if (relation === 'after') {
    gapMs = a.minMs - b.maxMs;
  }

  if (requiredTravelMs > 0) {
    // At the same instant or within impossible travel separation, check guaranteed max separation
    const maxPossibleSeparation = Math.max(
      Math.abs(b.maxMs - a.minMs),
      Math.abs(a.maxMs - b.minMs),
    );
    if (maxPossibleSeparation < requiredTravelMs) {
      return {
        status: 'provably_disjoint_contradiction',
        relation,
        gapMs,
        requiredTravelMs,
      };
    }
    if (gapMs >= requiredTravelMs) {
      return {
        status: 'consistent_overlap',
        relation,
        gapMs,
        requiredTravelMs,
      };
    }
    return {
      status: 'ambiguous_verify_clock',
      relation,
      gapMs,
      requiredTravelMs,
    };
  }

  if (gapMs > 0) {
    return {
      status: 'interval_separation_only',
      relation,
      gapMs,
      requiredTravelMs,
    };
  }

  return {
    status: 'consistent_overlap',
    relation,
    gapMs,
    requiredTravelMs,
  };
}

function inconsistencyWeight(cell: AchCell | undefined): number {
  if (cell === 'strong_inconsistent') return 2;
  if (cell === 'inconsistent') return 1;
  return 0;
}

export function evaluateAchMatrix(input: AchMatrixInput): AchMatrixResult {
  const uniqueHypotheses: string[] = [];
  const seen = new Set<string>();
  for (const h of input.hypotheses) {
    if (!seen.has(h)) {
      seen.add(h);
      uniqueHypotheses.push(h);
    }
  }

  const inconsistencyScores: Record<string, number> = {};
  for (const h of uniqueHypotheses) {
    inconsistencyScores[h] = 0;
  }

  const diagnosticEvidenceIds: string[] = [];

  for (const item of input.evidenceItems) {
    const nonNeutralRatings = new Set<AchCell>();
    for (const h of uniqueHypotheses) {
      const rating = item.ratings[h];
      inconsistencyScores[h] = (inconsistencyScores[h] ?? 0) + inconsistencyWeight(rating);
      if (rating !== undefined && rating !== 'neutral') {
        nonNeutralRatings.add(rating);
      }
    }
    if (nonNeutralRatings.size >= 2) {
      diagnosticEvidenceIds.push(item.id);
    }
  }

  let leastInconsistentHypothesis: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const h of uniqueHypotheses) {
    const score = inconsistencyScores[h] ?? 0;
    if (score < bestScore) {
      bestScore = score;
      leastInconsistentHypothesis = h;
    }
  }

  return {
    inconsistencyScores,
    leastInconsistentHypothesis,
    diagnosticEvidenceIds,
  };
}
