use std::path::Path;
use std::sync::Mutex;

use chrono::{DateTime, Utc};
use investigate_core::{
    compute_chain_hash, compute_merkle_root_sha256, AiProviderConfig, ArtifactAnnotation,
    ArtifactKind, AuditRecord, CaseRecord, CaseStatus, ChainOfCustodyEvent, ChatMessage,
    ConversationRecord, CoreError, CoreResult, CustodyState, DerivedArtifact, EpistemicStatus,
    EvidenceItem, ExecutionStep, FindingRecord, MediaKind, OcrDocumentResult, OcrStatus,
    SensitivityLevel, SubjectRecord, TregConnectorConfig, WorkspaceArtifact,
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const GENESIS_HASH: &str = "0000000000000000000000000000000000000000000000000000000000000000";

/// Result of verifying the SHA-256 hash chain for custody or audit logs.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChainVerificationResult {
    pub valid: bool,
    pub event_count: usize,
    pub broken_at_seq: Option<i64>,
    pub detail: String,
}

/// FRE 902(13)/(14) process-certification metadata embedded in custody exports.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fre902CertificationSummary {
    pub rule_basis: String,
    pub hash_algorithms: Vec<String>,
    pub merkle_algorithm: String,
    pub tool_name: String,
    pub tool_version: String,
    pub evidence_count: usize,
    pub custody_event_count: usize,
    pub custody_chain_valid: bool,
    pub audit_chain_valid: bool,
    pub is_synthetic_demo: bool,
}

/// Exportable chain-of-custody manifest for a case.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustodyManifest {
    pub case: CaseRecord,
    pub exported_at: DateTime<Utc>,
    pub evidence: Vec<EvidenceItem>,
    pub derived_artifacts: Vec<DerivedArtifact>,
    pub custody_events: Vec<ChainOfCustodyEvent>,
    pub chain_verification: ChainVerificationResult,
    #[serde(default)]
    pub findings: Vec<FindingRecord>,
    #[serde(default)]
    pub audit_chain_verification: Option<ChainVerificationResult>,
    #[serde(default)]
    pub evidence_merkle_root_sha256: String,
    #[serde(default)]
    pub custody_merkle_root_sha256: String,
    #[serde(default)]
    pub fre_902_certification: Fre902CertificationSummary,
}

/// High-performance embedded SQLite database running in WAL mode.
pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> CoreResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)
            .map_err(|e| CoreError::Internal(format!("sqlite open failed: {e}")))?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> CoreResult<Self> {
        let conn = Connection::open_in_memory()
            .map_err(|e| CoreError::Internal(format!("sqlite memory open failed: {e}")))?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> CoreResult<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA mmap_size = 268435456;
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| CoreError::Internal(format!("sqlite pragma failed: {e}")))?;

        conn.execute_batch(SCHEMA_SQL)
            .map_err(|e| CoreError::Internal(format!("sqlite schema migration failed: {e}")))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.seed_synthetic_demo_if_empty()?;
        Ok(db)
    }

    fn lock(&self) -> CoreResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| CoreError::Internal("sqlite mutex poisoned".to_string()))
    }

    fn seed_synthetic_demo_if_empty(&self) -> CoreResult<()> {
        let count: i64 = {
            let conn = self.lock()?;
            conn.query_row("SELECT COUNT(*) FROM cases", [], |row| row.get(0))
                .map_err(|e| CoreError::Internal(format!("count cases: {e}")))?
        };
        if count > 0 {
            return Ok(());
        }

        let now = Utc::now();
        let demo_case = CaseRecord {
            id: "case-northridge-demo".to_string(),
            number: "NR-2026-0419".to_string(),
            title: "[SYNTHETIC DEMO] Northridge Harbor — Missing Vessel & Cargo Review".to_string(),
            description: "Synthetic demonstration case pre-loaded on first launch for offline verification of OCR, hashing, Tantivy search, and artifact inspection. All records are fictional.".to_string(),
            case_type: "Missing Person / Marine Incident (Synthetic)".to_string(),
            status: CaseStatus::Open,
            sensitivity: SensitivityLevel::Confidential,
            authorization_scope: "Synthetic demonstration dataset — local workstation only".to_string(),
            is_synthetic_demo: true,
            lead_investigator: "Local Investigator".to_string(),
            created_at: now,
            updated_at: now,
        };
        self.create_case(&demo_case)?;

        self.create_subject(&SubjectRecord {
            id: "subj-demo-1".to_string(),
            case_id: demo_case.id.clone(),
            display_name: "Elena Morales (Synthetic)".to_string(),
            role_label: "Witness — Dock Supervisor".to_string(),
            notes: "Provided synthetic harbor gate log statement at 06:15 UTC.".to_string(),
            verification_status: EpistemicStatus::Reported,
            created_at: now,
        })?;

        self.create_subject(&SubjectRecord {
            id: "subj-demo-2".to_string(),
            case_id: demo_case.id.clone(),
            display_name: "Harbor Freight LLC (Synthetic)".to_string(),
            role_label: "Organization of Interest".to_string(),
            notes: "Listed on fictional manifest MF-4410.".to_string(),
            verification_status: EpistemicStatus::Reported,
            created_at: now,
        })?;

        let convo = ConversationRecord {
            id: "convo-demo-1".to_string(),
            case_id: demo_case.id.clone(),
            title: "Initial evidence triage".to_string(),
            created_at: now,
            updated_at: now,
        };
        self.create_conversation(&convo)?;
        self.append_message(&ChatMessage {
            id: Uuid::new_v4().to_string(),
            conversation_id: convo.id,
            role: "assistant".to_string(),
            content: "Synthetic demo workspace initialized on this workstation.\n\nAttach a photograph, scanned PDF, DOCX, spreadsheet, or video clip — or ask a question — and the harness will hash originals with BLAKE3 + SHA-256, run local OCR/media inspection, index text in Tantivy, and open the appropriate interactive artifact tab automatically.".to_string(),
            steps: vec![],
            citations: vec![],
            epistemic_status: Some(EpistemicStatus::Verified),
            created_at: now,
        })?;

        self.append_audit_record(
            Some(&demo_case.id),
            "system",
            "seed_demo_case",
            "case-northridge-demo",
            "ok",
            serde_json::json!({ "synthetic": true }),
        )?;
        Ok(())
    }

    pub fn create_case(&self, case: &CaseRecord) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO cases (id, number, title, description, case_type, status, sensitivity, authorization_scope, is_synthetic_demo, lead_investigator, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                case.id,
                case.number,
                case.title,
                case.description,
                case.case_type,
                serde_json::to_string(&case.status)?,
                serde_json::to_string(&case.sensitivity)?,
                case.authorization_scope,
                i32::from(case.is_synthetic_demo),
                case.lead_investigator,
                case.created_at.to_rfc3339(),
                case.updated_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert case: {e}")))?;
        Ok(())
    }

    pub fn list_cases(&self) -> CoreResult<Vec<CaseRecord>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, number, title, description, case_type, status, sensitivity, authorization_scope, is_synthetic_demo, lead_investigator, created_at, updated_at
                 FROM cases ORDER BY created_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_cases: {e}")))?;
        let rows = stmt
            .query_map([], map_case_row)
            .map_err(|e| CoreError::Internal(format!("query list_cases: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_case(&self, case_id: &str) -> CoreResult<CaseRecord> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, number, title, description, case_type, status, sensitivity, authorization_scope, is_synthetic_demo, lead_investigator, created_at, updated_at
             FROM cases WHERE id = ?1",
            params![case_id],
            map_case_row,
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_case: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("case '{case_id}' not found")))
    }

    pub fn create_subject(&self, subject: &SubjectRecord) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO subjects (id, case_id, display_name, role_label, notes, verification_status, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                subject.id,
                subject.case_id,
                subject.display_name,
                subject.role_label,
                subject.notes,
                serde_json::to_string(&subject.verification_status)?,
                subject.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert subject: {e}")))?;
        Ok(())
    }

    pub fn list_subjects(&self, case_id: &str) -> CoreResult<Vec<SubjectRecord>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, display_name, role_label, notes, verification_status, created_at
                 FROM subjects WHERE case_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_subjects: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], |row| {
                let status_s: String = row.get(5)?;
                let created_s: String = row.get(6)?;
                Ok(SubjectRecord {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    display_name: row.get(2)?,
                    role_label: row.get(3)?,
                    notes: row.get(4)?,
                    verification_status: parse_json_col(&status_s, EpistemicStatus::Reported),
                    created_at: parse_dt(&created_s),
                })
            })
            .map_err(|e| CoreError::Internal(format!("query list_subjects: {e}")))?;
        collect_rows(rows)
    }

    pub fn insert_evidence(&self, item: &EvidenceItem) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO evidence_items (
                id, case_id, original_filename, mime_type, byte_size, blake3_hex, sha256_hex,
                vault_rel_path, media_kind, sensitivity, custody_state, collected_at, collected_by,
                source_attribution, metadata_json, perceptual_hash, ocr_status, is_synthetic_demo, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
            params![
                item.id,
                item.case_id,
                item.original_filename,
                item.mime_type,
                item.byte_size as i64,
                item.blake3_hex,
                item.sha256_hex,
                item.vault_rel_path,
                serde_json::to_string(&item.media_kind)?,
                serde_json::to_string(&item.sensitivity)?,
                serde_json::to_string(&item.custody_state)?,
                item.collected_at.to_rfc3339(),
                item.collected_by,
                item.source_attribution,
                serde_json::to_string(&item.metadata_json)?,
                item.perceptual_hash,
                serde_json::to_string(&item.ocr_status)?,
                i32::from(item.is_synthetic_demo),
                item.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert evidence: {e}")))?;
        Ok(())
    }

    pub fn list_evidence(&self, case_id: &str) -> CoreResult<Vec<EvidenceItem>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, original_filename, mime_type, byte_size, blake3_hex, sha256_hex,
                        vault_rel_path, media_kind, sensitivity, custody_state, collected_at, collected_by,
                        source_attribution, metadata_json, perceptual_hash, ocr_status, is_synthetic_demo, created_at
                 FROM evidence_items WHERE case_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_evidence: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], map_evidence_row)
            .map_err(|e| CoreError::Internal(format!("query list_evidence: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_evidence(&self, evidence_id: &str) -> CoreResult<EvidenceItem> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, case_id, original_filename, mime_type, byte_size, blake3_hex, sha256_hex,
                    vault_rel_path, media_kind, sensitivity, custody_state, collected_at, collected_by,
                    source_attribution, metadata_json, perceptual_hash, ocr_status, is_synthetic_demo, created_at
             FROM evidence_items WHERE id = ?1",
            params![evidence_id],
            map_evidence_row,
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_evidence: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("evidence '{evidence_id}' not found")))
    }

    pub fn update_evidence_analysis(
        &self,
        evidence_id: &str,
        ocr_status: OcrStatus,
        perceptual_hash: Option<&str>,
        metadata_json: &serde_json::Value,
    ) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE evidence_items SET ocr_status = ?1, perceptual_hash = COALESCE(?2, perceptual_hash), metadata_json = ?3 WHERE id = ?4",
            params![
                serde_json::to_string(&ocr_status)?,
                perceptual_hash,
                serde_json::to_string(metadata_json)?,
                evidence_id,
            ],
        )
        .map_err(|e| CoreError::Internal(format!("update_evidence_analysis: {e}")))?;
        Ok(())
    }

    pub fn insert_derived_artifact(&self, derived: &DerivedArtifact) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO derived_artifacts (
                id, case_id, source_evidence_id, kind, label, vault_rel_path, blake3_hex, sha256_hex,
                recipe_json, tool_name, tool_version, created_by, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                derived.id,
                derived.case_id,
                derived.source_evidence_id,
                derived.kind,
                derived.label,
                derived.vault_rel_path,
                derived.blake3_hex,
                derived.sha256_hex,
                serde_json::to_string(&derived.recipe_json)?,
                derived.tool_name,
                derived.tool_version,
                derived.created_by,
                derived.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert derived_artifact: {e}")))?;
        Ok(())
    }

    pub fn list_derived_artifacts(&self, case_id: &str) -> CoreResult<Vec<DerivedArtifact>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, source_evidence_id, kind, label, vault_rel_path, blake3_hex, sha256_hex,
                        recipe_json, tool_name, tool_version, created_by, created_at
                 FROM derived_artifacts WHERE case_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_derived: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], map_derived_row)
            .map_err(|e| CoreError::Internal(format!("query list_derived: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_derived_artifact(&self, derived_id: &str) -> CoreResult<DerivedArtifact> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, case_id, source_evidence_id, kind, label, vault_rel_path, blake3_hex, sha256_hex,
                    recipe_json, tool_name, tool_version, created_by, created_at
             FROM derived_artifacts WHERE id = ?1",
            params![derived_id],
            map_derived_row,
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_derived_artifact: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("derived artifact '{derived_id}' not found")))
    }

    pub fn save_ocr_result(&self, result: &OcrDocumentResult) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO ocr_results (evidence_id, case_id, engine, total_duration_ms, page_count, word_count, payload_json, completed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(evidence_id) DO UPDATE SET
               engine = excluded.engine,
               total_duration_ms = excluded.total_duration_ms,
               page_count = excluded.page_count,
               word_count = excluded.word_count,
               payload_json = excluded.payload_json,
               completed_at = excluded.completed_at",
            params![
                result.evidence_id,
                result.case_id,
                result.engine,
                result.total_duration_ms as i64,
                i64::from(result.page_count),
                i64::from(result.word_count),
                serde_json::to_string(result)?,
                result.completed_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("save_ocr_result: {e}")))?;
        Ok(())
    }

    pub fn get_ocr_result(&self, evidence_id: &str) -> CoreResult<Option<OcrDocumentResult>> {
        let conn = self.lock()?;
        let payload: Option<String> = conn
            .query_row(
                "SELECT payload_json FROM ocr_results WHERE evidence_id = ?1",
                params![evidence_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("get_ocr_result: {e}")))?;
        match payload {
            Some(s) => Ok(Some(serde_json::from_str(&s)?)),
            None => Ok(None),
        }
    }

    pub fn list_all_ocr_results_with_evidence(
        &self,
    ) -> CoreResult<Vec<(EvidenceItem, OcrDocumentResult)>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT e.id, e.case_id, e.original_filename, e.mime_type, e.byte_size, e.blake3_hex, e.sha256_hex,
                        e.vault_rel_path, e.media_kind, e.sensitivity, e.custody_state, e.collected_at, e.collected_by,
                        e.source_attribution, e.metadata_json, e.perceptual_hash, e.ocr_status, e.is_synthetic_demo, e.created_at,
                        o.payload_json
                 FROM ocr_results o
                 INNER JOIN evidence_items e ON e.id = o.evidence_id
                 ORDER BY e.created_at ASC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_all_ocr_results: {e}")))?;
        let rows = stmt
            .query_map([], |row| {
                let item = map_evidence_row(row)?;
                let payload_s: String = row.get(19)?;
                Ok((item, payload_s))
            })
            .map_err(|e| CoreError::Internal(format!("query list_all_ocr_results: {e}")))?;
        let raw = collect_rows(rows)?;
        let mut out = Vec::with_capacity(raw.len());
        for (item, payload_s) in raw {
            let ocr_doc: OcrDocumentResult = serde_json::from_str(&payload_s)?;
            out.push((item, ocr_doc));
        }
        Ok(out)
    }

    pub fn append_custody_event(
        &self,
        case_id: &str,
        evidence_id: &str,
        action: &str,
        actor: &str,
        notes: &str,
    ) -> CoreResult<ChainOfCustodyEvent> {
        let conn = self.lock()?;
        let prev_event_hash: String = conn
            .query_row(
                "SELECT event_hash FROM chain_of_custody WHERE case_id = ?1 ORDER BY seq DESC LIMIT 1",
                params![case_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("prev custody hash: {e}")))?
            .unwrap_or_else(|| GENESIS_HASH.to_string());

        let id = Uuid::new_v4().to_string();
        let timestamp = Utc::now();
        let ts = timestamp.to_rfc3339();
        let payload = format!("{case_id}|{evidence_id}|{action}|{actor}|{notes}|{ts}");
        let event_hash = compute_chain_hash(&prev_event_hash, &payload);

        conn.execute(
            "INSERT INTO chain_of_custody (id, case_id, evidence_id, action, actor, notes, prev_event_hash, event_hash, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, case_id, evidence_id, action, actor, notes, prev_event_hash, event_hash, ts],
        )
        .map_err(|e| CoreError::Internal(format!("insert custody event: {e}")))?;
        let seq = conn.last_insert_rowid();

        Ok(ChainOfCustodyEvent {
            seq,
            id,
            case_id: case_id.to_string(),
            evidence_id: evidence_id.to_string(),
            action: action.to_string(),
            actor: actor.to_string(),
            notes: notes.to_string(),
            prev_event_hash,
            event_hash,
            timestamp,
        })
    }

    pub fn list_custody_events(
        &self,
        case_id: &str,
        evidence_id: Option<&str>,
    ) -> CoreResult<Vec<ChainOfCustodyEvent>> {
        let conn = self.lock()?;
        let map_row = |row: &rusqlite::Row<'_>| {
            let ts: String = row.get(8)?;
            Ok(ChainOfCustodyEvent {
                seq: row.get(0)?,
                id: row.get(1)?,
                case_id: row.get(2)?,
                evidence_id: row.get(3)?,
                action: row.get(4)?,
                actor: row.get(5)?,
                notes: row.get(6)?,
                prev_event_hash: row.get(7)?,
                event_hash: row.get(9)?,
                timestamp: parse_dt(&ts),
            })
        };
        if let Some(eid) = evidence_id {
            let mut stmt = conn
                .prepare(
                    "SELECT seq, id, case_id, evidence_id, action, actor, notes, prev_event_hash, timestamp, event_hash
                     FROM chain_of_custody WHERE case_id = ?1 AND evidence_id = ?2 ORDER BY seq ASC",
                )
                .map_err(|e| CoreError::Internal(format!("prepare custody filtered: {e}")))?;
            let rows = stmt
                .query_map(params![case_id, eid], map_row)
                .map_err(|e| CoreError::Internal(format!("query custody filtered: {e}")))?;
            collect_rows(rows)
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT seq, id, case_id, evidence_id, action, actor, notes, prev_event_hash, timestamp, event_hash
                     FROM chain_of_custody WHERE case_id = ?1 ORDER BY seq ASC",
                )
                .map_err(|e| CoreError::Internal(format!("prepare custody all: {e}")))?;
            let rows = stmt
                .query_map(params![case_id], map_row)
                .map_err(|e| CoreError::Internal(format!("query custody all: {e}")))?;
            collect_rows(rows)
        }
    }

    pub fn verify_custody_chain(&self, case_id: &str) -> CoreResult<ChainVerificationResult> {
        struct RawCustodyRow {
            seq: i64,
            case_id: String,
            evidence_id: String,
            action: String,
            actor: String,
            notes: String,
            prev_event_hash: String,
            event_hash: String,
            ts: String,
        }
        let raw_events: Vec<RawCustodyRow> = {
            let conn = self.lock()?;
            let mut stmt = conn
                .prepare(
                    "SELECT seq, case_id, evidence_id, action, actor, notes, prev_event_hash, event_hash, timestamp
                     FROM chain_of_custody WHERE case_id = ?1 ORDER BY seq ASC",
                )
                .map_err(|e| CoreError::Internal(format!("prepare verify_custody_chain: {e}")))?;
            let rows = stmt
                .query_map(params![case_id], |row| {
                    Ok(RawCustodyRow {
                        seq: row.get(0)?,
                        case_id: row.get(1)?,
                        evidence_id: row.get(2)?,
                        action: row.get(3)?,
                        actor: row.get(4)?,
                        notes: row.get(5)?,
                        prev_event_hash: row.get(6)?,
                        event_hash: row.get(7)?,
                        ts: row.get(8)?,
                    })
                })
                .map_err(|e| CoreError::Internal(format!("query verify_custody_chain: {e}")))?;
            collect_rows(rows)?
        };
        let mut expected_prev = GENESIS_HASH.to_string();
        for row in &raw_events {
            if row.prev_event_hash != expected_prev {
                return Ok(ChainVerificationResult {
                    valid: false,
                    event_count: raw_events.len(),
                    broken_at_seq: Some(row.seq),
                    detail: format!("broken prev_event_hash link at sequence {}", row.seq),
                });
            }
            let payload = format!(
                "{}|{}|{}|{}|{}|{}",
                row.case_id, row.evidence_id, row.action, row.actor, row.notes, row.ts
            );
            let recomputed = compute_chain_hash(&row.prev_event_hash, &payload);
            if recomputed != row.event_hash {
                return Ok(ChainVerificationResult {
                    valid: false,
                    event_count: raw_events.len(),
                    broken_at_seq: Some(row.seq),
                    detail: format!("event hash mismatch at sequence {}", row.seq),
                });
            }
            expected_prev = row.event_hash.clone();
        }
        Ok(ChainVerificationResult {
            valid: true,
            event_count: raw_events.len(),
            broken_at_seq: None,
            detail: format!("Verified {} hash-chained custody events", raw_events.len()),
        })
    }

    pub fn append_audit_record(
        &self,
        case_id: Option<&str>,
        actor: &str,
        action: &str,
        resource: &str,
        outcome: &str,
        details_json: serde_json::Value,
    ) -> CoreResult<AuditRecord> {
        let conn = self.lock()?;
        let prev_hash: String = conn
            .query_row(
                "SELECT record_hash FROM audit_log ORDER BY seq DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("prev audit hash: {e}")))?
            .unwrap_or_else(|| GENESIS_HASH.to_string());

        let id = Uuid::new_v4().to_string();
        let timestamp = Utc::now();
        let ts = timestamp.to_rfc3339();
        let details_s = serde_json::to_string(&details_json)?;
        let payload = format!(
            "{}|{actor}|{action}|{resource}|{outcome}|{details_s}|{ts}",
            case_id.unwrap_or("")
        );
        let record_hash = compute_chain_hash(&prev_hash, &payload);

        conn.execute(
            "INSERT INTO audit_log (id, case_id, actor, action, resource, outcome, details_json, prev_hash, record_hash, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![id, case_id, actor, action, resource, outcome, details_s, prev_hash, record_hash, ts],
        )
        .map_err(|e| CoreError::Internal(format!("insert audit_log: {e}")))?;
        let seq = conn.last_insert_rowid();

        Ok(AuditRecord {
            seq,
            id,
            case_id: case_id.map(ToString::to_string),
            actor: actor.to_string(),
            action: action.to_string(),
            resource: resource.to_string(),
            outcome: outcome.to_string(),
            details_json,
            prev_hash,
            record_hash,
            timestamp,
        })
    }

    pub fn list_audit_records(
        &self,
        case_id: Option<&str>,
        limit: usize,
    ) -> CoreResult<Vec<AuditRecord>> {
        let conn = self.lock()?;
        let lim = limit.clamp(1, 500) as i64;
        let map_row = |row: &rusqlite::Row<'_>| {
            let details_s: String = row.get(6)?;
            let ts: String = row.get(9)?;
            Ok(AuditRecord {
                seq: row.get(0)?,
                id: row.get(1)?,
                case_id: row.get(2)?,
                actor: row.get(3)?,
                action: row.get(4)?,
                resource: row.get(5)?,
                outcome: row.get(7)?,
                details_json: parse_json_col(&details_s, serde_json::json!({})),
                prev_hash: row.get(8)?,
                record_hash: row.get(10)?,
                timestamp: parse_dt(&ts),
            })
        };
        if let Some(cid) = case_id {
            let mut stmt = conn
                .prepare(
                    "SELECT seq, id, case_id, actor, action, resource, details_json, outcome, prev_hash, timestamp, record_hash
                     FROM audit_log WHERE case_id = ?1 ORDER BY seq DESC LIMIT ?2",
                )
                .map_err(|e| CoreError::Internal(format!("prepare audit filtered: {e}")))?;
            let rows = stmt
                .query_map(params![cid, lim], map_row)
                .map_err(|e| CoreError::Internal(format!("query audit filtered: {e}")))?;
            collect_rows(rows)
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT seq, id, case_id, actor, action, resource, details_json, outcome, prev_hash, timestamp, record_hash
                     FROM audit_log ORDER BY seq DESC LIMIT ?1",
                )
                .map_err(|e| CoreError::Internal(format!("prepare audit all: {e}")))?;
            let rows = stmt
                .query_map(params![lim], map_row)
                .map_err(|e| CoreError::Internal(format!("query audit all: {e}")))?;
            collect_rows(rows)
        }
    }

    pub fn insert_finding(&self, finding: &FindingRecord) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO findings (id, case_id, summary, epistemic_status, evidence_ids_json, methodology, created_by, requires_human_review, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                finding.id,
                finding.case_id,
                finding.summary,
                serde_json::to_string(&finding.epistemic_status)?,
                serde_json::to_string(&finding.evidence_ids)?,
                finding.methodology,
                finding.created_by,
                i32::from(finding.requires_human_review),
                finding.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert finding: {e}")))?;
        Ok(())
    }

    pub fn has_evidence_view_receipt(
        &self,
        case_id: &str,
        actor: &str,
        evidence_id: &str,
    ) -> CoreResult<bool> {
        let conn = self.lock()?;
        let found: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM audit_log
                 WHERE case_id = ?1 AND actor = ?2 AND resource = ?3 AND outcome = 'ok'
                   AND action IN ('open_artifact', 'read_evidence', 'preview_evidence')
                   AND COALESCE(json_extract(details_json, '$.qualifyingReceipt'), 0) = 1
                 LIMIT 1",
                params![case_id, actor, evidence_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("has_evidence_view_receipt: {e}")))?;
        Ok(found.is_some())
    }

    pub fn record_human_review_atomic(
        &self,
        finding: &FindingRecord,
        message_id: &str,
        rationale_sha256: &str,
    ) -> CoreResult<AuditRecord> {
        let conn = self.lock()?;
        let tx = rusqlite::Transaction::new_unchecked(&conn, TransactionBehavior::Immediate)
            .map_err(|e| CoreError::Internal(format!("begin review tx: {e}")))?;

        tx.execute(
            "INSERT INTO findings (id, case_id, summary, epistemic_status, evidence_ids_json, methodology, created_by, requires_human_review, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
               summary = excluded.summary,
               epistemic_status = excluded.epistemic_status,
               evidence_ids_json = excluded.evidence_ids_json,
               methodology = excluded.methodology,
               created_by = excluded.created_by,
               requires_human_review = excluded.requires_human_review,
               created_at = excluded.created_at",
            params![
                finding.id,
                finding.case_id,
                finding.summary,
                serde_json::to_string(&finding.epistemic_status)?,
                serde_json::to_string(&finding.evidence_ids)?,
                finding.methodology,
                finding.created_by,
                i32::from(finding.requires_human_review),
                finding.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("upsert review finding: {e}")))?;

        let prev_hash: String = tx
            .query_row(
                "SELECT record_hash FROM audit_log ORDER BY seq DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("prev audit hash tx: {e}")))?
            .unwrap_or_else(|| GENESIS_HASH.to_string());

        let id = Uuid::new_v4().to_string();
        let timestamp = Utc::now();
        let ts = timestamp.to_rfc3339();
        let details_json = serde_json::json!({
            "findingId": finding.id,
            "epistemicStatus": finding.epistemic_status,
            "evidenceIds": finding.evidence_ids,
            "rationaleSha256": rationale_sha256,
        });
        let details_s = serde_json::to_string(&details_json)?;
        let action = "record_human_review";
        let outcome = "ok";
        let payload = format!(
            "{}|{}|{action}|{message_id}|{outcome}|{details_s}|{ts}",
            finding.case_id, finding.created_by
        );
        let record_hash = compute_chain_hash(&prev_hash, &payload);

        tx.execute(
            "INSERT INTO audit_log (id, case_id, actor, action, resource, outcome, details_json, prev_hash, record_hash, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                id,
                Some(&finding.case_id),
                finding.created_by,
                action,
                message_id,
                outcome,
                details_s,
                prev_hash,
                record_hash,
                ts,
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert review audit tx: {e}")))?;
        let seq = tx.last_insert_rowid();
        tx.commit()
            .map_err(|e| CoreError::Internal(format!("commit review tx: {e}")))?;

        Ok(AuditRecord {
            seq,
            id,
            case_id: Some(finding.case_id.clone()),
            actor: finding.created_by.clone(),
            action: action.to_string(),
            resource: message_id.to_string(),
            outcome: outcome.to_string(),
            details_json,
            prev_hash,
            record_hash,
            timestamp,
        })
    }

    pub fn list_findings(&self, case_id: &str) -> CoreResult<Vec<FindingRecord>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, summary, epistemic_status, evidence_ids_json, methodology, created_by, requires_human_review, created_at
                 FROM findings WHERE case_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_findings: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], |row| {
                let status_s: String = row.get(3)?;
                let ids_s: String = row.get(4)?;
                let req_int: i32 = row.get(7)?;
                let created_s: String = row.get(8)?;
                Ok(FindingRecord {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    summary: row.get(2)?,
                    epistemic_status: parse_json_col(&status_s, EpistemicStatus::Inferred),
                    evidence_ids: parse_json_col(&ids_s, Vec::new()),
                    methodology: row.get(5)?,
                    created_by: row.get(6)?,
                    requires_human_review: req_int != 0,
                    created_at: parse_dt(&created_s),
                })
            })
            .map_err(|e| CoreError::Internal(format!("query list_findings: {e}")))?;
        collect_rows(rows)
    }

    pub fn create_conversation(&self, convo: &ConversationRecord) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO conversations (id, case_id, title, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                convo.id,
                convo.case_id,
                convo.title,
                convo.created_at.to_rfc3339(),
                convo.updated_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert conversation: {e}")))?;
        Ok(())
    }

    pub fn list_conversations(&self, case_id: &str) -> CoreResult<Vec<ConversationRecord>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, title, created_at, updated_at
                 FROM conversations WHERE case_id = ?1 ORDER BY updated_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_conversations: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], |row| {
                let c_s: String = row.get(3)?;
                let u_s: String = row.get(4)?;
                Ok(ConversationRecord {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    title: row.get(2)?,
                    created_at: parse_dt(&c_s),
                    updated_at: parse_dt(&u_s),
                })
            })
            .map_err(|e| CoreError::Internal(format!("query list_conversations: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_conversation(&self, conversation_id: &str) -> CoreResult<ConversationRecord> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, case_id, title, created_at, updated_at
             FROM conversations WHERE id = ?1",
            params![conversation_id],
            |row| {
                let c_s: String = row.get(3)?;
                let u_s: String = row.get(4)?;
                Ok(ConversationRecord {
                    id: row.get(0)?,
                    case_id: row.get(1)?,
                    title: row.get(2)?,
                    created_at: parse_dt(&c_s),
                    updated_at: parse_dt(&u_s),
                })
            },
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_conversation: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("conversation '{conversation_id}' not found")))
    }

    pub fn append_message(&self, msg: &ChatMessage) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO messages (id, conversation_id, role, content, steps_json, citations_json, epistemic_status, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                msg.id,
                msg.conversation_id,
                msg.role,
                msg.content,
                serde_json::to_string(&msg.steps)?,
                serde_json::to_string(&msg.citations)?,
                msg.epistemic_status.map(|s| serde_json::to_string(&s)).transpose()?,
                msg.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("insert message: {e}")))?;
        conn.execute(
            "UPDATE conversations SET updated_at = ?1 WHERE id = ?2",
            params![msg.created_at.to_rfc3339(), msg.conversation_id],
        )
        .map_err(|e| CoreError::Internal(format!("touch conversation: {e}")))?;
        Ok(())
    }

    pub fn get_message(&self, message_id: &str) -> CoreResult<ChatMessage> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, conversation_id, role, content, steps_json, citations_json, epistemic_status, created_at
             FROM messages WHERE id = ?1",
            params![message_id],
            map_message_row,
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_message: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("message '{message_id}' not found")))
    }

    pub fn list_messages(&self, conversation_id: &str) -> CoreResult<Vec<ChatMessage>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, conversation_id, role, content, steps_json, citations_json, epistemic_status, created_at
                 FROM messages WHERE conversation_id = ?1 ORDER BY created_at ASC, rowid ASC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_messages: {e}")))?;
        let rows = stmt
            .query_map(params![conversation_id], map_message_row)
            .map_err(|e| CoreError::Internal(format!("query list_messages: {e}")))?;
        collect_rows(rows)
    }

    pub fn upsert_workspace_artifact(&self, artifact: &WorkspaceArtifact) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO workspace_artifacts (id, case_id, kind, title, evidence_id, payload_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               payload_json = excluded.payload_json,
               updated_at = excluded.updated_at",
            params![
                artifact.id,
                artifact.case_id,
                serde_json::to_string(&artifact.kind)?,
                artifact.title,
                artifact.evidence_id,
                serde_json::to_string(&artifact.payload_json)?,
                artifact.created_at.to_rfc3339(),
                artifact.updated_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("upsert artifact: {e}")))?;
        Ok(())
    }

    pub fn list_workspace_artifacts(&self, case_id: &str) -> CoreResult<Vec<WorkspaceArtifact>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, case_id, kind, title, evidence_id, payload_json, created_at, updated_at
                 FROM workspace_artifacts WHERE case_id = ?1 ORDER BY updated_at DESC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_artifacts: {e}")))?;
        let rows = stmt
            .query_map(params![case_id], map_artifact_row)
            .map_err(|e| CoreError::Internal(format!("query list_artifacts: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_workspace_artifact(&self, artifact_id: &str) -> CoreResult<WorkspaceArtifact> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, case_id, kind, title, evidence_id, payload_json, created_at, updated_at
             FROM workspace_artifacts WHERE id = ?1",
            params![artifact_id],
            map_artifact_row,
        )
        .optional()
        .map_err(|e| CoreError::Internal(format!("get_workspace_artifact: {e}")))?
        .ok_or_else(|| CoreError::NotFound(format!("artifact '{artifact_id}' not found")))
    }

    pub fn save_artifact_annotation(&self, ann: &ArtifactAnnotation) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO artifact_annotations (id, artifact_id, case_id, author, note, bounds_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                ann.id,
                ann.artifact_id,
                ann.case_id,
                ann.author,
                ann.note,
                ann.bounds.map(|b| serde_json::to_string(&b)).transpose()?,
                ann.created_at.to_rfc3339(),
            ],
        )
        .map_err(|e| CoreError::Internal(format!("save annotation: {e}")))?;
        Ok(())
    }

    pub fn list_artifact_annotations(
        &self,
        artifact_id: &str,
    ) -> CoreResult<Vec<ArtifactAnnotation>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, artifact_id, case_id, author, note, bounds_json, created_at
                 FROM artifact_annotations WHERE artifact_id = ?1 ORDER BY created_at ASC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare list_annotations: {e}")))?;
        let rows = stmt
            .query_map(params![artifact_id], |row| {
                let bounds_s: Option<String> = row.get(5)?;
                let c_s: String = row.get(6)?;
                Ok(ArtifactAnnotation {
                    id: row.get(0)?,
                    artifact_id: row.get(1)?,
                    case_id: row.get(2)?,
                    author: row.get(3)?,
                    note: row.get(4)?,
                    bounds: bounds_s
                        .as_deref()
                        .and_then(|s| serde_json::from_str(s).ok()),
                    created_at: parse_dt(&c_s),
                })
            })
            .map_err(|e| CoreError::Internal(format!("query list_annotations: {e}")))?;
        collect_rows(rows)
    }

    pub fn get_provider_config(&self) -> CoreResult<AiProviderConfig> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = 'ai_provider_config'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("get provider config: {e}")))?;
        Ok(raw
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default())
    }

    pub fn save_provider_config(&self, cfg: &AiProviderConfig) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('ai_provider_config', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![serde_json::to_string(cfg)?, Utc::now().to_rfc3339()],
        )
        .map_err(|e| CoreError::Internal(format!("save provider config: {e}")))?;
        Ok(())
    }

    pub fn get_treg_config(&self) -> CoreResult<TregConnectorConfig> {
        let conn = self.lock()?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = 'treg_connector_config'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| CoreError::Internal(format!("get treg config: {e}")))?;
        let mut cfg = raw
            .and_then(|s| serde_json::from_str::<TregConnectorConfig>(&s).ok())
            .unwrap_or_default();
        cfg.has_token = false;
        Ok(cfg)
    }

    pub fn save_treg_config(&self, cfg: &TregConnectorConfig) -> CoreResult<()> {
        let mut persisted = cfg.clone();
        persisted.has_token = false;
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('treg_connector_config', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![serde_json::to_string(&persisted)?, Utc::now().to_rfc3339()],
        )
        .map_err(|e| CoreError::Internal(format!("save treg config: {e}")))?;
        Ok(())
    }

    pub fn verify_audit_chain(&self) -> CoreResult<ChainVerificationResult> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT seq, case_id, actor, action, resource, outcome, details_json, prev_hash, record_hash, timestamp
                 FROM audit_log ORDER BY seq ASC",
            )
            .map_err(|e| CoreError::Internal(format!("prepare verify_audit_chain: {e}")))?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, String>(9)?,
                ))
            })
            .map_err(|e| CoreError::Internal(format!("query verify_audit_chain: {e}")))?;
        let raw_events = collect_rows(rows)?;
        let mut expected_prev = GENESIS_HASH.to_string();
        for (
            seq,
            case_id,
            actor,
            action,
            resource,
            outcome,
            details_s,
            prev_hash,
            record_hash,
            ts,
        ) in &raw_events
        {
            if prev_hash != &expected_prev {
                return Ok(ChainVerificationResult {
                    valid: false,
                    event_count: raw_events.len(),
                    broken_at_seq: Some(*seq),
                    detail: format!("Audit prev_hash mismatch at seq {seq}"),
                });
            }
            let payload = format!(
                "{}|{actor}|{action}|{resource}|{outcome}|{details_s}|{ts}",
                case_id.as_deref().unwrap_or("")
            );
            let recomputed = compute_chain_hash(prev_hash, &payload);
            if &recomputed != record_hash {
                return Ok(ChainVerificationResult {
                    valid: false,
                    event_count: raw_events.len(),
                    broken_at_seq: Some(*seq),
                    detail: format!("Audit record_hash mismatch at seq {seq} — tampering detected"),
                });
            }
            expected_prev = record_hash.clone();
        }
        Ok(ChainVerificationResult {
            valid: true,
            event_count: raw_events.len(),
            broken_at_seq: None,
            detail: format!("Verified {} hash-chained audit records", raw_events.len()),
        })
    }

    pub fn export_custody_manifest(&self, case_id: &str) -> CoreResult<CustodyManifest> {
        let case = self.get_case(case_id)?;
        let evidence = self.list_evidence(case_id)?;
        let derived_artifacts = self.list_derived_artifacts(case_id)?;
        let custody_events = self.list_custody_events(case_id, None)?;
        let chain_verification = self.verify_custody_chain(case_id)?;
        let findings = self.list_findings(case_id)?;
        let audit_chain_verification = self.verify_audit_chain()?;

        let mut sorted_evidence: Vec<&EvidenceItem> = evidence.iter().collect();
        sorted_evidence.sort_by(|a, b| a.id.cmp(&b.id));
        let evidence_leaf_strings: Vec<String> = sorted_evidence
            .iter()
            .map(|ev| format!("{}|{}|{}", ev.id, ev.blake3_hex, ev.sha256_hex))
            .collect();
        let evidence_leaves: Vec<&[u8]> =
            evidence_leaf_strings.iter().map(String::as_bytes).collect();
        let evidence_merkle_root_sha256 = compute_merkle_root_sha256(&evidence_leaves);

        let custody_leaves: Vec<&[u8]> = custody_events
            .iter()
            .map(|ev| ev.event_hash.as_bytes())
            .collect();
        let custody_merkle_root_sha256 = compute_merkle_root_sha256(&custody_leaves);

        let fre_902_certification = Fre902CertificationSummary {
            rule_basis: "FRE 902(13)/(14)".to_string(),
            hash_algorithms: vec!["BLAKE3-256".to_string(), "SHA-256".to_string()],
            merkle_algorithm: "RFC 9162 SHA-256 MTH".to_string(),
            tool_name: "investigate-desktop".to_string(),
            tool_version: env!("CARGO_PKG_VERSION").to_string(),
            evidence_count: evidence.len(),
            custody_event_count: custody_events.len(),
            custody_chain_valid: chain_verification.valid,
            audit_chain_valid: audit_chain_verification.valid,
            is_synthetic_demo: case.is_synthetic_demo,
        };

        Ok(CustodyManifest {
            case,
            exported_at: Utc::now(),
            evidence,
            derived_artifacts,
            custody_events,
            chain_verification,
            findings,
            audit_chain_verification: Some(audit_chain_verification),
            evidence_merkle_root_sha256,
            custody_merkle_root_sha256,
            fre_902_certification,
        })
    }

    /// Export a deterministic CASE/UCO JSON-LD graph including RFC 9162 Merkle roots,
    /// FRE 902(13)/(14) certification metadata, custody actions, and adjudicated findings.
    pub fn export_case_uco_jsonld(&self, case_id: &str) -> CoreResult<serde_json::Value> {
        let manifest = self.export_custody_manifest(case_id)?;
        let mut graph = Vec::with_capacity(
            1 + manifest.evidence.len() + manifest.custody_events.len() + manifest.findings.len(),
        );

        graph.push(serde_json::json!({
            "@id": format!("urn:investigate:case:{}", manifest.case.id),
            "@type": "case-investigation:Investigation",
            "uco-core:name": manifest.case.title,
            "uco-core:description": manifest.case.description,
            "case-investigation:caseNumber": manifest.case.number,
            "case-investigation:exportedAt": manifest.exported_at.to_rfc3339(),
            "case-investigation:evidenceMerkleRootSha256": manifest.evidence_merkle_root_sha256,
            "case-investigation:custodyMerkleRootSha256": manifest.custody_merkle_root_sha256,
            "case-investigation:custodyChainValid": manifest.chain_verification.valid,
            "case-investigation:auditChainValid": manifest
                .audit_chain_verification
                .as_ref()
                .is_some_and(|v| v.valid),
            "case-investigation:fre902Certification": manifest.fre_902_certification,
            "uco-core:object": manifest
                .evidence
                .iter()
                .map(|ev| serde_json::json!({ "@id": format!("urn:investigate:evidence:{}", ev.id) }))
                .collect::<Vec<_>>(),
        }));

        for ev in &manifest.evidence {
            graph.push(serde_json::json!({
                "@id": format!("urn:investigate:evidence:{}", ev.id),
                "@type": "uco-observable:File",
                "uco-core:name": ev.original_filename,
                "uco-observable:mimeType": ev.mime_type,
                "uco-observable:sizeInBytes": ev.byte_size,
                "uco-core:createdTime": ev.collected_at.to_rfc3339(),
                "uco-core:hasFacet": [
                    {
                        "@type": "uco-observable:ContentDataFacet",
                        "uco-observable:hash": [
                            {
                                "@type": "uco-types:Hash",
                                "uco-types:hashMethod": "SHA256",
                                "uco-types:hashValue": {
                                    "@type": "xsd:hexBinary",
                                    "@value": ev.sha256_hex
                                }
                            },
                            {
                                "@type": "uco-types:Hash",
                                "uco-types:hashMethod": "BLAKE3",
                                "uco-types:hashValue": {
                                    "@type": "xsd:hexBinary",
                                    "@value": ev.blake3_hex
                                }
                            }
                        ]
                    }
                ]
            }));
        }

        for event in &manifest.custody_events {
            graph.push(serde_json::json!({
                "@id": format!("urn:investigate:custody:{}", event.id),
                "@type": "case-investigation:InvestigativeAction",
                "uco-core:name": event.action,
                "uco-action:performer": event.actor,
                "uco-core:description": event.notes,
                "uco-action:startTime": event.timestamp.to_rfc3339(),
                "uco-action:object": [{ "@id": format!("urn:investigate:evidence:{}", event.evidence_id) }],
                "case-investigation:prevEventHash": event.prev_event_hash,
                "case-investigation:eventHash": event.event_hash,
            }));
        }

        for finding in &manifest.findings {
            graph.push(serde_json::json!({
                "@id": format!("urn:investigate:finding:{}", finding.id),
                "@type": "uco-core:Annotation",
                "uco-core:description": finding.summary,
                "uco-core:createdBy": finding.created_by,
                "uco-core:createdTime": finding.created_at.to_rfc3339(),
                "case-investigation:methodology": finding.methodology,
                "case-investigation:epistemicStatus": finding.epistemic_status,
                "case-investigation:requiresHumanReview": finding.requires_human_review,
                "uco-core:object": finding
                    .evidence_ids
                    .iter()
                    .map(|id| serde_json::json!({ "@id": format!("urn:investigate:evidence:{id}") }))
                    .collect::<Vec<_>>(),
            }));
        }

        Ok(serde_json::json!({
            "@context": {
                "case-investigation": "https://ontology.caseontology.org/case/investigation/",
                "uco-core": "https://ontology.unifiedcyberontology.org/uco/core/",
                "uco-observable": "https://ontology.unifiedcyberontology.org/uco/observable/",
                "uco-action": "https://ontology.unifiedcyberontology.org/uco/action/",
                "uco-types": "https://ontology.unifiedcyberontology.org/uco/types/",
                "xsd": "http://www.w3.org/2001/XMLSchema#"
            },
            "@graph": graph
        }))
    }

    /// Test/audit helper used solely in unit tests to simulate DB tampering.
    #[cfg(test)]
    pub(crate) fn tamper_custody_note_for_test(&self, seq: i64, new_note: &str) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE chain_of_custody SET notes = ?1 WHERE seq = ?2",
            params![new_note, seq],
        )
        .map_err(|e| CoreError::Internal(format!("tamper test: {e}")))?;
        Ok(())
    }

    /// Test/audit helper used solely in unit tests to simulate audit-log tampering.
    #[cfg(test)]
    pub(crate) fn tamper_audit_action_for_test(
        &self,
        seq: i64,
        new_action: &str,
    ) -> CoreResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE audit_log SET action = ?1 WHERE seq = ?2",
            params![new_action, seq],
        )
        .map_err(|e| CoreError::Internal(format!("tamper audit test: {e}")))?;
        Ok(())
    }
}

fn map_message_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChatMessage> {
    let steps_s: String = row.get(4)?;
    let cites_s: String = row.get(5)?;
    let ep_s: Option<String> = row.get(6)?;
    let c_s: String = row.get(7)?;
    Ok(ChatMessage {
        id: row.get(0)?,
        conversation_id: row.get(1)?,
        role: row.get(2)?,
        content: row.get(3)?,
        steps: parse_json_col::<Vec<ExecutionStep>>(&steps_s, Vec::new()),
        citations: parse_json_col::<Vec<String>>(&cites_s, Vec::new()),
        epistemic_status: ep_s
            .as_deref()
            .and_then(|s| serde_json::from_str::<EpistemicStatus>(s).ok()),
        created_at: parse_dt(&c_s),
    })
}

fn map_derived_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<DerivedArtifact> {
    let recipe_s: String = row.get(8)?;
    let created_s: String = row.get(12)?;
    Ok(DerivedArtifact {
        id: row.get(0)?,
        case_id: row.get(1)?,
        source_evidence_id: row.get(2)?,
        kind: row.get(3)?,
        label: row.get(4)?,
        vault_rel_path: row.get(5)?,
        blake3_hex: row.get(6)?,
        sha256_hex: row.get(7)?,
        recipe_json: parse_json_col(&recipe_s, serde_json::json!({})),
        tool_name: row.get(9)?,
        tool_version: row.get(10)?,
        created_by: row.get(11)?,
        created_at: parse_dt(&created_s),
    })
}

fn map_artifact_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<WorkspaceArtifact> {
    let kind_s: String = row.get(2)?;
    let payload_s: String = row.get(5)?;
    let c_s: String = row.get(6)?;
    let u_s: String = row.get(7)?;
    Ok(WorkspaceArtifact {
        id: row.get(0)?,
        case_id: row.get(1)?,
        kind: parse_json_col(&kind_s, ArtifactKind::OcrInspector),
        title: row.get(3)?,
        evidence_id: row.get(4)?,
        payload_json: parse_json_col(&payload_s, serde_json::json!({})),
        created_at: parse_dt(&c_s),
        updated_at: parse_dt(&u_s),
    })
}

fn map_case_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CaseRecord> {
    let status_s: String = row.get(5)?;
    let sens_s: String = row.get(6)?;
    let synth: i32 = row.get(8)?;
    let created_s: String = row.get(10)?;
    let updated_s: String = row.get(11)?;
    Ok(CaseRecord {
        id: row.get(0)?,
        number: row.get(1)?,
        title: row.get(2)?,
        description: row.get(3)?,
        case_type: row.get(4)?,
        status: parse_json_col(&status_s, CaseStatus::Open),
        sensitivity: parse_json_col(&sens_s, SensitivityLevel::Confidential),
        authorization_scope: row.get(7)?,
        is_synthetic_demo: synth != 0,
        lead_investigator: row.get(9)?,
        created_at: parse_dt(&created_s),
        updated_at: parse_dt(&updated_s),
    })
}

fn map_evidence_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EvidenceItem> {
    let byte_size_i64: i64 = row.get(4)?;
    let kind_s: String = row.get(8)?;
    let sens_s: String = row.get(9)?;
    let custody_s: String = row.get(10)?;
    let collected_s: String = row.get(11)?;
    let meta_s: String = row.get(14)?;
    let ocr_s: String = row.get(16)?;
    let synth: i32 = row.get(17)?;
    let created_s: String = row.get(18)?;
    Ok(EvidenceItem {
        id: row.get(0)?,
        case_id: row.get(1)?,
        original_filename: row.get(2)?,
        mime_type: row.get(3)?,
        byte_size: u64::try_from(byte_size_i64).unwrap_or(0),
        blake3_hex: row.get(5)?,
        sha256_hex: row.get(6)?,
        vault_rel_path: row.get(7)?,
        media_kind: parse_json_col(&kind_s, MediaKind::Binary),
        sensitivity: parse_json_col(&sens_s, SensitivityLevel::Confidential),
        custody_state: parse_json_col(&custody_s, CustodyState::Sealed),
        collected_at: parse_dt(&collected_s),
        collected_by: row.get(12)?,
        source_attribution: row.get(13)?,
        metadata_json: parse_json_col(&meta_s, serde_json::json!({})),
        perceptual_hash: row.get(15)?,
        ocr_status: parse_json_col(&ocr_s, OcrStatus::NotRun),
        is_synthetic_demo: synth != 0,
        created_at: parse_dt(&created_s),
    })
}

fn parse_json_col<T: serde::de::DeserializeOwned>(raw: &str, fallback: T) -> T {
    serde_json::from_str(raw).unwrap_or(fallback)
}

fn parse_dt(raw: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now())
}

fn collect_rows<T>(
    rows: rusqlite::MappedRows<'_, impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>>,
) -> CoreResult<Vec<T>> {
    let mut out = Vec::new();
    for item in rows {
        out.push(item.map_err(|e| CoreError::Internal(format!("row decode: {e}")))?);
    }
    Ok(out)
}

const SCHEMA_SQL: &str = "
CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY,
    number TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    case_type TEXT NOT NULL,
    status TEXT NOT NULL,
    sensitivity TEXT NOT NULL,
    authorization_scope TEXT NOT NULL,
    is_synthetic_demo INTEGER NOT NULL DEFAULT 0,
    lead_investigator TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    role_label TEXT NOT NULL,
    notes TEXT NOT NULL,
    verification_status TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subjects_case ON subjects(case_id);

CREATE TABLE IF NOT EXISTS evidence_items (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    original_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    blake3_hex TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    vault_rel_path TEXT NOT NULL,
    media_kind TEXT NOT NULL,
    sensitivity TEXT NOT NULL,
    custody_state TEXT NOT NULL,
    collected_at TEXT NOT NULL,
    collected_by TEXT NOT NULL,
    source_attribution TEXT NOT NULL,
    metadata_json TEXT NOT NULL,
    perceptual_hash TEXT,
    ocr_status TEXT NOT NULL,
    is_synthetic_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_case ON evidence_items(case_id);
CREATE INDEX IF NOT EXISTS idx_evidence_b3 ON evidence_items(blake3_hex);

CREATE TABLE IF NOT EXISTS derived_artifacts (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    source_evidence_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    vault_rel_path TEXT NOT NULL,
    blake3_hex TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    recipe_json TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    tool_version TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_derived_case ON derived_artifacts(case_id);

CREATE TABLE IF NOT EXISTS ocr_results (
    evidence_id TEXT PRIMARY KEY REFERENCES evidence_items(id) ON DELETE CASCADE,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    engine TEXT NOT NULL,
    total_duration_ms INTEGER NOT NULL,
    page_count INTEGER NOT NULL,
    word_count INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chain_of_custody (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    evidence_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    notes TEXT NOT NULL,
    prev_event_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custody_case ON chain_of_custody(case_id, seq);

CREATE TABLE IF NOT EXISTS audit_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    case_id TEXT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    outcome TEXT NOT NULL,
    details_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    record_hash TEXT NOT NULL,
    timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS findings (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    epistemic_status TEXT NOT NULL,
    evidence_ids_json TEXT NOT NULL,
    methodology TEXT NOT NULL,
    created_by TEXT NOT NULL,
    requires_human_review INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_findings_case ON findings(case_id);

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    citations_json TEXT NOT NULL,
    epistemic_status TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_convo ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS workspace_artifacts (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    evidence_id TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artifact_annotations (
    id TEXT PRIMARY KEY,
    artifact_id TEXT NOT NULL REFERENCES workspace_artifacts(id) ON DELETE CASCADE,
    case_id TEXT NOT NULL,
    author TEXT NOT NULL,
    note TEXT NOT NULL,
    bounds_json TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
";

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod treg_config_tests {
    use super::*;

    #[test]
    fn treg_config_round_trips_without_persisting_token_flag() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("test.sqlite")).unwrap();
        let cfg = TregConnectorConfig {
            enabled: true,
            base_url: "https://treg.to".to_string(),
            max_cost_usd: 0.02,
            allow_external_for_non_restricted: true,
            has_token: true,
        };
        db.save_treg_config(&cfg).unwrap();
        let loaded = db.get_treg_config().unwrap();
        assert!(loaded.enabled);
        assert_eq!(loaded.base_url, "https://treg.to");
        assert!((loaded.max_cost_usd - 0.02).abs() < f64::EPSILON);
        assert!(loaded.allow_external_for_non_restricted);
        assert!(!loaded.has_token);
    }
}
