export type ConformalCalibrator = {
  alpha: number;
  quantileThreshold: number;
  sampleCount: number;
};

export type PredictionSetResult<T> = {
  predictionSet: T[];
  action: 'auto_accept' | 'human_review_set' | 'abstain_empty';
  coverageTarget: number;
};

export type HumanOnlyGateState = {
  requiredSpanIds: string[];
  viewedSpanIds: string[];
  writtenRationale: string;
  aiSynthesisRevealed: boolean;
};

export type CognitiveForcingCheck = {
  canRevealAiSynthesis: boolean;
  canSubmitDecision: boolean;
  missingSpanIds: string[];
  rationaleTooShort: boolean;
};

const DEFAULT_MIN_RATIONALE_CHARS = 24;

export function fitSplitConformal(
  calibrationNonconformityScores: ReadonlyArray<number>,
  alpha: number,
): ConformalCalibrator {
  if (!(alpha > 0 && alpha < 1)) {
    throw new RangeError('alpha must be strictly between 0 and 1');
  }
  const n = calibrationNonconformityScores.length;
  if (n === 0) {
    throw new RangeError('calibration score set must not be empty');
  }

  const sorted = [...calibrationNonconformityScores].sort((a, b) => a - b);
  const rank = Math.ceil((n + 1) * (1 - alpha));
  if (rank > n) {
    return {
      alpha,
      quantileThreshold: Number.POSITIVE_INFINITY,
      sampleCount: n,
    };
  }
  const threshold = sorted[rank - 1];
  if (threshold === undefined) {
    throw new RangeError('unable to compute conformal quantile threshold');
  }

  return {
    alpha,
    quantileThreshold: threshold,
    sampleCount: n,
  };
}

export function predictConformalSet<T>(
  candidates: ReadonlyArray<{ label: T; nonconformityScore: number }>,
  calibrator: ConformalCalibrator,
): PredictionSetResult<T> {
  const predictionSet: T[] = [];
  for (const candidate of candidates) {
    if (candidate.nonconformityScore <= calibrator.quantileThreshold) {
      predictionSet.push(candidate.label);
    }
  }

  let action: 'auto_accept' | 'human_review_set' | 'abstain_empty' = 'human_review_set';
  if (predictionSet.length === 0) {
    action = 'abstain_empty';
  } else if (predictionSet.length === 1) {
    action = 'auto_accept';
  }

  return {
    predictionSet,
    action,
    coverageTarget: 1 - calibrator.alpha,
  };
}

export function evaluateCognitiveForcingGate(
  state: HumanOnlyGateState,
  minRationaleChars = DEFAULT_MIN_RATIONALE_CHARS,
): CognitiveForcingCheck {
  const viewed = new Set(state.viewedSpanIds);
  const missingSpanIds = state.requiredSpanIds.filter((id) => !viewed.has(id));
  const canRevealAiSynthesis = missingSpanIds.length === 0;
  const rationaleTooShort = state.writtenRationale.trim().length < minRationaleChars;
  const canSubmitDecision = canRevealAiSynthesis && !rationaleTooShort;

  return {
    canRevealAiSynthesis,
    canSubmitDecision,
    missingSpanIds,
    rationaleTooShort,
  };
}
