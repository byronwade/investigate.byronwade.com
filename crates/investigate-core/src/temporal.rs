use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

const DST_AMBIGUITY_PAD_MS: u128 = 3_600_000;
const UNKNOWN_TZ_PAD_MS: u128 = 12 * 3_600_000;

/// Clock offset, uncertainty, and linear drift parameters relative to a reference anchor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockSkewModel {
    pub source_clock_id: String,
    pub offset_ms: i64,
    pub uncertainty_ms: u64,
    pub drift_ppm: u64,
    pub elapsed_from_anchor_ms: i64,
}

/// Timezone certainty tier for an observed timestamp string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TzCertainty {
    ExplicitUtc,
    ExplicitOffset,
    LocalAmbiguousDst,
    UnknownTz,
}

/// Raw timestamp paired with its precision window, timezone certainty, and clock skew model.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UncertainTimestamp {
    pub raw_timestamp_str: String,
    pub nominal_epoch_ms: i64,
    pub precision_window_ms: i64,
    pub tz_certainty: TzCertainty,
    pub skew_model: ClockSkewModel,
}

/// Closed epoch-millisecond interval bounding a calibrated timestamp.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibratedInterval {
    pub raw_timestamp_str: String,
    pub source_clock_id: String,
    pub min_ms: i64,
    pub max_ms: i64,
    pub total_uncertainty_ms: u64,
}

/// The 13 mutually exclusive relations of Allen's Interval Algebra.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AllenRelation {
    Before,
    Meets,
    Overlaps,
    FinishedBy,
    Contains,
    Starts,
    Equals,
    StartedBy,
    During,
    Finishes,
    OverlappedBy,
    MetBy,
    After,
}

/// Three-valued temporal alibi status preserving clock-uncertainty ambiguity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlibiStatus {
    ProvablyDisjointContradiction,
    AmbiguousVerifyClock,
    ConsistentOverlap,
    IntervalSeparationOnly,
}

/// Result of comparing two calibrated intervals against a travel-time constraint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlibiEvaluation {
    pub status: AlibiStatus,
    pub relation: AllenRelation,
    pub gap_ms: u64,
    pub required_travel_ms: u64,
}

/// Cell rating in an Analysis of Competing Hypotheses (ACH) matrix.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AchCell {
    StrongInconsistent,
    Inconsistent,
    Neutral,
    Consistent,
}

/// Single evidence row inside an ACH matrix.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AchEvidenceItem {
    pub id: String,
    pub ratings: BTreeMap<String, AchCell>,
}

/// Computed ACH inconsistency totals and diagnostic evidence IDs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AchMatrixResult {
    pub inconsistency_scores: BTreeMap<String, u32>,
    pub least_inconsistent_hypothesis: Option<String>,
    pub diagnostic_evidence_ids: Vec<String>,
}

/// Calibrate a raw timestamp into a bounded UTC epoch-millisecond interval using
/// widening integer arithmetic (`u128`/`i128`) and saturating clamping.
pub fn calibrate_timestamp(ts: &UncertainTimestamp) -> CalibratedInterval {
    let drift_pad_ms = u128::from(ts.skew_model.elapsed_from_anchor_ms.unsigned_abs())
        .saturating_mul(u128::from(ts.skew_model.drift_ppm))
        .div_ceil(1_000_000);
    let precision_pad_ms = u128::from(ts.precision_window_ms.max(0).unsigned_abs()).div_ceil(2);
    let tz_pad_ms = match ts.tz_certainty {
        TzCertainty::ExplicitUtc | TzCertainty::ExplicitOffset => 0,
        TzCertainty::LocalAmbiguousDst => DST_AMBIGUITY_PAD_MS,
        TzCertainty::UnknownTz => UNKNOWN_TZ_PAD_MS,
    };

    let total_uncertainty = u128::from(ts.skew_model.uncertainty_ms)
        .saturating_add(drift_pad_ms)
        .saturating_add(precision_pad_ms)
        .saturating_add(tz_pad_ms);
    let total_uncertainty_i128 = total_uncertainty.min(i64::MAX as u128) as i128;
    let center_ms = i128::from(ts.nominal_epoch_ms) - i128::from(ts.skew_model.offset_ms);
    let min_ms = (center_ms - total_uncertainty_i128)
        .clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64;
    let max_ms = (center_ms + total_uncertainty_i128)
        .clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64;

    CalibratedInterval {
        raw_timestamp_str: ts.raw_timestamp_str.clone(),
        source_clock_id: ts.skew_model.source_clock_id.clone(),
        min_ms,
        max_ms,
        total_uncertainty_ms: total_uncertainty.min(u64::MAX as u128) as u64,
    }
}

/// Classify the exact Allen Interval Algebra relation between `a` and `b`.
pub fn allen_relation(a: &CalibratedInterval, b: &CalibratedInterval) -> AllenRelation {
    if a.max_ms < b.min_ms {
        return AllenRelation::Before;
    }
    if a.min_ms > b.max_ms {
        return AllenRelation::After;
    }
    if a.min_ms == b.min_ms && a.max_ms == b.max_ms {
        return AllenRelation::Equals;
    }
    if a.max_ms == b.min_ms {
        return AllenRelation::Meets;
    }
    if a.min_ms == b.max_ms {
        return AllenRelation::MetBy;
    }
    if a.min_ms == b.min_ms && a.max_ms < b.max_ms {
        return AllenRelation::Starts;
    }
    if a.min_ms == b.min_ms && a.max_ms > b.max_ms {
        return AllenRelation::StartedBy;
    }
    if a.min_ms > b.min_ms && a.max_ms == b.max_ms {
        return AllenRelation::Finishes;
    }
    if a.min_ms < b.min_ms && a.max_ms == b.max_ms {
        return AllenRelation::FinishedBy;
    }
    if a.min_ms > b.min_ms && a.max_ms < b.max_ms {
        return AllenRelation::During;
    }
    if a.min_ms < b.min_ms && a.max_ms > b.max_ms {
        return AllenRelation::Contains;
    }
    if a.min_ms < b.min_ms && a.max_ms < b.max_ms {
        return AllenRelation::Overlaps;
    }
    AllenRelation::OverlappedBy
}

/// Evaluate whether two calibrated intervals prove an alibi contradiction, remain
/// ambiguous due to clock uncertainty, or satisfy the required travel gap.
pub fn evaluate_interval_alibi(
    a: &CalibratedInterval,
    b: &CalibratedInterval,
    required_travel_ms: u64,
) -> AlibiEvaluation {
    let relation = allen_relation(a, b);
    let gap_i128 = match relation {
        AllenRelation::Before => i128::from(b.min_ms) - i128::from(a.max_ms),
        AllenRelation::After => i128::from(a.min_ms) - i128::from(b.max_ms),
        _ => 0,
    };
    let gap_ms = gap_i128.max(0).min(i128::from(u64::MAX)) as u64;

    if required_travel_ms > 0 {
        let span_ab = (i128::from(b.max_ms) - i128::from(a.min_ms)).unsigned_abs();
        let span_ba = (i128::from(a.max_ms) - i128::from(b.min_ms)).unsigned_abs();
        let max_possible_separation = span_ab.max(span_ba);
        if max_possible_separation < u128::from(required_travel_ms) {
            return AlibiEvaluation {
                status: AlibiStatus::ProvablyDisjointContradiction,
                relation,
                gap_ms,
                required_travel_ms,
            };
        }
        if gap_ms >= required_travel_ms {
            return AlibiEvaluation {
                status: AlibiStatus::ConsistentOverlap,
                relation,
                gap_ms,
                required_travel_ms,
            };
        }
        return AlibiEvaluation {
            status: AlibiStatus::AmbiguousVerifyClock,
            relation,
            gap_ms,
            required_travel_ms,
        };
    }

    if gap_ms > 0 {
        return AlibiEvaluation {
            status: AlibiStatus::IntervalSeparationOnly,
            relation,
            gap_ms,
            required_travel_ms,
        };
    }

    AlibiEvaluation {
        status: AlibiStatus::ConsistentOverlap,
        relation,
        gap_ms,
        required_travel_ms,
    }
}

fn inconsistency_weight(cell: Option<&AchCell>) -> u32 {
    match cell {
        Some(AchCell::StrongInconsistent) => 2,
        Some(AchCell::Inconsistent) => 1,
        Some(AchCell::Neutral | AchCell::Consistent) | None => 0,
    }
}

/// Score an Analysis of Competing Hypotheses (ACH) matrix by inconsistency penalty
/// and identify diagnostic evidence with at least two distinct non-neutral ratings.
pub fn evaluate_ach_matrix(
    hypotheses: &[String],
    evidence_items: &[AchEvidenceItem],
) -> AchMatrixResult {
    let mut seen = BTreeSet::new();
    let unique_hypotheses: Vec<&str> = hypotheses
        .iter()
        .map(String::as_str)
        .filter(|h| seen.insert(*h))
        .collect();

    let mut inconsistency_scores: BTreeMap<String, u32> = BTreeMap::new();
    for h in &unique_hypotheses {
        inconsistency_scores.insert((*h).to_string(), 0);
    }

    let mut diagnostic_evidence_ids = Vec::new();
    for item in evidence_items {
        let mut non_neutral_ratings = BTreeSet::new();
        for h in &unique_hypotheses {
            let rating = item.ratings.get(*h);
            let entry = inconsistency_scores.entry((*h).to_string()).or_insert(0);
            *entry = entry.saturating_add(inconsistency_weight(rating));
            if let Some(cell) = rating {
                if *cell != AchCell::Neutral {
                    non_neutral_ratings.insert(*cell);
                }
            }
        }
        if non_neutral_ratings.len() >= 2 {
            diagnostic_evidence_ids.push(item.id.clone());
        }
    }

    let mut least_inconsistent_hypothesis: Option<String> = None;
    let mut best_score = u32::MAX;
    for h in &unique_hypotheses {
        let score = inconsistency_scores.get(*h).copied().unwrap_or(0);
        if score < best_score {
            best_score = score;
            least_inconsistent_hypothesis = Some((*h).to_string());
        }
    }

    AchMatrixResult {
        inconsistency_scores,
        least_inconsistent_hypothesis,
        diagnostic_evidence_ids,
    }
}
