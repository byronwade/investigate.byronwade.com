use std::path::Path;
use std::sync::atomic::Ordering;
use std::time::Instant;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::Utc;
use investigate_core::{
    authorize_biometric_review, authorize_case_access, calibrate_timestamp,
    cluster_correlation_safe, dual_hash_bytes, evaluate_ach_matrix, evaluate_interval_alibi,
    score_entity_pair, validate_human_review_gate, AchEvidenceItem, AchMatrixResult,
    AiProviderConfig, AlibiEvaluation, ArtifactAnnotation, ArtifactKind, AuditRecord,
    CandidateLink, CaseRecord, CaseStatus, ChainOfCustodyEvent, ChatMessage, ConversationRecord,
    CustodyState, DerivedArtifact, EntityMention, EpistemicStatus, EvidenceItem, FindingRecord,
    HumanReviewRequest, LinkageCluster, MediaKind, NormRect, OcrDocumentResult, OcrStatus,
    ProgressEvent, SensitivityLevel, SubjectRecord, TregConnectorConfig, UncertainTimestamp,
    WorkspaceArtifact,
};
use investigate_harness::{
    HarnessRunResponse, HarnessTurnRequest, TregResearchInput, TregResearchOutcome,
};
use investigate_media::{
    apply_enhancement_recipe, detect_media_tools, dhash_hamming_distance, extract_document,
    inspect_image, probe_media, EnhancementRecipe, ImageInspection, MediaProbeResult,
    MediaToolAvailability,
};
use investigate_ocr::{OcrBenchmarkResult, OcrEngineStatus};
use investigate_storage::{
    ChainVerificationResult, CustodyManifest, IntegrityCheckItem, SearchAuthFilter, SearchResponse,
};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;
use uuid::Uuid;

use crate::state::AppState;

fn map_err<E: std::fmt::Display>(err: E) -> String {
    err.to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStatusResponse {
    pub runtime: String,
    pub os: String,
    pub cpu_threads: usize,
    pub data_dir: String,
    pub vault_root: String,
    pub ocr_engines: Vec<OcrEngineStatus>,
    pub media_tools: MediaToolAvailability,
    pub provider_config: AiProviderConfig,
    pub treg_config: TregConnectorConfig,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceDetailResponse {
    pub item: EvidenceItem,
    pub ocr_result: Option<OcrDocumentResult>,
    pub derived_artifacts: Vec<DerivedArtifact>,
    pub custody_events: Vec<ChainOfCustodyEvent>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityReportResponse {
    pub case_id: String,
    pub checked_at: String,
    pub total_files: usize,
    pub verified_files: usize,
    pub checks: Vec<IntegrityCheckItem>,
    pub chain_verification: ChainVerificationResult,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NearDuplicatePair {
    pub evidence_a_id: String,
    pub evidence_a_name: String,
    pub evidence_b_id: String,
    pub evidence_b_name: String,
    pub hamming_distance: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCaseInput {
    pub number: String,
    pub title: String,
    pub description: String,
    pub case_type: String,
    pub sensitivity: SensitivityLevel,
    pub authorization_scope: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSubjectInput {
    pub case_id: String,
    pub display_name: String,
    pub role_label: String,
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderConfigUpdate {
    pub provider_kind: investigate_core::AiProviderKind,
    pub base_url: String,
    pub model: String,
    pub allow_external_for_non_restricted: bool,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TregConfigUpdate {
    pub enabled: bool,
    pub base_url: String,
    pub max_cost_usd: f64,
    pub allow_external_for_non_restricted: bool,
    pub token: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TregResearchRunResponse {
    pub outcome: TregResearchOutcome,
    pub artifact: WorkspaceArtifact,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationInput {
    pub artifact_id: String,
    pub case_id: String,
    pub note: String,
    pub bounds: Option<NormRect>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityResolutionReport {
    pub links: Vec<CandidateLink>,
    pub clusters: Vec<LinkageCluster>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HumanReviewInput {
    pub case_id: String,
    pub message_id: String,
    pub required_evidence_ids: Vec<String>,
    pub viewed_evidence_ids: Vec<String>,
    pub rationale: String,
    pub epistemic_status: EpistemicStatus,
}

#[tauri::command]
pub fn get_system_status(state: State<'_, AppState>) -> Result<SystemStatusResponse, String> {
    let cpu_threads = std::thread::available_parallelism()
        .map(std::num::NonZeroUsize::get)
        .unwrap_or(1);
    let provider_config = state
        .provider_config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "provider config lock poisoned".to_string())?;
    let treg_config = state
        .treg_config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "treg config lock poisoned".to_string())?;
    Ok(SystemStatusResponse {
        runtime: "tauri-rust-native".to_string(),
        os: std::env::consts::OS.to_string(),
        cpu_threads,
        data_dir: state.data_dir.display().to_string(),
        vault_root: state.storage.vault.root().display().to_string(),
        ocr_engines: state.ocr_router.engine_statuses(),
        media_tools: detect_media_tools(),
        provider_config,
        treg_config,
    })
}

#[tauri::command]
pub async fn run_ocr_benchmark(
    state: State<'_, AppState>,
    page_count: Option<u32>,
) -> Result<OcrBenchmarkResult, String> {
    let router = state.ocr_router.clone();
    let count = page_count.unwrap_or(6);
    tokio::task::spawn_blocking(move || router.run_benchmark(count))
        .await
        .map_err(map_err)?
        .map_err(map_err)
}

#[tauri::command]
pub fn update_provider_config(
    state: State<'_, AppState>,
    input: ProviderConfigUpdate,
) -> Result<AiProviderConfig, String> {
    let mut key_guard = state
        .api_key
        .lock()
        .map_err(|_| "api key lock poisoned".to_string())?;
    if let Some(ref k) = input.api_key {
        let trimmed = k.trim();
        if trimmed.is_empty() {
            *key_guard = None;
        } else {
            *key_guard = Some(trimmed.to_string());
        }
    }
    let cfg = AiProviderConfig {
        provider_kind: input.provider_kind,
        base_url: input.base_url.trim().to_string(),
        model: input.model.trim().to_string(),
        allow_external_for_non_restricted: input.allow_external_for_non_restricted,
        has_api_key: key_guard.is_some(),
    };
    state
        .storage
        .db
        .save_provider_config(&cfg)
        .map_err(map_err)?;
    let mut cfg_guard = state
        .provider_config
        .lock()
        .map_err(|_| "provider config lock poisoned".to_string())?;
    *cfg_guard = cfg.clone();
    drop(cfg_guard);
    state.bump_policy_epoch_synchronized()?;
    Ok(cfg)
}

#[tauri::command]
pub fn update_treg_config(
    state: State<'_, AppState>,
    input: TregConfigUpdate,
) -> Result<TregConnectorConfig, String> {
    let mut tok_guard = state
        .treg_token
        .lock()
        .map_err(|_| "treg token lock poisoned".to_string())?;
    if let Some(ref raw) = input.token {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            *tok_guard = None;
        } else {
            *tok_guard = Some(trimmed.to_string());
        }
    }
    let validated_base =
        investigate_harness::validate_treg_transport(&input.base_url, tok_guard.as_deref())?;
    let cfg = TregConnectorConfig {
        enabled: input.enabled,
        base_url: validated_base,
        max_cost_usd: input.max_cost_usd.clamp(0.0, 1.0),
        allow_external_for_non_restricted: input.allow_external_for_non_restricted,
        has_token: tok_guard.is_some(),
    };
    state.storage.db.save_treg_config(&cfg).map_err(map_err)?;
    let mut cfg_guard = state
        .treg_config
        .lock()
        .map_err(|_| "treg config lock poisoned".to_string())?;
    *cfg_guard = cfg.clone();
    drop(cfg_guard);
    drop(tok_guard);
    state.bump_policy_epoch_synchronized()?;
    Ok(cfg)
}

#[tauri::command]
pub async fn run_treg_research(
    state: State<'_, AppState>,
    case_id: String,
    input: TregResearchInput,
) -> Result<TregResearchRunResponse, String> {
    let ctx = state.current_auth()?;
    let treg_cfg = state
        .treg_config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "treg config lock poisoned".to_string())?;
    let treg_tok = state
        .treg_token
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "treg token lock poisoned".to_string())?;
    let (outcome, artifact) = state
        .orchestrator
        .run_external_research(&ctx, &case_id, &input, &treg_cfg, treg_tok.as_deref())
        .await
        .map_err(map_err)?;
    Ok(TregResearchRunResponse { outcome, artifact })
}

#[tauri::command]
pub fn list_cases(state: State<'_, AppState>) -> Result<Vec<CaseRecord>, String> {
    let ctx = state.current_auth()?;
    let cases = state.storage.db.list_cases().map_err(map_err)?;
    Ok(cases
        .into_iter()
        .filter(|c| ctx.authorized_case_ids.contains(&c.id))
        .collect())
}

#[tauri::command]
pub fn create_case(
    state: State<'_, AppState>,
    input: CreateCaseInput,
) -> Result<CaseRecord, String> {
    if input.title.trim().is_empty() {
        return Err("case title is required".to_string());
    }
    let ctx = state.current_auth()?;
    let now = Utc::now();
    let case = CaseRecord {
        id: format!("case-{}", Uuid::new_v4().simple()),
        number: if input.number.trim().is_empty() {
            format!("INV-{}", now.format("%Y%m%d"))
        } else {
            input.number.trim().to_string()
        },
        title: input.title.trim().to_string(),
        description: input.description.trim().to_string(),
        case_type: if input.case_type.trim().is_empty() {
            "General Investigation".to_string()
        } else {
            input.case_type.trim().to_string()
        },
        status: CaseStatus::Open,
        sensitivity: input.sensitivity,
        authorization_scope: if input.authorization_scope.trim().is_empty() {
            "Local authorized case file".to_string()
        } else {
            input.authorization_scope.trim().to_string()
        },
        is_synthetic_demo: false,
        lead_investigator: ctx.actor_id.clone(),
        created_at: now,
        updated_at: now,
    };
    state.storage.db.create_case(&case).map_err(map_err)?;
    state.grant_case_access(&case.id)?;
    let _ = state.storage.db.append_audit_record(
        Some(&case.id),
        &ctx.actor_id,
        "create_case",
        &case.id,
        "ok",
        serde_json::json!({ "number": case.number, "sensitivity": case.sensitivity }),
    );
    Ok(case)
}

#[tauri::command]
pub fn list_subjects(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<Vec<SubjectRecord>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_subjects").map_err(map_err)?;
    state.storage.db.list_subjects(&case_id).map_err(map_err)
}

#[tauri::command]
pub fn create_subject(
    state: State<'_, AppState>,
    input: CreateSubjectInput,
) -> Result<SubjectRecord, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &input.case_id, "create_subject").map_err(map_err)?;
    let subject = SubjectRecord {
        id: Uuid::new_v4().to_string(),
        case_id: input.case_id,
        display_name: input.display_name.trim().to_string(),
        role_label: input.role_label.trim().to_string(),
        notes: input.notes.trim().to_string(),
        verification_status: EpistemicStatus::Reported,
        created_at: Utc::now(),
    };
    state.storage.db.create_subject(&subject).map_err(map_err)?;
    Ok(subject)
}

fn has_visible_text(s: &str) -> bool {
    s.chars().any(|c| {
        !c.is_whitespace()
            && !matches!(
                c,
                '\u{FEFF}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{2060}' | '\u{00AD}'
            )
            && !c.is_control()
    })
}

fn ocr_has_meaningful_content(
    ocr: Option<&OcrDocumentResult>,
    metadata: &serde_json::Value,
) -> bool {
    let has_ocr_text = ocr.is_some_and(|o| {
        o.pages.iter().any(|p| {
            has_visible_text(&p.full_text) || p.lines.iter().any(|l| has_visible_text(&l.text))
        })
    });
    let has_tables = metadata
        .get("tables")
        .and_then(serde_json::Value::as_array)
        .is_some_and(|arr| {
            arr.iter().any(|tbl| {
                let headers_ok = tbl
                    .get("headers")
                    .and_then(serde_json::Value::as_array)
                    .is_some_and(|hs| hs.iter().any(|v| v.as_str().is_some_and(has_visible_text)));
                let rows_ok = tbl
                    .get("rows")
                    .and_then(serde_json::Value::as_array)
                    .is_some_and(|rs| {
                        rs.iter().any(|row| {
                            row.as_array().is_some_and(|cells| {
                                cells
                                    .iter()
                                    .any(|v| v.as_str().is_some_and(has_visible_text))
                            })
                        })
                    });
                headers_ok || rows_ok
            })
        });
    has_ocr_text || has_tables
}

fn redact_biometric_search_artifact(
    mut art: WorkspaceArtifact,
    bio_ids: &std::collections::BTreeSet<String>,
    biometric_authorized: bool,
) -> WorkspaceArtifact {
    if !biometric_authorized && art.kind == ArtifactKind::SearchResults {
        if let Some(obj) = art.payload_json.as_object_mut() {
            let biometric_context = obj
                .get("biometricContext")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false);
            let mut removed = 0_usize;
            if let Some(hits) = obj
                .get_mut("hits")
                .and_then(serde_json::Value::as_array_mut)
            {
                let before = hits.len();
                hits.retain(|hit| {
                    hit.get("evidenceId")
                        .and_then(serde_json::Value::as_str)
                        .is_none_or(|id| !bio_ids.contains(id))
                });
                removed = before.saturating_sub(hits.len());
                if removed > 0 {
                    let prev_total = obj
                        .get("totalHits")
                        .and_then(serde_json::Value::as_u64)
                        .unwrap_or(before as u64);
                    let next_total = prev_total.saturating_sub(removed as u64);
                    obj.insert("totalHits".to_string(), serde_json::json!(next_total));
                    obj.insert(
                        "redactedBiometricHits".to_string(),
                        serde_json::json!(removed),
                    );
                    let partial = if obj
                        .get("denseTruncated")
                        .and_then(serde_json::Value::as_bool)
                        .unwrap_or(false)
                    {
                        " (partial)"
                    } else {
                        ""
                    };
                    art.title = format!("Search · {next_total} hits{partial}");
                }
            }
            if removed > 0 || biometric_context {
                obj.insert(
                    "query".to_string(),
                    serde_json::json!("[redacted: biometric authorization required]"),
                );
            }
        }
    }
    art
}

fn redact_biometric_conversation(
    mut convo: ConversationRecord,
    has_biometric_messages: bool,
    biometric_authorized: bool,
) -> ConversationRecord {
    if !biometric_authorized && has_biometric_messages {
        convo.title = "[Redacted biometric conversation]".to_string();
    }
    convo
}

fn redact_biometric_messages(
    mut messages: Vec<ChatMessage>,
    bio_ids: &std::collections::BTreeSet<String>,
    biometric_authorized: bool,
) -> Vec<ChatMessage> {
    if biometric_authorized || bio_ids.is_empty() {
        return messages;
    }
    let mut marked: Vec<bool> = messages
        .iter()
        .map(|msg| msg.citations.iter().any(|cid| bio_ids.contains(cid)))
        .collect();
    for i in 0..marked.len() {
        if !marked[i] {
            continue;
        }
        if messages[i].role == "assistant" && i > 0 && messages[i - 1].role == "user" {
            marked[i - 1] = true;
        } else if messages[i].role == "user"
            && i + 1 < messages.len()
            && messages[i + 1].role == "assistant"
        {
            marked[i + 1] = true;
        }
    }
    for (idx, msg) in messages.iter_mut().enumerate() {
        if marked[idx] {
            msg.content = "[Redacted: biometric authorization required to view message involving restricted evidence.]".to_string();
            msg.steps.clear();
        }
    }
    messages
}

fn biometric_evidence_ids(
    db: &investigate_storage::Database,
    case_id: &str,
) -> Result<std::collections::BTreeSet<String>, String> {
    Ok(db
        .list_evidence(case_id)
        .map_err(map_err)?
        .into_iter()
        .filter(|ev| ev.sensitivity == SensitivityLevel::BiometricRestricted)
        .map(|ev| ev.id)
        .collect())
}

fn redact_biometric_evidence_item(
    mut item: EvidenceItem,
    biometric_authorized: bool,
) -> EvidenceItem {
    if !biometric_authorized && item.sensitivity == SensitivityLevel::BiometricRestricted {
        item.metadata_json = serde_json::json!({
            "redacted": true,
            "reason": "biometric_authorization_required",
        });
        item.perceptual_hash = None;
    }
    item
}

#[tauri::command]
pub fn list_evidence(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<Vec<EvidenceItem>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_evidence").map_err(map_err)?;
    Ok(state
        .storage
        .db
        .list_evidence(&case_id)
        .map_err(map_err)?
        .into_iter()
        .map(|item| redact_biometric_evidence_item(item, ctx.biometric_authorized))
        .collect())
}

#[tauri::command]
pub async fn ingest_evidence_files(
    state: State<'_, AppState>,
    case_id: String,
    paths: Vec<String>,
    sensitivity: Option<SensitivityLevel>,
    source_attribution: Option<String>,
    on_progress: Channel<ProgressEvent>,
) -> Result<Vec<EvidenceItem>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "ingest_evidence").map_err(map_err)?;

    let storage = state.storage.clone();
    let ocr_router = state.ocr_router.clone();
    let job_id = Uuid::new_v4().to_string();
    let sens = sensitivity.unwrap_or(SensitivityLevel::Confidential);
    let source = source_attribution
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "local-file-import".to_string());

    let biometric_authorized = ctx.biometric_authorized;
    let ingested = tokio::task::spawn_blocking(move || {
        let total = paths.len() as u32;
        let mut ingested = Vec::with_capacity(paths.len());

        for (idx, path_str) in paths.iter().enumerate() {
            let p = Path::new(path_str);
            let filename = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("evidence.bin")
                .to_string();
            let _ = on_progress.send(ProgressEvent {
                job_id: job_id.clone(),
                phase: "ingest".to_string(),
                completed: idx as u32,
                total,
                message: format!("Hashing & sealing {filename} (BLAKE3 + SHA-256)"),
                done: false,
            });

            let write = storage.vault.ingest_file(p).map_err(map_err)?;
            let mime = guess_mime(&filename);
            let media_kind = MediaKind::from_filename_and_mime(&filename, &mime);
            let ev_id = Uuid::new_v4().to_string();
            let now = Utc::now();

            let mut item = EvidenceItem {
                id: ev_id.clone(),
                case_id: case_id.clone(),
                original_filename: filename.clone(),
                mime_type: mime.clone(),
                byte_size: write.byte_size,
                blake3_hex: write.blake3_hex.clone(),
                sha256_hex: write.sha256_hex.clone(),
                vault_rel_path: write.rel_path.clone(),
                media_kind,
                sensitivity: sens,
                custody_state: CustodyState::Sealed,
                collected_at: now,
                collected_by: ctx.actor_id.clone(),
                source_attribution: source.clone(),
                metadata_json: serde_json::json!({ "deduplicated": write.deduplicated }),
                perceptual_hash: None,
                ocr_status: if matches!(
                    media_kind,
                    MediaKind::Image
                        | MediaKind::Pdf
                        | MediaKind::Document
                        | MediaKind::Spreadsheet
                        | MediaKind::Text
                ) {
                    OcrStatus::Pending
                } else {
                    OcrStatus::NotApplicable
                },
                is_synthetic_demo: false,
                created_at: now,
            };

            storage.db.insert_evidence(&item).map_err(map_err)?;
            storage
                .db
                .append_custody_event(
                    &case_id,
                    &ev_id,
                    "ingested_and_sealed",
                    &ctx.actor_id,
                    &format!(
                        "blake3={} sha256={} bytes={} dedup={}",
                        item.blake3_hex, item.sha256_hex, item.byte_size, write.deduplicated
                    ),
                )
                .map_err(map_err)?;

            // Immediately index text/documents/images into Tantivy for instant search
            if let Ok(bytes) = storage.vault.read_bytes(&item.vault_rel_path) {
                match media_kind {
                    MediaKind::Image => {
                        if let Ok(insp) = inspect_image(&bytes) {
                            item.perceptual_hash = Some(insp.dhash_hex.clone());
                            item.metadata_json = serde_json::json!({
                                "deduplicated": write.deduplicated,
                                "inspection": insp,
                            });
                        }
                        if let Ok(page) = ocr_router.recognize_image_bytes(&bytes, 1) {
                            let words = page.lines.iter().map(|l| l.words.len() as u32).sum();
                            let ocr_doc = OcrDocumentResult {
                                evidence_id: ev_id.clone(),
                                case_id: case_id.clone(),
                                engine: page.engine.clone(),
                                total_duration_ms: page.duration_ms,
                                page_count: 1,
                                word_count: words,
                                pages: vec![page],
                                completed_at: Utc::now(),
                            };
                            let _ = storage.db.save_ocr_result(&ocr_doc);
                            let court_sealed = item
                                .metadata_json
                                .get("courtSealed")
                                .and_then(serde_json::Value::as_bool)
                                .unwrap_or(false);
                            let _ = storage.search.index_ocr_pages_with_policy(
                                &case_id,
                                &ev_id,
                                &filename,
                                &source,
                                item.sensitivity,
                                court_sealed,
                                &ocr_doc.pages,
                            );
                            item.ocr_status = OcrStatus::Completed;
                        }
                        let _ = storage.db.update_evidence_analysis(
                            &ev_id,
                            item.ocr_status,
                            item.perceptual_hash.as_deref(),
                            &item.metadata_json,
                        );
                    }
                    MediaKind::Pdf
                    | MediaKind::Document
                    | MediaKind::Spreadsheet
                    | MediaKind::Text => {
                        if let Ok(doc) = extract_document(&bytes, &filename, &mime, &ocr_router) {
                            let words: u32 = doc
                                .pages
                                .iter()
                                .map(|pg| pg.full_text.split_whitespace().count() as u32)
                                .sum();
                            let ocr_doc = OcrDocumentResult {
                                evidence_id: ev_id.clone(),
                                case_id: case_id.clone(),
                                engine: if doc.ocr_pages_run > 0 {
                                    format!("hybrid+ocr({}p)", doc.ocr_pages_run)
                                } else {
                                    "embedded-extractor".to_string()
                                },
                                total_duration_ms: doc.pages.iter().map(|pg| pg.duration_ms).sum(),
                                page_count: doc.page_count,
                                word_count: words,
                                pages: doc.pages,
                                completed_at: Utc::now(),
                            };
                            let _ = storage.db.save_ocr_result(&ocr_doc);
                            let court_sealed = item
                                .metadata_json
                                .get("courtSealed")
                                .and_then(serde_json::Value::as_bool)
                                .unwrap_or(false);
                            let _ = storage.search.index_ocr_pages_with_policy(
                                &case_id,
                                &ev_id,
                                &filename,
                                &source,
                                item.sensitivity,
                                court_sealed,
                                &ocr_doc.pages,
                            );
                            item.ocr_status = OcrStatus::Completed;
                            item.metadata_json = serde_json::json!({
                                "deduplicated": write.deduplicated,
                                "entityHints": doc.entity_hints,
                                "pdfWarnings": doc.pdf_warnings,
                                "tables": doc.tables,
                                "ocrPagesRun": doc.ocr_pages_run,
                            });
                            let _ = storage.db.update_evidence_analysis(
                                &ev_id,
                                item.ocr_status,
                                None,
                                &item.metadata_json,
                            );
                        }
                    }
                    MediaKind::Video | MediaKind::Audio => {
                        if let Ok(full_p) = storage.vault.resolve_vault_path(&item.vault_rel_path) {
                            if let Ok(probe) = probe_media(&full_p) {
                                item.metadata_json = serde_json::json!({
                                    "deduplicated": write.deduplicated,
                                    "mediaProbe": probe,
                                });
                                let _ = storage.db.update_evidence_analysis(
                                    &ev_id,
                                    item.ocr_status,
                                    None,
                                    &item.metadata_json,
                                );
                            }
                        }
                    }
                    MediaKind::Binary => {}
                }
            }

            let _ = storage.db.append_audit_record(
                Some(&case_id),
                &ctx.actor_id,
                "ingest_evidence",
                &ev_id,
                "ok",
                serde_json::json!({ "filename": filename, "blake3": item.blake3_hex }),
            );
            ingested.push(item);
        }

        storage.search.bump_policy_epoch();
        let _ = on_progress.send(ProgressEvent {
            job_id,
            phase: "complete".to_string(),
            completed: total,
            total,
            message: format!("Sealed and processed {total} file(s)"),
            done: true,
        });
        Ok::<Vec<EvidenceItem>, String>(ingested)
    })
    .await
    .map_err(map_err)??;
    state.bump_policy_epoch_synchronized()?;
    Ok(ingested
        .into_iter()
        .map(|item| redact_biometric_evidence_item(item, biometric_authorized))
        .collect())
}

#[tauri::command]
pub async fn run_batch_ocr(
    state: State<'_, AppState>,
    case_id: String,
    evidence_ids: Vec<String>,
    job_id: Option<String>,
    on_progress: Channel<ProgressEvent>,
) -> Result<Vec<OcrDocumentResult>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "run_ocr").map_err(map_err)?;

    let jid = job_id.unwrap_or_else(|| Uuid::new_v4().to_string());
    let cancel_flag = state.register_job_cancel(&jid)?;
    let storage = state.storage.clone();
    let ocr_router = state.ocr_router.clone();
    let jid_bg = jid.clone();

    let result = tokio::task::spawn_blocking(move || {
        let total = evidence_ids.len() as u32;
        let mut results = Vec::new();
        for (idx, eid) in evidence_ids.iter().enumerate() {
            if cancel_flag.load(Ordering::Relaxed) {
                return Err("operation cancelled".to_string());
            }
            let item = storage.db.get_evidence(eid).map_err(map_err)?;
            if item.case_id != case_id {
                return Err(format!(
                    "unauthorized: evidence '{eid}' does not belong to case '{case_id}'"
                ));
            }
            authorize_case_access(&ctx, &item.case_id, "run_ocr").map_err(map_err)?;
            if item.sensitivity == SensitivityLevel::BiometricRestricted {
                authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
            }
            let bytes = storage
                .vault
                .read_bytes(&item.vault_rel_path)
                .map_err(map_err)?;
            let _ = on_progress.send(ProgressEvent {
                job_id: jid_bg.clone(),
                phase: "ocr".to_string(),
                completed: idx as u32,
                total,
                message: format!("Running local OCR on {}", item.original_filename),
                done: false,
            });
            let t0 = Instant::now();
            let mut updated_meta = item.metadata_json.clone();
            let pages = if item.media_kind == MediaKind::Image {
                vec![ocr_router
                    .recognize_image_bytes(&bytes, 1)
                    .map_err(map_err)?]
            } else {
                let extracted = extract_document(
                    &bytes,
                    &item.original_filename,
                    &item.mime_type,
                    &ocr_router,
                )
                .map_err(map_err)?;
                if let Some(obj) = updated_meta.as_object_mut() {
                    obj.insert(
                        "entityHints".to_string(),
                        serde_json::to_value(&extracted.entity_hints)
                            .unwrap_or(serde_json::json!([])),
                    );
                    obj.insert(
                        "pdfWarnings".to_string(),
                        serde_json::to_value(&extracted.pdf_warnings)
                            .unwrap_or(serde_json::json!([])),
                    );
                    obj.insert(
                        "tables".to_string(),
                        serde_json::to_value(&extracted.tables).unwrap_or(serde_json::json!([])),
                    );
                }
                extracted.pages
            };
            let word_count = pages
                .iter()
                .map(|p| {
                    if p.lines.is_empty() {
                        p.full_text.split_whitespace().count() as u32
                    } else {
                        p.lines.iter().map(|l| l.words.len() as u32).sum()
                    }
                })
                .sum();
            let engine = pages
                .first()
                .map(|p| p.engine.clone())
                .unwrap_or_else(|| "unknown".to_string());
            let doc = OcrDocumentResult {
                evidence_id: eid.clone(),
                case_id: case_id.clone(),
                engine,
                total_duration_ms: t0.elapsed().as_millis() as u64,
                page_count: pages.len() as u32,
                word_count,
                pages,
                completed_at: Utc::now(),
            };
            storage.db.save_ocr_result(&doc).map_err(map_err)?;
            let court_sealed = updated_meta
                .get("courtSealed")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false);
            let _ = storage.search.index_ocr_pages_with_policy(
                &case_id,
                eid,
                &item.original_filename,
                &item.source_attribution,
                item.sensitivity,
                court_sealed,
                &doc.pages,
            );
            let _ =
                storage
                    .db
                    .update_evidence_analysis(eid, OcrStatus::Completed, None, &updated_meta);
            results.push(doc);
        }
        let _ = on_progress.send(ProgressEvent {
            job_id: jid_bg,
            phase: "complete".to_string(),
            completed: total,
            total,
            message: format!("Completed OCR on {total} evidence item(s)"),
            done: true,
        });
        Ok(results)
    })
    .await
    .map_err(map_err)?;

    state.clear_job_cancel(&jid);
    result
}

#[tauri::command]
pub fn cancel_job(state: State<'_, AppState>, job_id: String) -> Result<bool, String> {
    let guard = state
        .cancel_flags
        .lock()
        .map_err(|_| "cancel registry lock poisoned".to_string())?;
    if let Some(flag) = guard.get(&job_id) {
        flag.store(true, Ordering::Relaxed);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub fn get_evidence_detail(
    state: State<'_, AppState>,
    evidence_id: String,
) -> Result<EvidenceDetailResponse, String> {
    let item = state
        .storage
        .db
        .get_evidence(&evidence_id)
        .map_err(map_err)?;
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &item.case_id, "read_evidence").map_err(map_err)?;
    if item.sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
    }
    let ocr_result = state
        .storage
        .db
        .get_ocr_result(&evidence_id)
        .map_err(map_err)?;
    let derived_artifacts = state
        .storage
        .db
        .list_derived_artifacts(&item.case_id)
        .map_err(map_err)?
        .into_iter()
        .filter(|d| d.source_evidence_id == evidence_id)
        .collect();
    let custody_events = state
        .storage
        .db
        .list_custody_events(&item.case_id, Some(&evidence_id))
        .map_err(map_err)?;
    let has_ocr_pages = ocr_has_meaningful_content(ocr_result.as_ref(), &item.metadata_json);
    let _ = state.storage.db.append_audit_record(
        Some(&item.case_id),
        &ctx.actor_id,
        "read_evidence",
        &evidence_id,
        "ok",
        serde_json::json!({ "qualifyingReceipt": has_ocr_pages }),
    );
    Ok(EvidenceDetailResponse {
        item,
        ocr_result,
        derived_artifacts,
        custody_events,
    })
}

#[tauri::command]
pub fn get_evidence_preview_data_url(
    state: State<'_, AppState>,
    evidence_id: String,
    derived_id: Option<String>,
) -> Result<String, String> {
    let ctx = state.current_auth()?;
    let (vault_rel_path, mime_type, sensitivity, case_id) = if let Some(did) = derived_id {
        let derived = state
            .storage
            .db
            .get_derived_artifact(&did)
            .map_err(map_err)?;
        if derived.source_evidence_id != evidence_id {
            return Err("derived artifact does not belong to specified evidence".to_string());
        }
        let parent = state
            .storage
            .db
            .get_evidence(&evidence_id)
            .map_err(map_err)?;
        (
            derived.vault_rel_path,
            "image/png".to_string(),
            parent.sensitivity,
            derived.case_id,
        )
    } else {
        let item = state
            .storage
            .db
            .get_evidence(&evidence_id)
            .map_err(map_err)?;
        (
            item.vault_rel_path,
            item.mime_type,
            item.sensitivity,
            item.case_id,
        )
    };
    authorize_case_access(&ctx, &case_id, "preview_evidence").map_err(map_err)?;
    if sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &case_id).map_err(map_err)?;
    }
    let bytes = state
        .storage
        .vault
        .read_bytes(&vault_rel_path)
        .map_err(map_err)?;
    if bytes.len() > 25 * 1024 * 1024 {
        return Err("file exceeds 25 MiB inline preview limit".to_string());
    }
    let is_empty = bytes.is_empty();
    let data_url = if mime_type.starts_with("image/") && bytes.len() > 1024 * 1024 {
        let img = investigate_media::decode_image_bounded(&bytes).map_err(map_err)?;
        let thumb = img.thumbnail(1600, 1600);
        let mut png = Vec::new();
        thumb
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .map_err(map_err)?;
        format!("data:image/png;base64,{}", BASE64.encode(png))
    } else {
        format!("data:{mime_type};base64,{}", BASE64.encode(bytes))
    };
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "preview_evidence",
        &evidence_id,
        if is_empty { "empty_payload" } else { "ok" },
        serde_json::json!({ "qualifyingReceipt": !is_empty }),
    );
    Ok(data_url)
}

#[tauri::command]
pub fn inspect_image_evidence(
    state: State<'_, AppState>,
    evidence_id: String,
) -> Result<ImageInspection, String> {
    let item = state
        .storage
        .db
        .get_evidence(&evidence_id)
        .map_err(map_err)?;
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &item.case_id, "inspect_image").map_err(map_err)?;
    if item.sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
    }
    let bytes = state
        .storage
        .vault
        .read_bytes(&item.vault_rel_path)
        .map_err(map_err)?;
    let insp = inspect_image(&bytes).map_err(map_err)?;
    let mut meta = item.metadata_json.clone();
    if let Some(obj) = meta.as_object_mut() {
        obj.insert(
            "inspection".to_string(),
            serde_json::to_value(&insp).unwrap_or(serde_json::json!({})),
        );
    }
    let _ = state.storage.db.update_evidence_analysis(
        &evidence_id,
        item.ocr_status,
        Some(&insp.dhash_hex),
        &meta,
    );
    Ok(insp)
}

#[tauri::command]
pub fn apply_image_enhancement(
    state: State<'_, AppState>,
    evidence_id: String,
    label: String,
    recipe: EnhancementRecipe,
) -> Result<DerivedArtifact, String> {
    let item = state
        .storage
        .db
        .get_evidence(&evidence_id)
        .map_err(map_err)?;
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &item.case_id, "derive_image").map_err(map_err)?;
    if item.sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
    }
    let bytes = state
        .storage
        .vault
        .read_bytes(&item.vault_rel_path)
        .map_err(map_err)?;
    let png = apply_enhancement_recipe(&bytes, &recipe).map_err(map_err)?;
    let write = state
        .storage
        .vault
        .store_derived_bytes(&png, "png")
        .map_err(map_err)?;
    let derived = DerivedArtifact {
        id: Uuid::new_v4().to_string(),
        case_id: item.case_id.clone(),
        source_evidence_id: item.id.clone(),
        kind: if recipe.redactions.is_empty() {
            "enhanced_image".to_string()
        } else {
            "redacted_image".to_string()
        },
        label: label.trim().to_string(),
        vault_rel_path: write.rel_path,
        blake3_hex: write.blake3_hex,
        sha256_hex: write.sha256_hex,
        recipe_json: serde_json::to_value(&recipe).map_err(map_err)?,
        tool_name: "investigate-media/image-intel".to_string(),
        tool_version: env!("CARGO_PKG_VERSION").to_string(),
        created_by: ctx.actor_id.clone(),
        created_at: Utc::now(),
    };
    state
        .storage
        .db
        .insert_derived_artifact(&derived)
        .map_err(map_err)?;
    let _ = state.storage.db.append_custody_event(
        &item.case_id,
        &item.id,
        "derived_artifact_created",
        &ctx.actor_id,
        &format!(
            "derived={} kind={} redactions={}",
            derived.id,
            derived.kind,
            recipe.redactions.len()
        ),
    );
    Ok(derived)
}

#[tauri::command]
pub fn find_near_duplicates(
    state: State<'_, AppState>,
    case_id: String,
    max_distance: Option<u32>,
) -> Result<Vec<NearDuplicatePair>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "find_duplicates").map_err(map_err)?;
    let threshold = max_distance.unwrap_or(8);
    let items: Vec<_> = state
        .storage
        .db
        .list_evidence(&case_id)
        .map_err(map_err)?
        .into_iter()
        .filter(|e| {
            e.perceptual_hash.is_some()
                && (ctx.biometric_authorized
                    || e.sensitivity != SensitivityLevel::BiometricRestricted)
        })
        .take(500)
        .collect();

    let mut pairs = Vec::new();
    'outer: for i in 0..items.len() {
        for j in (i + 1)..items.len() {
            if let (Some(ha), Some(hb)) = (
                items[i].perceptual_hash.as_deref(),
                items[j].perceptual_hash.as_deref(),
            ) {
                if let Some(dist) = dhash_hamming_distance(ha, hb) {
                    if dist <= threshold {
                        pairs.push(NearDuplicatePair {
                            evidence_a_id: items[i].id.clone(),
                            evidence_a_name: items[i].original_filename.clone(),
                            evidence_b_id: items[j].id.clone(),
                            evidence_b_name: items[j].original_filename.clone(),
                            hamming_distance: dist,
                        });
                        if pairs.len() >= 200 {
                            break 'outer;
                        }
                    }
                }
            }
        }
    }
    Ok(pairs)
}

#[tauri::command]
pub fn probe_video_evidence(
    state: State<'_, AppState>,
    evidence_id: String,
) -> Result<MediaProbeResult, String> {
    let item = state
        .storage
        .db
        .get_evidence(&evidence_id)
        .map_err(map_err)?;
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &item.case_id, "probe_media").map_err(map_err)?;
    if item.sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
    }
    let full = state
        .storage
        .vault
        .resolve_vault_path(&item.vault_rel_path)
        .map_err(map_err)?;
    probe_media(&full).map_err(map_err)
}

#[tauri::command]
pub fn verify_case_integrity(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<IntegrityReportResponse, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "verify_integrity").map_err(map_err)?;
    let items = state.storage.db.list_evidence(&case_id).map_err(map_err)?;
    let checks: Vec<IntegrityCheckItem> = items
        .iter()
        .map(|ev| {
            state.storage.vault.verify_file_integrity(
                &ev.id,
                &ev.original_filename,
                &ev.vault_rel_path,
                &ev.blake3_hex,
                &ev.sha256_hex,
            )
        })
        .collect();
    let verified_files = checks.iter().filter(|c| c.ok).count();
    let chain_verification = state
        .storage
        .db
        .verify_custody_chain(&case_id)
        .map_err(map_err)?;
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "verify_case_integrity",
        &case_id,
        if verified_files == checks.len() && chain_verification.valid {
            "ok"
        } else {
            "integrity_warning"
        },
        serde_json::json!({ "verified": verified_files, "total": checks.len(), "chainValid": chain_verification.valid }),
    );
    Ok(IntegrityReportResponse {
        case_id,
        checked_at: Utc::now().to_rfc3339(),
        total_files: checks.len(),
        verified_files,
        checks,
        chain_verification,
    })
}

fn authorize_case_biometric_export(
    state: &State<'_, AppState>,
    ctx: &investigate_core::CaseAuthContext,
    case_id: &str,
) -> Result<(), String> {
    let items = state.storage.db.list_evidence(case_id).map_err(map_err)?;
    if items
        .iter()
        .any(|ev| ev.sensitivity == SensitivityLevel::BiometricRestricted)
    {
        authorize_biometric_review(ctx, case_id).map_err(map_err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn export_custody_manifest(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<CustodyManifest, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "export_manifest").map_err(map_err)?;
    authorize_case_biometric_export(&state, &ctx, &case_id)?;
    let manifest = state
        .storage
        .db
        .export_custody_manifest(&case_id)
        .map_err(map_err)?;
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "export_custody_manifest",
        &case_id,
        "ok",
        serde_json::json!({
            "evidenceCount": manifest.evidence.len(),
            "evidenceMerkleRootSha256": manifest.evidence_merkle_root_sha256,
            "custodyMerkleRootSha256": manifest.custody_merkle_root_sha256,
        }),
    );
    Ok(manifest)
}

#[tauri::command]
pub fn export_case_uco_jsonld(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<serde_json::Value, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "export_case_uco_jsonld").map_err(map_err)?;
    authorize_case_biometric_export(&state, &ctx, &case_id)?;
    let bundle = state
        .storage
        .db
        .export_case_uco_jsonld(&case_id)
        .map_err(map_err)?;
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "export_case_uco_jsonld",
        &case_id,
        "ok",
        serde_json::json!({ "format": "CASE/UCO JSON-LD" }),
    );
    Ok(bundle)
}

#[tauri::command]
pub fn record_human_review(
    state: State<'_, AppState>,
    input: HumanReviewInput,
) -> Result<FindingRecord, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &input.case_id, "record_human_review").map_err(map_err)?;

    let msg = state
        .storage
        .db
        .get_message(&input.message_id)
        .map_err(map_err)?;
    if msg.role != "assistant" {
        return Err("human review can only adjudicate an assistant message".to_string());
    }
    let convo = state
        .storage
        .db
        .get_conversation(&msg.conversation_id)
        .map_err(map_err)?;
    if convo.case_id != input.case_id {
        return Err(format!(
            "unauthorized: message '{}' does not belong to case '{}'",
            input.message_id, input.case_id
        ));
    }
    let required_evidence_ids = msg.citations.clone();
    if required_evidence_ids.is_empty() {
        return Err("assistant message has no persisted citations to adjudicate".to_string());
    }

    validate_human_review_gate(&HumanReviewRequest {
        case_id: input.case_id.clone(),
        message_id: input.message_id.clone(),
        required_evidence_ids: required_evidence_ids.clone(),
        viewed_evidence_ids: input.viewed_evidence_ids.clone(),
        rationale: input.rationale.clone(),
        epistemic_status: input.epistemic_status,
    })
    .map_err(map_err)?;

    for ev_id in &required_evidence_ids {
        let ev = state.storage.db.get_evidence(ev_id).map_err(map_err)?;
        if ev.case_id != input.case_id {
            return Err(format!(
                "unauthorized: evidence '{ev_id}' does not belong to case '{}'",
                input.case_id
            ));
        }
        if ev.sensitivity == SensitivityLevel::BiometricRestricted {
            authorize_biometric_review(&ctx, &input.case_id).map_err(map_err)?;
        }
        let has_receipt = state
            .storage
            .db
            .has_evidence_view_receipt(&input.case_id, &ctx.actor_id, ev_id)
            .map_err(map_err)?;
        if !has_receipt {
            return Err(format!(
                "evidence '{ev_id}' has no verified view receipt for actor '{}'",
                ctx.actor_id
            ));
        }
    }

    let trimmed_rationale = input.rationale.trim().to_string();
    let (_, rationale_sha256) = dual_hash_bytes(trimmed_rationale.as_bytes());
    let id_seed = format!("{}|{}", input.case_id, input.message_id);
    let (_, id_hash) = dual_hash_bytes(id_seed.as_bytes());
    let finding = FindingRecord {
        id: format!("review-{}", &id_hash[..24]),
        case_id: input.case_id.clone(),
        summary: trimmed_rationale,
        epistemic_status: input.epistemic_status,
        evidence_ids: required_evidence_ids,
        methodology: "cognitive-forcing-human-review".to_string(),
        created_by: ctx.actor_id.clone(),
        requires_human_review: false,
        created_at: Utc::now(),
    };
    state
        .storage
        .db
        .record_human_review_atomic(&finding, &input.message_id, &rationale_sha256)
        .map_err(map_err)?;
    Ok(finding)
}

#[tauri::command]
pub fn list_case_findings(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<Vec<FindingRecord>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_findings").map_err(map_err)?;
    let findings = state.storage.db.list_findings(&case_id).map_err(map_err)?;
    if ctx.biometric_authorized {
        return Ok(findings);
    }
    let bio_ids: std::collections::BTreeSet<String> = state
        .storage
        .db
        .list_evidence(&case_id)
        .map_err(map_err)?
        .into_iter()
        .filter(|ev| ev.sensitivity == SensitivityLevel::BiometricRestricted)
        .map(|ev| ev.id)
        .collect();
    Ok(findings
        .into_iter()
        .filter(|f| f.evidence_ids.iter().all(|id| !bio_ids.contains(id)))
        .collect())
}

#[tauri::command]
pub fn evaluate_temporal_alibi_cmd(
    state: State<'_, AppState>,
    case_id: String,
    event_a: UncertainTimestamp,
    event_b: UncertainTimestamp,
    required_travel_ms: u64,
) -> Result<AlibiEvaluation, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "evaluate_temporal_alibi").map_err(map_err)?;
    let interval_a = calibrate_timestamp(&event_a);
    let interval_b = calibrate_timestamp(&event_b);
    let result = evaluate_interval_alibi(&interval_a, &interval_b, required_travel_ms);
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "evaluate_temporal_alibi",
        &case_id,
        "ok",
        serde_json::json!({
            "status": result.status,
            "relation": result.relation,
            "requiredTravelMs": required_travel_ms,
        }),
    );
    Ok(result)
}

#[tauri::command]
pub fn evaluate_ach_matrix_cmd(
    state: State<'_, AppState>,
    case_id: String,
    hypotheses: Vec<String>,
    evidence_items: Vec<AchEvidenceItem>,
) -> Result<AchMatrixResult, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "evaluate_ach_matrix").map_err(map_err)?;
    Ok(evaluate_ach_matrix(&hypotheses, &evidence_items))
}

#[tauri::command]
pub fn resolve_entity_mentions_cmd(
    state: State<'_, AppState>,
    case_id: String,
    mentions: Vec<EntityMention>,
    min_log2_weight: Option<f64>,
) -> Result<EntityResolutionReport, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "resolve_entity_mentions").map_err(map_err)?;
    let threshold = min_log2_weight.unwrap_or(4.0);
    let mut links = Vec::new();
    for i in 0..mentions.len() {
        for j in (i + 1)..mentions.len() {
            if let (Some(a), Some(b)) = (mentions.get(i), mentions.get(j)) {
                links.push(score_entity_pair(a, b));
            }
        }
    }
    let clusters = cluster_correlation_safe(&mentions, &links, threshold);
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "resolve_entity_mentions",
        &case_id,
        "ok",
        serde_json::json!({
            "mentionCount": mentions.len(),
            "clusterCount": clusters.len(),
            "minLog2Weight": threshold,
        }),
    );
    Ok(EntityResolutionReport { links, clusters })
}

#[tauri::command]
pub fn list_custody_events(
    state: State<'_, AppState>,
    case_id: String,
    evidence_id: Option<String>,
) -> Result<Vec<ChainOfCustodyEvent>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_custody").map_err(map_err)?;
    state
        .storage
        .db
        .list_custody_events(&case_id, evidence_id.as_deref())
        .map_err(map_err)
}

#[tauri::command]
pub fn list_audit_records(
    state: State<'_, AppState>,
    case_id: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<AuditRecord>, String> {
    let ctx = state.current_auth()?;
    if let Some(ref cid) = case_id {
        authorize_case_access(&ctx, cid, "read_audit").map_err(map_err)?;
    }
    let records = state
        .storage
        .db
        .list_audit_records(case_id.as_deref(), limit.unwrap_or(100))
        .map_err(map_err)?;
    if case_id.is_some() {
        return Ok(records);
    }
    Ok(records
        .into_iter()
        .filter(|r| {
            r.case_id
                .as_deref()
                .is_none_or(|c| ctx.authorized_case_ids.contains(c))
        })
        .collect())
}

#[tauri::command]
pub fn search_case_index(
    state: State<'_, AppState>,
    case_id: Option<String>,
    query: String,
    limit: Option<usize>,
) -> Result<SearchResponse, String> {
    let (ctx, policy_epoch) = state.current_auth_with_epoch()?;
    let authorized_case_ids = if let Some(ref cid) = case_id {
        authorize_case_access(&ctx, cid, "search").map_err(map_err)?;
        std::collections::BTreeSet::from([cid.clone()])
    } else {
        ctx.authorized_case_ids.clone()
    };
    let max_sensitivity_rank = if ctx.biometric_authorized {
        SensitivityLevel::BiometricRestricted.rank()
    } else {
        SensitivityLevel::Restricted.rank()
    };
    let filter = SearchAuthFilter {
        authorized_case_ids,
        max_sensitivity_rank,
        allow_court_sealed: false,
        required_policy_epoch: Some(policy_epoch),
    };
    state
        .storage
        .search
        .search_authorized(&filter, &query, limit.unwrap_or(25))
        .map_err(map_err)
}

#[tauri::command]
pub fn list_conversations(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<Vec<ConversationRecord>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_conversations").map_err(map_err)?;
    let convos = state
        .storage
        .db
        .list_conversations(&case_id)
        .map_err(map_err)?;
    if ctx.biometric_authorized {
        return Ok(convos);
    }
    let bio_ids = biometric_evidence_ids(&state.storage.db, &case_id)?;
    if bio_ids.is_empty() {
        return Ok(convos);
    }
    let mut out = Vec::with_capacity(convos.len());
    for convo in convos {
        let has_bio = state
            .storage
            .db
            .list_messages(&convo.id)
            .map_err(map_err)?
            .iter()
            .any(|msg| msg.citations.iter().any(|cid| bio_ids.contains(cid)));
        out.push(redact_biometric_conversation(convo, has_bio, false));
    }
    Ok(out)
}

#[tauri::command]
pub fn create_conversation(
    state: State<'_, AppState>,
    case_id: String,
    title: String,
) -> Result<ConversationRecord, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "create_conversation").map_err(map_err)?;
    let now = Utc::now();
    let convo = ConversationRecord {
        id: Uuid::new_v4().to_string(),
        case_id,
        title: if title.trim().is_empty() {
            "New investigation chat".to_string()
        } else {
            title.trim().to_string()
        },
        created_at: now,
        updated_at: now,
    };
    state
        .storage
        .db
        .create_conversation(&convo)
        .map_err(map_err)?;
    Ok(convo)
}

#[tauri::command]
pub fn get_conversation_messages(
    state: State<'_, AppState>,
    conversation_id: String,
) -> Result<Vec<ChatMessage>, String> {
    let ctx = state.current_auth()?;
    let convo = state
        .storage
        .db
        .get_conversation(&conversation_id)
        .map_err(map_err)?;
    authorize_case_access(&ctx, &convo.case_id, "read_conversation").map_err(map_err)?;
    let messages = state
        .storage
        .db
        .list_messages(&conversation_id)
        .map_err(map_err)?;
    if ctx.biometric_authorized {
        return Ok(messages);
    }
    let bio_ids = biometric_evidence_ids(&state.storage.db, &convo.case_id)?;
    Ok(redact_biometric_messages(messages, &bio_ids, false))
}

#[tauri::command]
pub async fn send_harness_message(
    state: State<'_, AppState>,
    case_id: String,
    conversation_id: String,
    prompt: String,
    attached_evidence_ids: Vec<String>,
    on_progress: Channel<ProgressEvent>,
) -> Result<HarnessRunResponse, String> {
    let (ctx, policy_epoch) = state.current_auth_with_epoch()?;
    let cfg = state
        .provider_config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "provider config lock poisoned".to_string())?;
    let key = state
        .api_key
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "api key lock poisoned".to_string())?;
    let treg_cfg = state
        .treg_config
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "treg config lock poisoned".to_string())?;
    let treg_tok = state
        .treg_token
        .lock()
        .map(|g| g.clone())
        .map_err(|_| "treg token lock poisoned".to_string())?;

    state
        .orchestrator
        .run_turn(
            &HarnessTurnRequest {
                ctx: &ctx,
                case_id: &case_id,
                conversation_id: &conversation_id,
                prompt: &prompt,
                attached_evidence_ids: &attached_evidence_ids,
                provider_config: &cfg,
                api_key: key.as_deref(),
                policy_epoch: Some(policy_epoch),
                treg_config: Some(&treg_cfg),
                treg_token: treg_tok.as_deref(),
            },
            |ev| {
                let _ = on_progress.send(ev);
            },
        )
        .await
        .map_err(map_err)
}

#[tauri::command]
pub fn list_workspace_artifacts(
    state: State<'_, AppState>,
    case_id: String,
) -> Result<Vec<WorkspaceArtifact>, String> {
    let ctx = state.current_auth()?;
    authorize_case_access(&ctx, &case_id, "list_artifacts").map_err(map_err)?;
    let artifacts = state
        .storage
        .db
        .list_workspace_artifacts(&case_id)
        .map_err(map_err)?;
    if ctx.biometric_authorized {
        return Ok(artifacts);
    }
    let bio_ids = biometric_evidence_ids(&state.storage.db, &case_id)?;
    Ok(artifacts
        .into_iter()
        .filter(|a| {
            a.evidence_id
                .as_deref()
                .is_none_or(|id| !bio_ids.contains(id))
        })
        .map(|a| redact_biometric_search_artifact(a, &bio_ids, false))
        .collect())
}

#[tauri::command]
pub fn save_artifact_annotation(
    state: State<'_, AppState>,
    input: AnnotationInput,
) -> Result<ArtifactAnnotation, String> {
    let ctx = state.current_auth()?;
    let artifact = state
        .storage
        .db
        .get_workspace_artifact(&input.artifact_id)
        .map_err(map_err)?;
    if artifact.case_id != input.case_id {
        return Err(format!(
            "unauthorized: artifact '{}' does not belong to case '{}'",
            input.artifact_id, input.case_id
        ));
    }
    authorize_case_access(&ctx, &artifact.case_id, "annotate_artifact").map_err(map_err)?;
    if let Some(ref ev_id) = artifact.evidence_id {
        let ev = state.storage.db.get_evidence(ev_id).map_err(map_err)?;
        if ev.sensitivity == SensitivityLevel::BiometricRestricted {
            authorize_biometric_review(&ctx, &artifact.case_id).map_err(map_err)?;
        }
    }
    let ann = ArtifactAnnotation {
        id: Uuid::new_v4().to_string(),
        artifact_id: input.artifact_id,
        case_id: input.case_id,
        author: ctx.actor_id,
        note: input.note.trim().to_string(),
        bounds: input.bounds,
        created_at: Utc::now(),
    };
    state
        .storage
        .db
        .save_artifact_annotation(&ann)
        .map_err(map_err)?;
    Ok(ann)
}

#[tauri::command]
pub fn list_artifact_annotations(
    state: State<'_, AppState>,
    artifact_id: String,
) -> Result<Vec<ArtifactAnnotation>, String> {
    let ctx = state.current_auth()?;
    let artifact = state
        .storage
        .db
        .get_workspace_artifact(&artifact_id)
        .map_err(map_err)?;
    authorize_case_access(&ctx, &artifact.case_id, "read_annotations").map_err(map_err)?;
    if let Some(ref ev_id) = artifact.evidence_id {
        let ev = state.storage.db.get_evidence(ev_id).map_err(map_err)?;
        if ev.sensitivity == SensitivityLevel::BiometricRestricted {
            authorize_biometric_review(&ctx, &artifact.case_id).map_err(map_err)?;
        }
    }
    state
        .storage
        .db
        .list_artifact_annotations(&artifact_id)
        .map_err(map_err)
}

fn build_ocr_inspector_payload(
    ocr: Option<&OcrDocumentResult>,
    metadata: &serde_json::Value,
) -> serde_json::Value {
    serde_json::json!({
        "ocr": ocr,
        "entityHints": metadata.get("entityHints").cloned().unwrap_or_else(|| serde_json::json!([])),
        "pdfWarnings": metadata.get("pdfWarnings").cloned().unwrap_or_else(|| serde_json::json!([])),
        "tables": metadata.get("tables").cloned().unwrap_or_else(|| serde_json::json!([])),
    })
}

#[tauri::command]
pub fn open_artifact_for_evidence(
    state: State<'_, AppState>,
    case_id: String,
    evidence_id: String,
    kind: ArtifactKind,
) -> Result<WorkspaceArtifact, String> {
    let ctx = state.current_auth()?;
    let item = state
        .storage
        .db
        .get_evidence(&evidence_id)
        .map_err(map_err)?;
    if item.case_id != case_id {
        return Err(format!(
            "unauthorized: evidence '{evidence_id}' does not belong to case '{case_id}'"
        ));
    }
    authorize_case_access(&ctx, &item.case_id, "open_artifact").map_err(map_err)?;
    if item.sensitivity == SensitivityLevel::BiometricRestricted {
        authorize_biometric_review(&ctx, &item.case_id).map_err(map_err)?;
    }
    let now = Utc::now();
    let (payload, has_inspectable_content) = match kind {
        ArtifactKind::OcrInspector => {
            let ocr = state
                .storage
                .db
                .get_ocr_result(&evidence_id)
                .map_err(map_err)?;
            let inspectable = ocr_has_meaningful_content(ocr.as_ref(), &item.metadata_json);
            (
                build_ocr_inspector_payload(ocr.as_ref(), &item.metadata_json),
                inspectable,
            )
        }
        ArtifactKind::PhotoLab => {
            let insp = item
                .metadata_json
                .get("inspection")
                .cloned()
                .unwrap_or(serde_json::json!(null));
            let inspectable = insp.as_object().is_some_and(|obj| {
                obj.get("width")
                    .and_then(serde_json::Value::as_u64)
                    .unwrap_or(0)
                    > 0
                    && obj
                        .get("height")
                        .and_then(serde_json::Value::as_u64)
                        .unwrap_or(0)
                        > 0
            });
            (
                serde_json::json!({ "evidenceId": evidence_id, "inspection": insp }),
                inspectable,
            )
        }
        ArtifactKind::MediaProbe => {
            let probe = item
                .metadata_json
                .get("mediaProbe")
                .cloned()
                .unwrap_or_else(|| serde_json::json!({}));
            let inspectable = probe.as_object().is_some_and(|obj| {
                obj.get("streams")
                    .and_then(serde_json::Value::as_array)
                    .is_some_and(|a| !a.is_empty())
                    || obj
                        .get("timestamps")
                        .and_then(serde_json::Value::as_array)
                        .is_some_and(|a| !a.is_empty())
            });
            (probe, inspectable)
        }
        ArtifactKind::CustodyVault => {
            let chain = state
                .storage
                .db
                .verify_custody_chain(&case_id)
                .map_err(map_err)?;
            (serde_json::json!({ "chainVerification": chain }), false)
        }
        ArtifactKind::SearchResults | ArtifactKind::ExternalResearch => {
            (serde_json::json!({}), false)
        }
    };
    let art = WorkspaceArtifact {
        id: format!("{:?}-{evidence_id}", kind).to_ascii_lowercase(),
        case_id: case_id.clone(),
        kind,
        title: format!("{} · {}", artifact_prefix(kind), item.original_filename),
        evidence_id: Some(evidence_id.clone()),
        payload_json: payload,
        created_at: now,
        updated_at: now,
    };
    state
        .storage
        .db
        .upsert_workspace_artifact(&art)
        .map_err(map_err)?;
    let _ = state.storage.db.append_audit_record(
        Some(&case_id),
        &ctx.actor_id,
        "open_artifact",
        &evidence_id,
        if has_inspectable_content {
            "ok"
        } else {
            "empty_payload"
        },
        serde_json::json!({
            "kind": kind,
            "qualifyingReceipt": has_inspectable_content,
        }),
    );
    Ok(art)
}

fn artifact_prefix(kind: ArtifactKind) -> &'static str {
    match kind {
        ArtifactKind::OcrInspector => "OCR",
        ArtifactKind::PhotoLab => "Photo Lab",
        ArtifactKind::CustodyVault => "Custody",
        ArtifactKind::MediaProbe => "Media",
        ArtifactKind::SearchResults => "Search",
        ArtifactKind::ExternalResearch => "OSINT",
    }
}

fn guess_mime(filename: &str) -> String {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".tif") || lower.ends_with(".tiff") {
        "image/tiff"
    } else if lower.ends_with(".bmp") {
        "image/bmp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".pdf") {
        "application/pdf"
    } else if lower.ends_with(".docx") {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    } else if lower.ends_with(".xlsx") {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    } else if lower.ends_with(".xlsm") {
        "application/vnd.ms-excel.sheet.macroEnabled.12"
    } else if lower.ends_with(".csv") {
        "text/csv"
    } else if lower.ends_with(".json") {
        "application/json"
    } else if lower.ends_with(".txt") || lower.ends_with(".md") || lower.ends_with(".log") {
        "text/plain"
    } else if lower.ends_with(".mp4") {
        "video/mp4"
    } else if lower.ends_with(".mov") {
        "video/quicktime"
    } else if lower.ends_with(".webm") {
        "video/webm"
    } else if lower.ends_with(".wav") {
        "audio/wav"
    } else if lower.ends_with(".mp3") {
        "audio/mpeg"
    } else {
        "application/octet-stream"
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redact_biometric_evidence_item_should_strip_extracted_metadata_when_unauthorized() {
        let now = Utc::now();
        let bio = EvidenceItem {
            id: "ev-bio".to_string(),
            case_id: "case-1".to_string(),
            original_filename: "face.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 42,
            blake3_hex: "a".repeat(64),
            sha256_hex: "b".repeat(64),
            vault_rel_path: "originals/aa/bio".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::BiometricRestricted,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({
                "tables": [{ "title": "secret" }],
                "entityHints": [{ "value": "secret" }],
                "pdfWarnings": [{ "flags": ["numeric_mismatch"] }],
            }),
            perceptual_hash: Some("0123456789abcdef".to_string()),
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        };

        let redacted = redact_biometric_evidence_item(bio.clone(), false);
        assert!(redacted.perceptual_hash.is_none());
        assert!(redacted.metadata_json.get("tables").is_none());
        assert!(redacted.metadata_json.get("entityHints").is_none());
        assert!(redacted.metadata_json.get("pdfWarnings").is_none());
        assert_eq!(
            redacted
                .metadata_json
                .get("redacted")
                .and_then(serde_json::Value::as_bool),
            Some(true)
        );

        let allowed = redact_biometric_evidence_item(bio, true);
        assert!(allowed.perceptual_hash.is_some());
        assert!(allowed.metadata_json.get("tables").is_some());
    }

    #[test]
    fn ocr_has_meaningful_content_should_reject_blank_pages_and_accept_text_or_tables() {
        let now = Utc::now();
        let blank_ocr = OcrDocumentResult {
            evidence_id: "ev-blank".to_string(),
            case_id: "case-1".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 0,
            page_count: 1,
            word_count: 0,
            pages: vec![investigate_core::OcrPageResult {
                page_number: 1,
                width: 0,
                height: 0,
                engine: "test".to_string(),
                extraction_method: "plain_text".to_string(),
                duration_ms: 0,
                text_angle_deg: None,
                full_text: "   \n ".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        };
        assert!(!ocr_has_meaningful_content(
            Some(&blank_ocr),
            &serde_json::json!({})
        ));
        assert!(!ocr_has_meaningful_content(
            Some(&blank_ocr),
            &serde_json::json!({ "tables": [{ "title": "empty", "headers": ["", " "], "rows": [[""]] }] })
        ));
        assert!(!ocr_has_meaningful_content(
            Some(&blank_ocr),
            &serde_json::json!({ "tables": [{ "title": "bom", "headers": ["\u{FEFF}", "\u{200B}"], "rows": [["\u{FEFF} "]] }] })
        ));
        let mut bom_ocr = blank_ocr.clone();
        bom_ocr.pages[0].full_text = "\u{FEFF}  \u{200B}".to_string();
        assert!(!ocr_has_meaningful_content(
            Some(&bom_ocr),
            &serde_json::json!({})
        ));
        assert!(ocr_has_meaningful_content(
            Some(&blank_ocr),
            &serde_json::json!({ "tables": [{ "title": "t1", "headers": ["Item"], "rows": [["Dock"]] }] })
        ));
        let mut real_ocr = blank_ocr;
        real_ocr.pages[0].full_text = "invoice total".to_string();
        assert!(ocr_has_meaningful_content(
            Some(&real_ocr),
            &serde_json::json!({})
        ));
    }

    #[test]
    fn redact_biometric_search_artifact_and_message_should_strip_restricted_content() {
        let now = Utc::now();
        let bio_ids = std::collections::BTreeSet::from(["ev-bio".to_string()]);
        let art = WorkspaceArtifact {
            id: "search-c1".to_string(),
            case_id: "c1".to_string(),
            kind: ArtifactKind::SearchResults,
            title: "Search · 2 hits (partial)".to_string(),
            evidence_id: None,
            payload_json: serde_json::json!({
                "query": "sensitive biometric query",
                "totalHits": 2,
                "denseTruncated": true,
                "hits": [
                    { "evidenceId": "ev-bio", "snippet": "sensitive" },
                    { "evidenceId": "ev-open", "snippet": "safe" }
                ]
            }),
            created_at: now,
            updated_at: now,
        };
        let redacted_art = redact_biometric_search_artifact(art, &bio_ids, false);
        assert_eq!(redacted_art.title, "Search · 1 hits (partial)");
        assert_eq!(
            redacted_art.payload_json["query"],
            "[redacted: biometric authorization required]"
        );
        assert_eq!(
            redacted_art.payload_json["hits"].as_array().map(Vec::len),
            Some(1)
        );
        assert_eq!(
            redacted_art.payload_json["hits"][0]["evidenceId"],
            "ev-open"
        );

        let bio_ctx_art = WorkspaceArtifact {
            id: "search-c2".to_string(),
            case_id: "c1".to_string(),
            kind: ArtifactKind::SearchResults,
            title: "Search · 0 hits".to_string(),
            evidence_id: None,
            payload_json: serde_json::json!({
                "query": "biometric face match",
                "totalHits": 0,
                "biometricContext": true,
                "hits": []
            }),
            created_at: now,
            updated_at: now,
        };
        let redacted_ctx = redact_biometric_search_artifact(bio_ctx_art, &bio_ids, false);
        assert_eq!(
            redacted_ctx.payload_json["query"],
            "[redacted: biometric authorization required]"
        );

        let convo = ConversationRecord {
            id: "convo-1".to_string(),
            case_id: "c1".to_string(),
            title: "Biometric subject prompt".to_string(),
            created_at: now,
            updated_at: now,
        };
        assert_eq!(
            redact_biometric_conversation(convo.clone(), true, false).title,
            "[Redacted biometric conversation]"
        );
        assert_eq!(
            redact_biometric_conversation(convo, true, true).title,
            "Biometric subject prompt"
        );

        let safe_user = ChatMessage {
            id: "u0".to_string(),
            conversation_id: "convo-1".to_string(),
            role: "user".to_string(),
            content: "List open invoices".to_string(),
            steps: Vec::new(),
            citations: Vec::new(),
            epistemic_status: None,
            created_at: now,
        };
        let safe_assistant = ChatMessage {
            id: "a0".to_string(),
            conversation_id: "convo-1".to_string(),
            role: "assistant".to_string(),
            content: "Found 2 invoices".to_string(),
            steps: Vec::new(),
            citations: vec!["ev-open".to_string()],
            epistemic_status: Some(EpistemicStatus::Reported),
            created_at: now,
        };
        let unattached_bio_prompt = ChatMessage {
            id: "u1".to_string(),
            conversation_id: "convo-1".to_string(),
            role: "user".to_string(),
            content: "Find face match for Jane Doe".to_string(),
            steps: Vec::new(),
            citations: Vec::new(),
            epistemic_status: None,
            created_at: now,
        };
        let msg = ChatMessage {
            id: "m1".to_string(),
            conversation_id: "convo-1".to_string(),
            role: "assistant".to_string(),
            content: "Secret biometric detail".to_string(),
            steps: vec![investigate_core::ExecutionStep {
                id: "s1".to_string(),
                label: "OCR".to_string(),
                engine: "test".to_string(),
                status: "done".to_string(),
                duration_ms: 1,
                detail: Some("biometric text".to_string()),
            }],
            citations: vec!["ev-bio".to_string()],
            epistemic_status: Some(EpistemicStatus::Reported),
            created_at: now,
        };
        let redacted_msgs = redact_biometric_messages(
            vec![safe_user, safe_assistant, unattached_bio_prompt, msg],
            &bio_ids,
            false,
        );
        assert_eq!(redacted_msgs[0].content, "List open invoices");
        assert_eq!(redacted_msgs[1].content, "Found 2 invoices");
        assert!(redacted_msgs[2].content.contains("Redacted"));
        assert!(redacted_msgs[3].content.contains("Redacted"));
        assert!(redacted_msgs[3].steps.is_empty());
    }
}
