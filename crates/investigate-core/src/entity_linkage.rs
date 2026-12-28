use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

/// Spatio-temporal window used to detect mutually impossible simultaneous presence.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationWindow {
    pub start_ms: i64,
    pub end_ms: i64,
    pub place: String,
}

/// Entity mention extracted from an evidence item before resolution approval.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityMention {
    pub mention_id: String,
    pub name: String,
    #[serde(default)]
    pub dob: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub verified_identifier: Option<String>,
    #[serde(default)]
    pub identifier_kind: Option<String>,
    #[serde(default)]
    pub location_window: Option<LocationWindow>,
}

/// Per-field similarity and Fellegi-Sunter log2 likelihood-ratio contribution.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldWeight {
    pub field: String,
    pub similarity: f64,
    pub log2_weight: f64,
}

/// Classification emitted for a scored pair of entity mentions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkClassification {
    ExactIdentity,
    CandidateLink,
    NonMatch,
    MustNotLink,
}

/// Scored pairwise linkage result requiring explicit approval for probabilistic merges.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateLink {
    pub a_id: String,
    pub b_id: String,
    pub total_log2_weight: f64,
    pub posterior_probability: f64,
    pub classification: LinkClassification,
    pub requires_human_approval: bool,
    pub must_not_link_reasons: Vec<String>,
    pub field_weights: Vec<FieldWeight>,
}

/// Correlation-safe cluster of entity mentions with explicit violation accounting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkageCluster {
    pub cluster_id: String,
    pub member_ids: Vec<String>,
    pub must_not_link_violations: usize,
}

fn jaro_similarity(a: &[char], b: &[char]) -> f64 {
    if a == b {
        return 1.0;
    }
    let len_a = a.len();
    let len_b = b.len();
    if len_a == 0 || len_b == 0 {
        return 0.0;
    }
    let match_window = (len_a.max(len_b) / 2).saturating_sub(1);
    let mut a_matched = vec![false; len_a];
    let mut b_matched = vec![false; len_b];

    let mut matches = 0usize;
    for i in 0..len_a {
        let start = i.saturating_sub(match_window);
        let end = (i + match_window + 1).min(len_b);
        for j in start..end {
            if b_matched.get(j).copied().unwrap_or(true) || a.get(i) != b.get(j) {
                continue;
            }
            if let Some(slot) = a_matched.get_mut(i) {
                *slot = true;
            }
            if let Some(slot) = b_matched.get_mut(j) {
                *slot = true;
            }
            matches += 1;
            break;
        }
    }

    if matches == 0 {
        return 0.0;
    }

    let mut transpositions = 0usize;
    let mut k = 0usize;
    for (i, matched) in a_matched.iter().enumerate() {
        if !*matched {
            continue;
        }
        while k < len_b && !b_matched.get(k).copied().unwrap_or(false) {
            k += 1;
        }
        if a.get(i) != b.get(k) {
            transpositions += 1;
        }
        k += 1;
    }

    let m = matches as f64;
    (m / len_a as f64 + m / len_b as f64 + (m - (transpositions as f64) / 2.0) / m) / 3.0
}

/// Compute Jaro-Winkler similarity (Unicode-char safe) in `[0.0, 1.0]`.
pub fn jaro_winkler_similarity(a: &str, b: &str) -> f64 {
    let s1: Vec<char> = a.trim().to_lowercase().chars().collect();
    let s2: Vec<char> = b.trim().to_lowercase().chars().collect();
    let jaro = jaro_similarity(&s1, &s2);
    let max_prefix = 4usize.min(s1.len()).min(s2.len());
    let mut prefix = 0usize;
    for i in 0..max_prefix {
        if s1.get(i) == s2.get(i) {
            prefix += 1;
        } else {
            break;
        }
    }
    jaro + (prefix as f64) * 0.1 * (1.0 - jaro)
}

fn normalize_ocr_string(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut last_was_space = true;
    for ch in input.chars().flat_map(char::to_lowercase) {
        let mapped = match ch {
            '0' => 'o',
            '1' | 'l' => 'i',
            '5' => 's',
            '8' => 'b',
            c if c.is_alphabetic() => c,
            _ => ' ',
        };
        if mapped == ' ' {
            if !last_was_space {
                out.push(' ');
                last_was_space = true;
            }
        } else {
            out.push(mapped);
            last_was_space = false;
        }
    }
    out.trim_end().to_string()
}

/// Compute Jaro-Winkler similarity after canonicalizing common OCR homoglyphs
/// (`0->o`, `1/l->i`, `5->s`, `8->b`).
pub fn ocr_normalized_similarity(a: &str, b: &str) -> f64 {
    let norm_a = normalize_ocr_string(a);
    let norm_b = normalize_ocr_string(b);
    if norm_a.is_empty() || norm_b.is_empty() {
        return 0.0;
    }
    jaro_winkler_similarity(&norm_a, &norm_b)
}

fn non_empty_trimmed(opt: Option<&String>) -> Option<&str> {
    opt.map(String::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

/// Check hard negative constraints preventing two mentions from sharing a cluster.
pub fn check_must_not_link(a: &EntityMention, b: &EntityMention) -> Vec<String> {
    let mut reasons = Vec::new();

    if let (Some(id_a), Some(id_b), Some(kind_a), Some(kind_b)) = (
        non_empty_trimmed(a.verified_identifier.as_ref()),
        non_empty_trimmed(b.verified_identifier.as_ref()),
        non_empty_trimmed(a.identifier_kind.as_ref()),
        non_empty_trimmed(b.identifier_kind.as_ref()),
    ) {
        if kind_a == kind_b && !id_a.eq_ignore_ascii_case(id_b) {
            reasons.push(format!("distinct_verified_id:{kind_a}"));
        }
    }

    if let (Some(dob_a), Some(dob_b)) = (
        non_empty_trimmed(a.dob.as_ref()),
        non_empty_trimmed(b.dob.as_ref()),
    ) {
        if dob_a != dob_b {
            reasons.push("distinct_dob".to_string());
        }
    }

    if let (Some(loc_a), Some(loc_b)) = (a.location_window.as_ref(), b.location_window.as_ref()) {
        let overlaps = loc_a.start_ms < loc_b.end_ms && loc_b.start_ms < loc_a.end_ms;
        let place_a = loc_a.place.trim().to_lowercase();
        let place_b = loc_b.place.trim().to_lowercase();
        if overlaps && !place_a.is_empty() && !place_b.is_empty() && place_a != place_b {
            reasons.push("impossible_simultaneous_location".to_string());
        }
    }

    reasons
}

/// Score a pair of entity mentions using Fellegi-Sunter log2 field weights and
/// hard `MustNotLink` precedence.
pub fn score_entity_pair(a: &EntityMention, b: &EntityMention) -> CandidateLink {
    let must_not_link_reasons = check_must_not_link(a, b);
    let mut field_weights = Vec::new();

    let exact_id_match = match (
        non_empty_trimmed(a.verified_identifier.as_ref()),
        non_empty_trimmed(b.verified_identifier.as_ref()),
        non_empty_trimmed(a.identifier_kind.as_ref()),
        non_empty_trimmed(b.identifier_kind.as_ref()),
    ) {
        (Some(id_a), Some(id_b), Some(kind_a), Some(kind_b)) => {
            kind_a == kind_b && id_a.eq_ignore_ascii_case(id_b)
        }
        _ => false,
    };

    if non_empty_trimmed(a.verified_identifier.as_ref()).is_some()
        && non_empty_trimmed(b.verified_identifier.as_ref()).is_some()
    {
        field_weights.push(FieldWeight {
            field: "identifier".to_string(),
            similarity: if exact_id_match { 1.0 } else { 0.0 },
            log2_weight: if exact_id_match { 10.0 } else { -8.0 },
        });
    }

    let name_sim = ocr_normalized_similarity(&a.name, &b.name);
    let name_weight = if name_sim >= 0.96 {
        5.0
    } else if name_sim >= 0.88 {
        3.0
    } else if name_sim >= 0.78 {
        0.5
    } else {
        -4.5
    };
    field_weights.push(FieldWeight {
        field: "name".to_string(),
        similarity: name_sim,
        log2_weight: name_weight,
    });

    if let (Some(dob_a), Some(dob_b)) = (
        non_empty_trimmed(a.dob.as_ref()),
        non_empty_trimmed(b.dob.as_ref()),
    ) {
        let same_dob = dob_a == dob_b;
        field_weights.push(FieldWeight {
            field: "dob".to_string(),
            similarity: if same_dob { 1.0 } else { 0.0 },
            log2_weight: if same_dob { 6.0 } else { -7.0 },
        });
    }

    if let (Some(city_a), Some(city_b)) = (
        non_empty_trimmed(a.city.as_ref()),
        non_empty_trimmed(b.city.as_ref()),
    ) {
        let city_sim = ocr_normalized_similarity(city_a, city_b);
        field_weights.push(FieldWeight {
            field: "city".to_string(),
            similarity: city_sim,
            log2_weight: if city_sim >= 0.9 { 1.5 } else { -1.5 },
        });
    }

    let total_log2_weight: f64 = field_weights.iter().map(|entry| entry.log2_weight).sum();
    let posterior_probability = 1.0 / (1.0 + 2.0_f64.powf(-total_log2_weight));

    if !must_not_link_reasons.is_empty() {
        return CandidateLink {
            a_id: a.mention_id.clone(),
            b_id: b.mention_id.clone(),
            total_log2_weight,
            posterior_probability,
            classification: LinkClassification::MustNotLink,
            requires_human_approval: true,
            must_not_link_reasons,
            field_weights,
        };
    }

    if exact_id_match {
        return CandidateLink {
            a_id: a.mention_id.clone(),
            b_id: b.mention_id.clone(),
            total_log2_weight,
            posterior_probability,
            classification: LinkClassification::ExactIdentity,
            requires_human_approval: false,
            must_not_link_reasons: Vec::new(),
            field_weights,
        };
    }

    if total_log2_weight >= 4.0 {
        return CandidateLink {
            a_id: a.mention_id.clone(),
            b_id: b.mention_id.clone(),
            total_log2_weight,
            posterior_probability,
            classification: LinkClassification::CandidateLink,
            requires_human_approval: true,
            must_not_link_reasons: Vec::new(),
            field_weights,
        };
    }

    CandidateLink {
        a_id: a.mention_id.clone(),
        b_id: b.mention_id.clone(),
        total_log2_weight,
        posterior_probability,
        classification: LinkClassification::NonMatch,
        requires_human_approval: false,
        must_not_link_reasons: Vec::new(),
        field_weights,
    }
}

fn pair_key(a: &str, b: &str) -> (String, String) {
    if a < b {
        (a.to_string(), b.to_string())
    } else {
        (b.to_string(), a.to_string())
    }
}

fn build_link_lookup(links: &[CandidateLink]) -> HashMap<(String, String), &CandidateLink> {
    let mut map = HashMap::with_capacity(links.len());
    for link in links {
        map.insert(pair_key(&link.a_id, &link.b_id), link);
    }
    map
}

fn count_violations(
    members: &[String],
    lookup: &HashMap<(String, String), &CandidateLink>,
) -> usize {
    let mut violations = 0usize;
    for i in 0..members.len() {
        for j in (i + 1)..members.len() {
            if let (Some(a), Some(b)) = (members.get(i), members.get(j)) {
                if let Some(link) = lookup.get(&pair_key(a, b)) {
                    if link.classification == LinkClassification::MustNotLink {
                        violations += 1;
                    }
                }
            }
        }
    }
    violations
}

/// Greedy correlation-safe clustering that merges candidate edges in descending weight
/// order while refusing any merge that introduces a `MustNotLink` pair or net negative
/// cross-cluster signed weight.
pub fn cluster_correlation_safe(
    mentions: &[EntityMention],
    links: &[CandidateLink],
    min_log2_weight: f64,
) -> Vec<LinkageCluster> {
    let mut cluster_of: HashMap<String, usize> = HashMap::with_capacity(mentions.len());
    let mut clusters: Vec<Vec<String>> = Vec::with_capacity(mentions.len());

    for (idx, mention) in mentions.iter().enumerate() {
        cluster_of.insert(mention.mention_id.clone(), idx);
        clusters.push(vec![mention.mention_id.clone()]);
    }

    let lookup = build_link_lookup(links);
    let mut sorted_links: Vec<&CandidateLink> = links
        .iter()
        .filter(|link| {
            link.classification != LinkClassification::MustNotLink
                && link.total_log2_weight >= min_log2_weight
                && cluster_of.contains_key(&link.a_id)
                && cluster_of.contains_key(&link.b_id)
        })
        .collect();
    sorted_links.sort_by(|a, b| {
        let weight_ord = b.total_log2_weight.total_cmp(&a.total_log2_weight);
        if weight_ord != std::cmp::Ordering::Equal {
            return weight_ord;
        }
        pair_key(&a.a_id, &a.b_id).cmp(&pair_key(&b.a_id, &b.b_id))
    });

    for link in sorted_links {
        let Some(&idx_a) = cluster_of.get(&link.a_id) else {
            continue;
        };
        let Some(&idx_b) = cluster_of.get(&link.b_id) else {
            continue;
        };
        if idx_a == idx_b {
            continue;
        }

        let (blocked, cross_weight) = match (clusters.get(idx_a), clusters.get(idx_b)) {
            (Some(members_a), Some(members_b))
                if !members_a.is_empty() && !members_b.is_empty() =>
            {
                let mut blocked = false;
                let mut cross_weight = 0.0_f64;
                'outer: for m_a in members_a {
                    for m_b in members_b {
                        if let Some(edge) = lookup.get(&pair_key(m_a, m_b)) {
                            if edge.classification == LinkClassification::MustNotLink {
                                blocked = true;
                                break 'outer;
                            }
                            cross_weight += edge.total_log2_weight;
                        }
                    }
                }
                (blocked, cross_weight)
            }
            _ => continue,
        };

        if blocked || cross_weight < 0.0 {
            continue;
        }

        let (target_idx, source_idx) = if idx_a < idx_b {
            (idx_a, idx_b)
        } else {
            (idx_b, idx_a)
        };
        let moved = clusters
            .get_mut(source_idx)
            .map(std::mem::take)
            .unwrap_or_default();
        if let Some(target) = clusters.get_mut(target_idx) {
            for m in moved {
                cluster_of.insert(m.clone(), target_idx);
                target.push(m);
            }
        }
    }

    let mut result_map: BTreeMap<String, LinkageCluster> = BTreeMap::new();
    for mut members in clusters {
        if members.is_empty() {
            continue;
        }
        members.sort();
        let first = members.first().map(String::as_str).unwrap_or("empty");
        let cluster_id = format!("cc-{first}");
        let must_not_link_violations = count_violations(&members, &lookup);
        result_map.insert(
            cluster_id.clone(),
            LinkageCluster {
                cluster_id,
                member_ids: members,
                must_not_link_violations,
            },
        );
    }

    result_map.into_values().collect()
}
