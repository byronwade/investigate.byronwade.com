use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::ops::Bound;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use investigate_core::{CoreError, CoreResult, OcrPageResult, SensitivityLevel};
use serde::{Deserialize, Serialize};
use tantivy::collector::{Collector, SegmentCollector, TopDocs};
use tantivy::query::{BooleanQuery, Occur, Query, QueryParser, RangeQuery, TermQuery};
use tantivy::schema::{
    Field, IndexRecordOption, Schema, Value, FAST, INDEXED, STORED, STRING, TEXT,
};
use tantivy::{
    doc, DocAddress, Index, IndexReader, IndexWriter, ReloadPolicy, TantivyDocument, Term,
};

const RRF_K: f32 = 60.0;
const EXACT_ID_RRF_BOOST: f32 = 0.25;
const DENSE_MIN_COSINE: f32 = 0.22;
const RERANK_TERM_BONUS: f32 = 0.05;
const EMBED_DIM: usize = 128;
const DEFAULT_CHUNK_MAX_CHARS: usize = 1200;
const MAX_DENSE_SCAN_DOCS: usize = 20_000;

const CONCEPT_CLUSTERS: &[(&str, &[&str])] = &[
    (
        "maritime_site",
        &[
            "harbor", "pier", "dock", "berth", "vessel", "maritime", "port", "ship",
        ],
    ),
    (
        "finance_transfer",
        &[
            "wire",
            "transfer",
            "payment",
            "remittance",
            "disbursement",
            "payout",
            "settlement",
        ],
    ),
    (
        "finance_record",
        &[
            "invoice",
            "receipt",
            "ledger",
            "voucher",
            "statement",
            "record",
            "billing",
        ],
    ),
    (
        "access_log",
        &[
            "badge",
            "keycard",
            "swipe",
            "gate",
            "entry",
            "turnstile",
            "access",
        ],
    ),
    (
        "legal_authority",
        &[
            "warrant",
            "subpoena",
            "affidavit",
            "court",
            "order",
            "seizure",
        ],
    ),
    (
        "conflict_alibi",
        &[
            "alibi",
            "contradiction",
            "conflict",
            "discrepancy",
            "mismatch",
            "absent",
        ],
    ),
];

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3_u64);
    }
    hash
}

fn hash_feature_into(vec: &mut [f32; EMBED_DIM], feature: &str, weight: f32) {
    let h1 = fnv1a_64(feature.as_bytes());
    let h2 = fnv1a_64(&h1.to_le_bytes());
    let bucket = (h1 as usize) % EMBED_DIM;
    let sign = if (h2 & 1) == 0 { 1.0_f32 } else { -1.0_f32 };
    if let Some(slot) = vec.get_mut(bucket) {
        *slot += sign * weight;
    }
}

/// Build an air-gapped 128-dim L2-normalized signed-hash semantic vector over word tokens,
/// character 3-grams, and canonical investigative concept clusters.
#[must_use]
pub fn build_deterministic_embedding(text: &str) -> [f32; EMBED_DIM] {
    let mut vec = [0.0_f32; EMBED_DIM];
    for raw in text.split(|c: char| !c.is_alphanumeric()) {
        let word = raw.to_ascii_lowercase();
        if word.len() < 2 {
            continue;
        }
        hash_feature_into(&mut vec, &format!("w:{word}"), 1.0);
        let chars: Vec<char> = word.chars().collect();
        if chars.len() >= 4 {
            for win in chars.windows(3) {
                let tri: String = win.iter().collect();
                hash_feature_into(&mut vec, &format!("g:{tri}"), 0.35);
            }
        }
        for &(cluster, terms) in CONCEPT_CLUSTERS {
            if terms.contains(&word.as_str()) {
                hash_feature_into(&mut vec, &format!("concept:{cluster}"), 2.5);
            }
        }
    }

    let norm_sq: f32 = vec.iter().map(|v| v * v).sum();
    if norm_sq > 0.0 {
        let norm = norm_sq.sqrt();
        for slot in &mut vec {
            *slot /= norm;
        }
    }
    vec
}

/// Compute cosine similarity between two 128-dim normalized vectors.
#[must_use]
pub fn cosine_similarity(a: &[f32; EMBED_DIM], b: &[f32; EMBED_DIM]) -> f32 {
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    let na: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let nb: f32 = b.iter().map(|y| y * y).sum::<f32>().sqrt();
    if na == 0.0 || nb == 0.0 {
        0.0
    } else {
        dot / (na * nb)
    }
}

/// Split long pages along paragraph/line boundaries with deterministic contextual breadcrumbs.
/// Short pages (`<= max_chars`) are preserved unchanged as a single chunk.
#[must_use]
pub fn chunk_page_with_breadcrumbs(
    title: &str,
    page_number: u32,
    text: &str,
    max_chars: usize,
) -> Vec<String> {
    if max_chars == 0 || text.chars().count() <= max_chars {
        return vec![text.to_string()];
    }

    let mut segments: Vec<String> = Vec::new();
    for para in text.split("\n\n") {
        let trimmed = para.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.chars().count() <= max_chars {
            segments.push(trimmed.to_string());
            continue;
        }
        for line in trimmed.lines() {
            let ltrim = line.trim();
            if ltrim.is_empty() {
                continue;
            }
            if ltrim.chars().count() <= max_chars {
                segments.push(ltrim.to_string());
            } else {
                let chars: Vec<char> = ltrim.chars().collect();
                for slice in chars.chunks(max_chars) {
                    segments.push(slice.iter().collect());
                }
            }
        }
    }

    if segments.is_empty() {
        return vec![text.to_string()];
    }

    let mut raw_chunks: Vec<String> = Vec::new();
    let mut current = String::new();
    for seg in segments {
        let sep_len = if current.is_empty() { 0 } else { 2 };
        if !current.is_empty()
            && current.chars().count() + sep_len + seg.chars().count() > max_chars
        {
            raw_chunks.push(std::mem::take(&mut current));
        }
        if !current.is_empty() {
            current.push_str("\n\n");
        }
        current.push_str(&seg);
    }
    if !current.is_empty() {
        raw_chunks.push(current);
    }

    if raw_chunks.len() <= 1 {
        return raw_chunks;
    }

    raw_chunks
        .into_iter()
        .enumerate()
        .map(|(idx, chunk)| format!("[{title} · p.{page_number} · c{}] {chunk}", idx + 1))
        .collect()
}

/// Borrowed document payload for indexing a single text item into Tantivy.
#[derive(Debug, Clone, Copy)]
pub struct IndexDocument<'a> {
    pub doc_id: &'a str,
    pub case_id: &'a str,
    pub evidence_id: &'a str,
    pub kind: &'a str,
    pub title: &'a str,
    pub body: &'a str,
    pub page_number: u64,
    pub source_label: &'a str,
}

/// Mandatory pre-scoring ACL predicate enforced directly inside Tantivy before ranking.
#[derive(Debug, Clone)]
pub struct SearchAuthFilter {
    pub authorized_case_ids: BTreeSet<String>,
    pub max_sensitivity_rank: u8,
    pub allow_court_sealed: bool,
    pub required_policy_epoch: Option<u64>,
}

/// Full-text search hit returned by Tantivy.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub doc_id: String,
    pub case_id: String,
    pub evidence_id: String,
    pub kind: String,
    pub title: String,
    pub snippet: String,
    pub page_number: u64,
    pub source_label: String,
    pub score: f32,
}

/// Measured Tantivy query response including microsecond latency.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub total_hits: usize,
    pub latency_us: u64,
    pub hits: Vec<SearchHit>,
    #[serde(default)]
    pub dense_truncated: bool,
}

struct BoundedDocCollector {
    limit: usize,
}

struct BoundedDocSegmentCollector {
    segment_ordinal: u32,
    limit: usize,
    docs: Vec<DocAddress>,
    truncated: bool,
}

impl SegmentCollector for BoundedDocSegmentCollector {
    type Fruit = (Vec<DocAddress>, bool);

    fn collect(&mut self, doc: u32, _score: f32) {
        if self.docs.len() < self.limit {
            self.docs.push(DocAddress::new(self.segment_ordinal, doc));
        } else {
            self.truncated = true;
        }
    }

    fn harvest(self) -> Self::Fruit {
        (self.docs, self.truncated)
    }
}

impl Collector for BoundedDocCollector {
    type Fruit = (Vec<DocAddress>, bool);
    type Child = BoundedDocSegmentCollector;

    fn for_segment(
        &self,
        segment_local_id: u32,
        _segment: &tantivy::SegmentReader,
    ) -> tantivy::Result<Self::Child> {
        Ok(BoundedDocSegmentCollector {
            segment_ordinal: segment_local_id,
            limit: self.limit,
            docs: Vec::with_capacity(self.limit.min(256)),
            truncated: false,
        })
    }

    fn requires_scoring(&self) -> bool {
        false
    }

    fn merge_fruits(&self, segment_fruits: Vec<Self::Fruit>) -> tantivy::Result<Self::Fruit> {
        let mut merged = Vec::new();
        let mut truncated = false;
        for (docs, seg_trunc) in segment_fruits {
            if seg_trunc {
                truncated = true;
            }
            for addr in docs {
                if merged.len() < self.limit {
                    merged.push(addr);
                } else {
                    truncated = true;
                    break;
                }
            }
        }
        Ok((merged, truncated))
    }
}

/// Extract normalized uppercase exact identifiers (case/warrant/evidence/invoice/statute codes)
/// so hyphenated and alphanumeric codes never lose precision to prose stemming.
#[must_use]
pub fn extract_exact_identifiers(text: &str) -> Vec<String> {
    let mut ids = BTreeSet::new();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0_usize;

    while i < chars.len() {
        let ch = chars[i];
        if ch == '§' {
            i += 1;
            while i < chars.len() && chars[i].is_whitespace() {
                i += 1;
            }
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '-') {
                i += 1;
            }
            if i > start {
                let code: String = chars[start..i].iter().collect();
                if code.chars().any(|c| c.is_ascii_digit()) {
                    ids.insert(format!("§{}", code.to_ascii_uppercase()));
                }
            }
            continue;
        }
        if ch == '#' {
            i += 1;
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '-') {
                i += 1;
            }
            if i > start {
                let code: String = chars[start..i].iter().collect();
                if code.chars().any(|c| c.is_ascii_digit()) {
                    ids.insert(format!("#{}", code.to_ascii_uppercase()));
                }
            }
            continue;
        }
        if ch.is_ascii_alphanumeric() {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '-') {
                i += 1;
            }
            let raw: String = chars[start..i].iter().collect();
            let token = raw.trim_matches('-');
            let has_digit = token.chars().any(|c| c.is_ascii_digit());
            let has_letter = token.chars().any(|c| c.is_ascii_alphabetic());
            if token.len() >= 3 && has_digit && has_letter {
                ids.insert(token.to_ascii_uppercase());
            }
            continue;
        }
        i += 1;
    }

    ids.into_iter().collect()
}

/// Incremental full-text index powered by Tantivy with pre-filtered ACL + exact-ID RRF fusion.
pub struct SearchIndex {
    index: Index,
    reader: IndexReader,
    writer: Mutex<IndexWriter>,
    policy_epoch: AtomicU64,
    f_doc_id: Field,
    f_case_id: Field,
    f_evidence_id: Field,
    f_kind: Field,
    f_title: Field,
    f_body: Field,
    f_page_number: Field,
    f_source_label: Field,
    f_exact_ids: Field,
    f_sensitivity_rank: Field,
    f_court_sealed: Field,
}

fn build_schema() -> (
    Schema,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
    Field,
) {
    let mut builder = Schema::builder();
    let f_doc_id = builder.add_text_field("doc_id", STRING | STORED);
    let f_case_id = builder.add_text_field("case_id", STRING | STORED);
    let f_evidence_id = builder.add_text_field("evidence_id", STRING | STORED);
    let f_kind = builder.add_text_field("kind", STRING | STORED);
    let f_title = builder.add_text_field("title", TEXT | STORED);
    let f_body = builder.add_text_field("body", TEXT | STORED);
    let f_page_number = builder.add_u64_field("page_number", STORED | FAST);
    let f_source_label = builder.add_text_field("source_label", STRING | STORED);
    let f_exact_ids = builder.add_text_field("exact_ids", STRING);
    let f_sensitivity_rank = builder.add_u64_field("sensitivity_rank", INDEXED | FAST | STORED);
    let f_court_sealed = builder.add_u64_field("court_sealed", INDEXED | FAST | STORED);
    (
        builder.build(),
        f_doc_id,
        f_case_id,
        f_evidence_id,
        f_kind,
        f_title,
        f_body,
        f_page_number,
        f_source_label,
        f_exact_ids,
        f_sensitivity_rank,
        f_court_sealed,
    )
}

struct IndexCoverage {
    live_docs: u64,
    unmapped_live_docs: u64,
    doc_ids: BTreeSet<String>,
    page_keys: BTreeSet<String>,
    evidence_ids: BTreeSet<String>,
}

fn normalize_doc_page_key(doc_id: &str) -> Option<String> {
    let idx = doc_id.rfind(":p")?;
    let after_p = &doc_id[idx + 2..];
    let page_digits_len = after_p.bytes().take_while(u8::is_ascii_digit).count();
    if page_digits_len == 0 {
        return None;
    }
    let rest = &after_p[page_digits_len..];
    if rest.is_empty() {
        return Some(doc_id.to_string());
    }
    if let Some(after_c) = rest.strip_prefix(":c") {
        if !after_c.is_empty() && after_c.bytes().all(|b| b.is_ascii_digit()) {
            return Some(doc_id[..idx + 2 + page_digits_len].to_string());
        }
    }
    None
}

impl SearchIndex {
    pub fn open(dir: &Path) -> CoreResult<Self> {
        Self::open_internal(dir, None)
    }

    /// Open the Tantivy index, migrating any legacy schema cleanly via a sibling staging
    /// directory reindexed from persisted SQLite OCR rows so coverage is never destroyed.
    pub fn open_with_db_migration(dir: &Path, db: &crate::Database) -> CoreResult<Self> {
        Self::open_internal(dir, Some(db))
    }

    fn schema_is_current(index: &Index) -> bool {
        let existing_schema = index.schema();
        existing_schema.get_field("exact_ids").is_ok()
            && existing_schema.get_field("sensitivity_rank").is_ok()
            && existing_schema.get_field("court_sealed").is_ok()
    }

    #[allow(clippy::too_many_arguments)]
    fn write_ocr_pages_to_writer(
        writer: &mut IndexWriter,
        f_doc_id: Field,
        f_case_id: Field,
        f_evidence_id: Field,
        f_kind: Field,
        f_title: Field,
        f_body: Field,
        f_page_number: Field,
        f_source_label: Field,
        f_exact_ids: Field,
        f_sensitivity_rank: Field,
        f_court_sealed: Field,
        case_id: &str,
        evidence_id: &str,
        title: &str,
        source_label: &str,
        sensitivity: SensitivityLevel,
        court_sealed: bool,
        pages: &[OcrPageResult],
    ) -> CoreResult<u64> {
        writer.delete_term(Term::from_field_text(f_evidence_id, evidence_id));
        let mut written = 0_u64;
        for page in pages {
            let chunks = chunk_page_with_breadcrumbs(
                title,
                page.page_number,
                &page.full_text,
                DEFAULT_CHUNK_MAX_CHARS,
            );
            let multi_chunk = chunks.len() > 1;
            for (chunk_idx, chunk_text) in chunks.iter().enumerate() {
                let doc_id = if multi_chunk {
                    format!("{evidence_id}:p{}:c{}", page.page_number, chunk_idx + 1)
                } else {
                    format!("{evidence_id}:p{}", page.page_number)
                };
                let mut tdoc = doc!(
                    f_doc_id => doc_id,
                    f_case_id => case_id,
                    f_evidence_id => evidence_id,
                    f_kind => "ocr_page",
                    f_title => title,
                    f_body => chunk_text.as_str(),
                    f_page_number => u64::from(page.page_number),
                    f_source_label => source_label,
                    f_sensitivity_rank => u64::from(sensitivity.rank()),
                    f_court_sealed => u64::from(u8::from(court_sealed)),
                );
                let combined = format!("{title} {chunk_text}");
                for id_tok in extract_exact_identifiers(&combined) {
                    tdoc.add_text(f_exact_ids, &id_tok);
                }
                writer
                    .add_document(tdoc)
                    .map_err(|e| CoreError::Internal(format!("tantivy add ocr page: {e}")))?;
                written = written.saturating_add(1);
            }
        }
        Ok(written)
    }

    fn collect_index_coverage(index: &Index) -> CoreResult<IndexCoverage> {
        let f_doc_id = index.schema().get_field("doc_id").ok();
        let f_evidence_id = index.schema().get_field("evidence_id").ok();
        let f_page_number = index.schema().get_field("page_number").ok();
        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()
            .map_err(|e| CoreError::Internal(format!("tantivy coverage reader: {e}")))?;
        let searcher = reader.searcher();
        let mut live_docs = 0_u64;
        let mut unmapped_live_docs = 0_u64;
        let mut doc_ids = BTreeSet::new();
        let mut page_keys = BTreeSet::new();
        let mut evidence_ids = BTreeSet::new();
        for (segment_ord, segment_reader) in searcher.segment_readers().iter().enumerate() {
            for doc_id in 0..segment_reader.max_doc() {
                if segment_reader.is_deleted(doc_id) {
                    continue;
                }
                live_docs = live_docs.saturating_add(1);
                if f_doc_id.is_none() && f_evidence_id.is_none() && f_page_number.is_none() {
                    unmapped_live_docs = unmapped_live_docs.saturating_add(1);
                    continue;
                }
                let addr = DocAddress::new(segment_ord as u32, doc_id);
                let doc = searcher
                    .doc::<TantivyDocument>(addr)
                    .map_err(|e| CoreError::Internal(format!("tantivy coverage doc read: {e}")))?;
                let doc_id_val = f_doc_id
                    .and_then(|fd| doc.get_first(fd).and_then(|v| v.as_str()))
                    .filter(|s| !s.is_empty());
                if let Some(val) = doc_id_val {
                    doc_ids.insert(val.to_string());
                }
                let ev_val = f_evidence_id
                    .and_then(|fe| doc.get_first(fe).and_then(|v| v.as_str()))
                    .filter(|s| !s.is_empty());
                if let Some(val) = ev_val {
                    evidence_ids.insert(val.to_string());
                }
                let page_val =
                    f_page_number.and_then(|fp| doc.get_first(fp).and_then(|v| v.as_u64()));
                if let (Some(ev), Some(pg)) = (ev_val, page_val) {
                    page_keys.insert(format!("{ev}:p{pg}"));
                } else if let Some(pk) = doc_id_val.and_then(normalize_doc_page_key) {
                    page_keys.insert(pk);
                } else {
                    unmapped_live_docs = unmapped_live_docs.saturating_add(1);
                }
            }
        }
        Ok(IndexCoverage {
            live_docs,
            unmapped_live_docs,
            doc_ids,
            page_keys,
            evidence_ids,
        })
    }

    fn expected_ocr_coverage(
        records: &[(
            investigate_core::EvidenceItem,
            investigate_core::OcrDocumentResult,
        )],
    ) -> (u64, BTreeSet<String>, BTreeSet<String>) {
        let mut doc_count = 0_u64;
        let mut doc_ids = BTreeSet::new();
        let mut evidence_ids = BTreeSet::new();
        for (evidence, ocr_doc) in records {
            let mut any_written = false;
            for page in &ocr_doc.pages {
                let chunks = chunk_page_with_breadcrumbs(
                    &evidence.original_filename,
                    page.page_number,
                    &page.full_text,
                    DEFAULT_CHUNK_MAX_CHARS,
                );
                let multi_chunk = chunks.len() > 1;
                for (chunk_idx, _) in chunks.iter().enumerate() {
                    let doc_id = if multi_chunk {
                        format!("{}:p{}:c{}", evidence.id, page.page_number, chunk_idx + 1)
                    } else {
                        format!("{}:p{}", evidence.id, page.page_number)
                    };
                    doc_ids.insert(doc_id);
                    doc_count = doc_count.saturating_add(1);
                    any_written = true;
                }
            }
            if any_written {
                evidence_ids.insert(evidence.id.clone());
            }
        }
        (doc_count, doc_ids, evidence_ids)
    }

    pub(crate) fn swap_migrated_index_with<F>(
        dir: &Path,
        staging_dir: &Path,
        target_backup_dir: &Path,
        active_backup_marker: &Path,
        mut rename_fn: F,
    ) -> CoreResult<()>
    where
        F: FnMut(&Path, &Path) -> std::io::Result<()>,
    {
        let target_backup_name = target_backup_dir
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| CoreError::Internal("invalid backup dir name".to_string()))?;
        fs::write(active_backup_marker, target_backup_name)?;
        if let Err(backup_err) = rename_fn(dir, target_backup_dir) {
            if dir.join("meta.json").exists() {
                let _ = fs::remove_file(active_backup_marker);
            }
            let _ = fs::remove_dir_all(staging_dir);
            return Err(CoreError::Io(backup_err));
        }
        if let Err(swap_err) = rename_fn(staging_dir, dir) {
            if rename_fn(target_backup_dir, dir).is_ok() && dir.join("meta.json").exists() {
                let _ = fs::remove_file(active_backup_marker);
            }
            let _ = fs::remove_dir_all(staging_dir);
            return Err(CoreError::Io(swap_err));
        }
        let _ = fs::remove_file(active_backup_marker);
        Ok(())
    }

    fn resolve_active_backup_dir(
        dir: &Path,
        dir_name: &str,
        backup_dir: &Path,
        marker: &Path,
    ) -> Option<PathBuf> {
        let prefix = format!("{dir_name}.legacy-bak");
        let numbered_prefix = format!("{prefix}.");
        if let Ok(raw) = fs::read_to_string(marker) {
            let name = raw.trim();
            let path = Path::new(name);
            let single_normal = path.components().count() == 1
                && matches!(path.components().next(), Some(Component::Normal(_)));
            let valid_backup_name = name == prefix
                || name
                    .strip_prefix(&numbered_prefix)
                    .is_some_and(|n| n.parse::<u32>().is_ok());
            if !name.is_empty() && single_normal && valid_backup_name {
                let candidate = dir.with_file_name(name);
                if candidate.join("meta.json").exists() {
                    return Some(candidate);
                }
            }
        }
        if let Some(parent) = dir.parent() {
            let numbered_prefix = format!("{prefix}.");
            if let Ok(entries) = fs::read_dir(parent) {
                let mut best: Option<(u32, PathBuf)> = None;
                for entry in entries.flatten() {
                    let fname = entry.file_name();
                    let Some(s) = fname.to_str() else {
                        continue;
                    };
                    let Some(num_str) = s.strip_prefix(&numbered_prefix) else {
                        continue;
                    };
                    let Ok(num) = num_str.parse::<u32>() else {
                        continue;
                    };
                    let path = entry.path();
                    if path.join("meta.json").exists()
                        && best.as_ref().is_none_or(|(b, _)| num > *b)
                    {
                        best = Some((num, path));
                    }
                }
                if let Some((_, path)) = best {
                    return Some(path);
                }
            }
        }
        if backup_dir.join("meta.json").exists() {
            Some(backup_dir.to_path_buf())
        } else {
            None
        }
    }

    fn open_internal(dir: &Path, db: Option<&crate::Database>) -> CoreResult<Self> {
        let dir_name = dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("tantivy_index");
        let staging_dir = dir.with_file_name(format!("{dir_name}.migrating"));
        let backup_dir = dir.with_file_name(format!("{dir_name}.legacy-bak"));
        let active_backup_marker = dir.with_file_name(format!("{dir_name}.migrating.backup"));

        // Recover if a prior migration was interrupted between directory renames.
        if !dir.join("meta.json").exists() {
            let active_backup =
                Self::resolve_active_backup_dir(dir, dir_name, &backup_dir, &active_backup_marker);
            if staging_dir.exists() {
                let mut recovered_staging = false;
                if staging_dir.join("meta.json").exists() {
                    if let Ok(candidate) = Index::open_in_dir(&staging_dir) {
                        let schema_ok = Self::schema_is_current(&candidate);
                        let coverage_ok = if schema_ok {
                            if let Some(database) = db {
                                match (
                                    database.list_all_ocr_results_with_evidence(),
                                    Self::collect_index_coverage(&candidate),
                                ) {
                                    (Ok(records), Ok(staged)) => {
                                        let (expected_docs, expected_doc_ids, expected_ev_ids) =
                                            Self::expected_ocr_coverage(&records);
                                        staged.live_docs == expected_docs
                                            && expected_doc_ids.is_subset(&staged.doc_ids)
                                            && expected_ev_ids.is_subset(&staged.evidence_ids)
                                    }
                                    _ => false,
                                }
                            } else {
                                active_backup.is_none()
                            }
                        } else {
                            false
                        };
                        drop(candidate);
                        if schema_ok && coverage_ok {
                            if dir.exists() {
                                let _ = fs::remove_dir_all(dir);
                            }
                            fs::rename(&staging_dir, dir)?;
                            recovered_staging = true;
                        }
                    }
                }
                if !recovered_staging {
                    let _ = fs::remove_dir_all(&staging_dir);
                }
            }
            if !dir.join("meta.json").exists() {
                if let Some(ref restore_from) = active_backup {
                    if dir.exists() {
                        let _ = fs::remove_dir_all(dir);
                    }
                    fs::rename(restore_from, dir)?;
                }
            }
            if dir.join("meta.json").exists() {
                let _ = fs::remove_file(&active_backup_marker);
            }
        }
        if dir.join("meta.json").exists() && active_backup_marker.exists() {
            let _ = fs::remove_file(&active_backup_marker);
        }

        fs::create_dir_all(dir)?;
        let (
            schema,
            f_doc_id,
            f_case_id,
            f_evidence_id,
            f_kind,
            f_title,
            f_body,
            f_page_number,
            f_source_label,
            f_exact_ids,
            f_sensitivity_rank,
            f_court_sealed,
        ) = build_schema();

        let index = if dir.join("meta.json").exists() {
            let existing = Index::open_in_dir(dir)
                .map_err(|e| CoreError::Internal(format!("tantivy open: {e}")))?;
            if Self::schema_is_current(&existing) {
                existing
            } else {
                let legacy_coverage = Self::collect_index_coverage(&existing);
                drop(existing);
                let Some(database) = db else {
                    return Err(CoreError::Internal(
                        "legacy tantivy schema requires SearchIndex::open_with_db_migration to preserve search coverage".to_string(),
                    ));
                };
                if staging_dir.exists() {
                    fs::remove_dir_all(&staging_dir)?;
                }
                fs::create_dir_all(&staging_dir)?;

                let migrate_result =
                    (|| -> CoreResult<(u64, BTreeSet<String>, BTreeSet<String>)> {
                        let staging_index = Index::create_in_dir(&staging_dir, schema.clone())
                            .map_err(|e| {
                                CoreError::Internal(format!("tantivy staging create: {e}"))
                            })?;
                        let mut staging_writer = staging_index.writer(32_000_000).map_err(|e| {
                            CoreError::Internal(format!("tantivy staging writer: {e}"))
                        })?;
                        let records = database.list_all_ocr_results_with_evidence()?;
                        let mut expected_docs = 0_u64;
                        let mut migrated_evidence_ids = BTreeSet::new();
                        let mut migrated_page_keys = BTreeSet::new();
                        for (evidence, ocr_doc) in &records {
                            let court_sealed = evidence
                                .metadata_json
                                .get("courtSealed")
                                .and_then(serde_json::Value::as_bool)
                                .unwrap_or(false);
                            let written = Self::write_ocr_pages_to_writer(
                                &mut staging_writer,
                                f_doc_id,
                                f_case_id,
                                f_evidence_id,
                                f_kind,
                                f_title,
                                f_body,
                                f_page_number,
                                f_source_label,
                                f_exact_ids,
                                f_sensitivity_rank,
                                f_court_sealed,
                                &evidence.case_id,
                                &evidence.id,
                                &evidence.original_filename,
                                &evidence.source_attribution,
                                evidence.sensitivity,
                                court_sealed,
                                &ocr_doc.pages,
                            )?;
                            if written > 0 {
                                migrated_evidence_ids.insert(evidence.id.clone());
                                for page in &ocr_doc.pages {
                                    if !chunk_page_with_breadcrumbs(
                                        &evidence.original_filename,
                                        page.page_number,
                                        &page.full_text,
                                        DEFAULT_CHUNK_MAX_CHARS,
                                    )
                                    .is_empty()
                                    {
                                        migrated_page_keys.insert(format!(
                                            "{}:p{}",
                                            evidence.id, page.page_number
                                        ));
                                    }
                                }
                            }
                            expected_docs = expected_docs.saturating_add(written);
                        }
                        staging_writer.commit().map_err(|e| {
                            CoreError::Internal(format!("tantivy staging commit: {e}"))
                        })?;
                        drop(staging_writer);
                        let verify_reader = staging_index
                            .reader_builder()
                            .reload_policy(ReloadPolicy::Manual)
                            .try_into()
                            .map_err(|e| {
                                CoreError::Internal(format!("tantivy staging reader: {e}"))
                            })?;
                        let staged_doc_count = verify_reader.searcher().num_docs();
                        if staged_doc_count != expected_docs {
                            return Err(CoreError::Internal(format!(
                            "tantivy migration doc count mismatch: expected {expected_docs}, got {staged_doc_count}"
                        )));
                        }
                        drop(verify_reader);
                        drop(staging_index);
                        Ok((staged_doc_count, migrated_evidence_ids, migrated_page_keys))
                    })();

                let (staged_doc_count, migrated_evidence_ids, migrated_page_keys) =
                    match migrate_result {
                        Ok(res) => res,
                        Err(err) => {
                            let _ = fs::remove_dir_all(&staging_dir);
                            return Err(err);
                        }
                    };

                let target_backup_dir = if backup_dir.exists() {
                    let mut seq = 1_u32;
                    loop {
                        let candidate = dir.with_file_name(format!("{dir_name}.legacy-bak.{seq}"));
                        if !candidate.exists() {
                            break candidate;
                        }
                        seq = seq.saturating_add(1);
                    }
                } else {
                    backup_dir.clone()
                };
                Self::swap_migrated_index_with(
                    dir,
                    &staging_dir,
                    &target_backup_dir,
                    &active_backup_marker,
                    |from, to| fs::rename(from, to),
                )?;
                let reopened = Index::open_in_dir(dir)
                    .map_err(|e| CoreError::Internal(format!("tantivy reopened: {e}")))?;
                // Only discard this migration's backup when every live legacy doc mapped and survived.
                if let Ok(legacy) = legacy_coverage {
                    if legacy.unmapped_live_docs == 0
                        && staged_doc_count >= legacy.live_docs
                        && legacy.evidence_ids.is_subset(&migrated_evidence_ids)
                        && legacy.page_keys.is_subset(&migrated_page_keys)
                    {
                        let _ = fs::remove_dir_all(&target_backup_dir);
                    }
                }
                reopened
            }
        } else {
            Index::create_in_dir(dir, schema)
                .map_err(|e| CoreError::Internal(format!("tantivy create: {e}")))?
        };

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()
            .map_err(|e| CoreError::Internal(format!("tantivy reader: {e}")))?;

        let writer = index
            .writer(32_000_000)
            .map_err(|e| CoreError::Internal(format!("tantivy writer: {e}")))?;

        Ok(Self {
            index,
            reader,
            writer: Mutex::new(writer),
            policy_epoch: AtomicU64::new(1),
            f_doc_id,
            f_case_id,
            f_evidence_id,
            f_kind,
            f_title,
            f_body,
            f_page_number,
            f_source_label,
            f_exact_ids,
            f_sensitivity_rank,
            f_court_sealed,
        })
    }

    #[must_use]
    pub fn policy_epoch(&self) -> u64 {
        self.policy_epoch.load(Ordering::Acquire)
    }

    pub fn bump_policy_epoch(&self) -> u64 {
        self.policy_epoch.fetch_add(1, Ordering::AcqRel) + 1
    }

    pub fn index_text_document(&self, item: &IndexDocument<'_>) -> CoreResult<()> {
        self.index_text_document_with_policy(item, SensitivityLevel::Internal, false)
    }

    pub fn index_text_document_with_policy(
        &self,
        item: &IndexDocument<'_>,
        sensitivity: SensitivityLevel,
        court_sealed: bool,
    ) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        writer.delete_term(Term::from_field_text(self.f_doc_id, item.doc_id));
        let mut tdoc = doc!(
            self.f_doc_id => item.doc_id,
            self.f_case_id => item.case_id,
            self.f_evidence_id => item.evidence_id,
            self.f_kind => item.kind,
            self.f_title => item.title,
            self.f_body => item.body,
            self.f_page_number => item.page_number,
            self.f_source_label => item.source_label,
            self.f_sensitivity_rank => u64::from(sensitivity.rank()),
            self.f_court_sealed => u64::from(u8::from(court_sealed)),
        );
        let combined = format!("{} {}", item.title, item.body);
        for id_tok in extract_exact_identifiers(&combined) {
            tdoc.add_text(self.f_exact_ids, &id_tok);
        }
        writer
            .add_document(tdoc)
            .map_err(|e| CoreError::Internal(format!("tantivy add doc: {e}")))?;
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy commit: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy reload: {e}")))?;
        Ok(())
    }

    #[cfg(test)]
    pub(crate) fn index_text_documents_batch_for_test(
        &self,
        items: &[(IndexDocument<'_>, SensitivityLevel, bool)],
    ) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        for &(item, sensitivity, court_sealed) in items {
            writer.delete_term(Term::from_field_text(self.f_doc_id, item.doc_id));
            let mut tdoc = doc!(
                self.f_doc_id => item.doc_id,
                self.f_case_id => item.case_id,
                self.f_evidence_id => item.evidence_id,
                self.f_kind => item.kind,
                self.f_title => item.title,
                self.f_body => item.body,
                self.f_page_number => item.page_number,
                self.f_source_label => item.source_label,
                self.f_sensitivity_rank => u64::from(sensitivity.rank()),
                self.f_court_sealed => u64::from(u8::from(court_sealed)),
            );
            let combined = format!("{} {}", item.title, item.body);
            for id_tok in extract_exact_identifiers(&combined) {
                tdoc.add_text(self.f_exact_ids, &id_tok);
            }
            writer
                .add_document(tdoc)
                .map_err(|e| CoreError::Internal(format!("tantivy add doc: {e}")))?;
        }
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy batch commit: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy batch reload: {e}")))?;
        Ok(())
    }

    pub fn index_ocr_pages(
        &self,
        case_id: &str,
        evidence_id: &str,
        title: &str,
        source_label: &str,
        pages: &[OcrPageResult],
    ) -> CoreResult<()> {
        self.index_ocr_pages_with_policy(
            case_id,
            evidence_id,
            title,
            source_label,
            SensitivityLevel::Internal,
            false,
            pages,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn index_ocr_pages_with_policy(
        &self,
        case_id: &str,
        evidence_id: &str,
        title: &str,
        source_label: &str,
        sensitivity: SensitivityLevel,
        court_sealed: bool,
        pages: &[OcrPageResult],
    ) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        Self::write_ocr_pages_to_writer(
            &mut writer,
            self.f_doc_id,
            self.f_case_id,
            self.f_evidence_id,
            self.f_kind,
            self.f_title,
            self.f_body,
            self.f_page_number,
            self.f_source_label,
            self.f_exact_ids,
            self.f_sensitivity_rank,
            self.f_court_sealed,
            case_id,
            evidence_id,
            title,
            source_label,
            sensitivity,
            court_sealed,
            pages,
        )?;
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy commit ocr: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy reload ocr: {e}")))?;
        Ok(())
    }

    pub fn delete_by_evidence(&self, evidence_id: &str) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        writer.delete_term(Term::from_field_text(self.f_evidence_id, evidence_id));
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy delete commit: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy delete reload: {e}")))?;
        Ok(())
    }

    fn build_acl_clause(&self, filter: &SearchAuthFilter) -> Box<dyn Query> {
        let mut musts: Vec<(Occur, Box<dyn Query>)> = Vec::new();

        // Fail closed when authorized_case_ids is empty: an empty BooleanQuery matches 0 docs.
        let case_shoulds: Vec<(Occur, Box<dyn Query>)> = filter
            .authorized_case_ids
            .iter()
            .map(|cid| {
                let q = TermQuery::new(
                    Term::from_field_text(self.f_case_id, cid),
                    IndexRecordOption::Basic,
                );
                (Occur::Should, Box::new(q) as Box<dyn Query>)
            })
            .collect();
        musts.push((Occur::Must, Box::new(BooleanQuery::new(case_shoulds))));

        let sens_range = RangeQuery::new(
            Bound::Included(Term::from_field_u64(self.f_sensitivity_rank, 0)),
            Bound::Included(Term::from_field_u64(
                self.f_sensitivity_rank,
                u64::from(filter.max_sensitivity_rank),
            )),
        );
        musts.push((Occur::Must, Box::new(sens_range)));

        if !filter.allow_court_sealed {
            let unsealed = TermQuery::new(
                Term::from_field_u64(self.f_court_sealed, 0),
                IndexRecordOption::Basic,
            );
            musts.push((Occur::Must, Box::new(unsealed)));
        }

        Box::new(BooleanQuery::new(musts))
    }

    /// Execute an ACL pre-filtered hybrid exact-ID + BM25 search fused with RRF (`k = 60`).
    pub fn search_authorized(
        &self,
        filter: &SearchAuthFilter,
        query_text: &str,
        limit: usize,
    ) -> CoreResult<SearchResponse> {
        self.search_authorized_with_dense_limit(filter, query_text, limit, MAX_DENSE_SCAN_DOCS)
    }

    pub(crate) fn search_authorized_with_dense_limit(
        &self,
        filter: &SearchAuthFilter,
        query_text: &str,
        limit: usize,
        dense_limit: usize,
    ) -> CoreResult<SearchResponse> {
        if let Some(expected_epoch) = filter.required_policy_epoch {
            if expected_epoch != self.policy_epoch() {
                return Err(CoreError::Unauthorized("stale_policy_epoch".to_string()));
            }
        }

        let trimmed = query_text.trim();
        let started = Instant::now();
        if trimmed.is_empty() || filter.authorized_case_ids.is_empty() {
            return Ok(SearchResponse {
                query: trimmed.to_string(),
                total_hits: 0,
                latency_us: started.elapsed().as_micros() as u64,
                hits: Vec::new(),
                dense_truncated: false,
            });
        }

        let clamped_limit = limit.clamp(1, 200);
        let pool_limit = (clamped_limit * 4).clamp(20, 200);
        let searcher = self.reader.searcher();
        let acl_clause = self.build_acl_clause(filter);

        // Lane 1: exact normalized identifier match (pre-filtered)
        let exact_ids = extract_exact_identifiers(trimmed);
        let exact_docs: Vec<(f32, DocAddress)> = if !exact_ids.is_empty() {
            let id_shoulds: Vec<(Occur, Box<dyn Query>)> = exact_ids
                .iter()
                .map(|id_tok| {
                    let q = TermQuery::new(
                        Term::from_field_text(self.f_exact_ids, id_tok),
                        IndexRecordOption::Basic,
                    );
                    (Occur::Should, Box::new(q) as Box<dyn Query>)
                })
                .collect();
            let exact_query = BooleanQuery::new(vec![
                (Occur::Must, acl_clause.box_clone()),
                (Occur::Must, Box::new(BooleanQuery::new(id_shoulds))),
            ]);
            searcher
                .search(
                    &exact_query,
                    &TopDocs::with_limit(pool_limit).order_by_score(),
                )
                .map_err(|e| CoreError::Internal(format!("tantivy exact search: {e}")))?
        } else {
            Vec::new()
        };

        // Lane 2: BM25 title + body (pre-filtered)
        let parser = QueryParser::for_index(&self.index, vec![self.f_title, self.f_body]);
        let (parsed, _) = parser.parse_query_lenient(trimmed);
        let bm25_query = BooleanQuery::new(vec![
            (Occur::Must, acl_clause.box_clone()),
            (Occur::Must, parsed),
        ]);
        let bm25_docs: Vec<(f32, DocAddress)> = searcher
            .search(
                &bm25_query,
                &TopDocs::with_limit(pool_limit).order_by_score(),
            )
            .map_err(|e| CoreError::Internal(format!("tantivy search: {e}")))?;

        // Lane 3: Local signed-hash dense semantic retrieval using a bounded collector
        // so huge authorized corpora never allocate unbounded DocAddress vectors.
        let (acl_pool_docs, mut dense_truncated) = searcher
            .search(&acl_clause, &BoundedDocCollector { limit: dense_limit })
            .map_err(|e| CoreError::Internal(format!("tantivy acl pool scan: {e}")))?;
        let mut candidate_addrs: BTreeSet<(u32, u32)> = BTreeSet::new();
        for (_, addr) in exact_docs.iter().chain(bm25_docs.iter()) {
            candidate_addrs.insert((addr.segment_ord, addr.doc_id));
        }
        let mut acl_sorted: Vec<(u32, u32)> = acl_pool_docs
            .into_iter()
            .map(|addr| (addr.segment_ord, addr.doc_id))
            .collect();
        acl_sorted.sort_unstable();
        for key in acl_sorted {
            if candidate_addrs.len() >= dense_limit {
                dense_truncated = true;
                break;
            }
            candidate_addrs.insert(key);
        }

        let terms: Vec<String> = trimmed
            .split_whitespace()
            .map(|t| t.to_ascii_lowercase())
            .filter(|t| t.len() >= 2)
            .collect();
        let query_vec = build_deterministic_embedding(trimmed);
        let mut dense_scored: Vec<((u32, u32), f32)> = Vec::new();
        let mut term_coverage: BTreeMap<(u32, u32), f32> = BTreeMap::new();
        for &(segment_ord, doc_id) in &candidate_addrs {
            let addr = DocAddress::new(segment_ord, doc_id);
            let retrieved: TantivyDocument = searcher
                .doc(addr)
                .map_err(|e| CoreError::Internal(format!("tantivy dense doc fetch: {e}")))?;
            let title = retrieved
                .get_first(self.f_title)
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let body = retrieved
                .get_first(self.f_body)
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let combined = format!("{title} {body}");
            let sim = cosine_similarity(&query_vec, &build_deterministic_embedding(&combined));
            if sim >= DENSE_MIN_COSINE {
                dense_scored.push(((segment_ord, doc_id), sim));
            }
            if !terms.is_empty() {
                let lower = combined.to_ascii_lowercase();
                let matched = terms
                    .iter()
                    .filter(|t| lower.contains(String::as_str(t)))
                    .count();
                term_coverage.insert((segment_ord, doc_id), matched as f32 / terms.len() as f32);
            }
        }
        dense_scored.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        // Fuse all 3 pre-filtered lanes with Reciprocal Rank Fusion (k = 60) + rerank bonus
        let mut fused: BTreeMap<(u32, u32), f32> = BTreeMap::new();
        for (rank_idx, (_, addr)) in exact_docs.iter().enumerate() {
            let key = (addr.segment_ord, addr.doc_id);
            let entry = fused.entry(key).or_insert(0.0);
            *entry += 1.0 / (RRF_K + (rank_idx as f32) + 1.0) + EXACT_ID_RRF_BOOST;
        }
        for (rank_idx, (_, addr)) in bm25_docs.iter().enumerate() {
            let key = (addr.segment_ord, addr.doc_id);
            let entry = fused.entry(key).or_insert(0.0);
            *entry += 1.0 / (RRF_K + (rank_idx as f32) + 1.0);
        }
        for (rank_idx, (key, _)) in dense_scored.iter().enumerate() {
            let entry = fused.entry(*key).or_insert(0.0);
            *entry += 1.0 / (RRF_K + (rank_idx as f32) + 1.0);
        }
        for (key, score) in &mut fused {
            if let Some(&cov) = term_coverage.get(key) {
                *score += RERANK_TERM_BONUS * cov;
            }
        }

        let mut ranked: Vec<((u32, u32), f32)> = fused.into_iter().collect();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        let total_hits = ranked.len();
        ranked.truncate(clamped_limit);

        let mut hits = Vec::with_capacity(ranked.len());
        for ((segment_ord, doc_id), score) in ranked {
            let addr = DocAddress::new(segment_ord, doc_id);
            let retrieved: TantivyDocument = searcher
                .doc(addr)
                .map_err(|e| CoreError::Internal(format!("tantivy doc fetch: {e}")))?;
            let get_str = |field: Field| -> String {
                retrieved
                    .get_first(field)
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string()
            };
            let body = get_str(self.f_body);
            let snippet = build_snippet(&body, &terms, 180);
            let page_number = retrieved
                .get_first(self.f_page_number)
                .and_then(|v| v.as_u64())
                .unwrap_or(1);

            hits.push(SearchHit {
                doc_id: get_str(self.f_doc_id),
                case_id: get_str(self.f_case_id),
                evidence_id: get_str(self.f_evidence_id),
                kind: get_str(self.f_kind),
                title: get_str(self.f_title),
                snippet,
                page_number,
                source_label: get_str(self.f_source_label),
                score,
            });
        }

        // Revalidate policy epoch after collecting and fetching hits before returning.
        if let Some(expected_epoch) = filter.required_policy_epoch {
            if expected_epoch != self.policy_epoch() {
                return Err(CoreError::Unauthorized("stale_policy_epoch".to_string()));
            }
        }

        Ok(SearchResponse {
            query: trimmed.to_string(),
            total_hits,
            latency_us: started.elapsed().as_micros() as u64,
            hits,
            dense_truncated,
        })
    }

    /// Execute a case-scoped full-text search returning hits and exact latency in microseconds.
    pub fn search(
        &self,
        case_id: Option<&str>,
        query_text: &str,
        limit: usize,
    ) -> CoreResult<SearchResponse> {
        let authorized_case_ids = match case_id {
            Some(cid) => BTreeSet::from([cid.to_string()]),
            None => BTreeSet::new(),
        };
        let filter = SearchAuthFilter {
            authorized_case_ids,
            max_sensitivity_rank: SensitivityLevel::BiometricRestricted.rank(),
            allow_court_sealed: true,
            required_policy_epoch: None,
        };
        self.search_authorized(&filter, query_text, limit)
    }
}

fn build_snippet(body: &str, lower_terms: &[String], max_chars: usize) -> String {
    let cleaned = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.chars().count() <= max_chars {
        return cleaned;
    }
    let lower = cleaned.to_ascii_lowercase();
    let match_pos = lower_terms
        .iter()
        .filter_map(|t| lower.find(t))
        .min()
        .unwrap_or(0);
    let byte_start = match_pos.saturating_sub(48);
    let mut start = byte_start;
    while start > 0 && !cleaned.is_char_boundary(start) {
        start -= 1;
    }
    let tail = &cleaned[start..];
    let excerpt: String = tail.chars().take(max_chars).collect();
    if start > 0 {
        format!("…{excerpt}…")
    } else {
        format!("{excerpt}…")
    }
}
