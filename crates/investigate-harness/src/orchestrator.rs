use std::collections::BTreeSet;
use std::time::Instant;

use chrono::Utc;
use investigate_core::{
    authorize_biometric_review, authorize_case_access, scan_untrusted_evidence, AiProviderConfig,
    ArtifactKind, CaseAuthContext, ChatMessage, CoreError, CoreResult, EpistemicStatus,
    ExecutionStep, FindingRecord, MediaKind, OcrDocumentResult, OcrStatus, ProgressEvent,
    SensitivityLevel, WorkspaceArtifact,
};
use investigate_media::{extract_document, inspect_image, probe_media};
use investigate_ocr::OcrRouter;
use investigate_storage::SearchAuthFilter;
use investigate_storage::Storage;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::llm::{
    detect_contra_factual_premise, detect_cross_document_conflicts, synthesize_with_policy,
    EvidenceExcerpt,
};

/// Parameters for executing one conversational harness turn.
#[derive(Debug, Clone, Copy)]
pub struct HarnessTurnRequest<'a> {
    pub ctx: &'a CaseAuthContext,
    pub case_id: &'a str,
    pub conversation_id: &'a str,
    pub prompt: &'a str,
    pub attached_evidence_ids: &'a [String],
    pub provider_config: &'a AiProviderConfig,
    pub api_key: Option<&'a str>,
    pub policy_epoch: Option<u64>,
}

/// Result returned after executing one autonomous conversational harness turn.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessRunResponse {
    pub user_message: ChatMessage,
    pub assistant_message: ChatMessage,
    pub opened_artifacts: Vec<WorkspaceArtifact>,
    pub provider_used: String,
    pub policy_blocked_external: bool,
}

/// Autonomous, provider-independent investigative orchestration harness.
///
/// Interprets user intent + attached evidence + case context and automatically dispatches
/// deterministic Rust processing engines (BLAKE3/SHA-256 verification, native OCR, image EXIF/
/// quality/dHash, document extraction, FFprobe timestamp analysis, Tantivy FTS) without requiring
/// manual tool selection.
#[derive(Clone)]
pub struct HarnessOrchestrator {
    storage: Storage,
    ocr_router: OcrRouter,
}

impl HarnessOrchestrator {
    #[must_use]
    pub fn new(storage: Storage, ocr_router: OcrRouter) -> Self {
        Self {
            storage,
            ocr_router,
        }
    }

    pub async fn run_turn(
        &self,
        req: &HarnessTurnRequest<'_>,
        mut on_progress: impl FnMut(ProgressEvent),
    ) -> CoreResult<HarnessRunResponse> {
        let HarnessTurnRequest {
            ctx,
            case_id,
            conversation_id,
            prompt,
            attached_evidence_ids,
            provider_config,
            api_key,
            policy_epoch,
        } = *req;
        let turn_epoch = policy_epoch.unwrap_or_else(|| self.storage.search.policy_epoch());
        authorize_case_access(ctx, case_id, "harness_run")?;
        let case_record = self.storage.db.get_case(case_id)?;
        let convo = self.storage.db.get_conversation(conversation_id)?;
        if convo.case_id != case_id {
            return Err(CoreError::Unauthorized(format!(
                "conversation '{conversation_id}' does not belong to case '{case_id}'"
            )));
        }
        let job_id = Uuid::new_v4().to_string();
        let now = Utc::now();

        let lower = prompt.to_ascii_lowercase();
        let wants_integrity = lower.contains("verify")
            || lower.contains("hash")
            || lower.contains("integrity")
            || lower.contains("custody")
            || lower.contains("tamper");
        let wants_ocr_or_read = lower.contains("ocr")
            || lower.contains("text")
            || lower.contains("read")
            || lower.contains("scan")
            || lower.contains("extract")
            || lower.contains("document");
        let wants_image_inspect = lower.contains("photo")
            || lower.contains("image")
            || lower.contains("exif")
            || lower.contains("metadata")
            || lower.contains("blur")
            || lower.contains("redact")
            || lower.contains("enhance")
            || lower.contains("duplicate");
        let wants_media_probe =
            lower.contains("video") || lower.contains("audio") || lower.contains("timestamp");

        let mut steps = Vec::new();
        let mut opened_artifacts = Vec::new();
        let mut citations = Vec::new();
        let mut excerpts = Vec::new();
        let mut summary_lines = Vec::new();
        let mut trusted_obs_lines = Vec::new();
        let mut integrity_verified = false;

        on_progress(ProgressEvent {
            job_id: job_id.clone(),
            phase: "authorize".to_string(),
            completed: 1,
            total: 4,
            message: format!("Authorized actor '{}' on case '{case_id}'", ctx.actor_id),
            done: false,
        });

        let case_evidence = self.storage.db.list_evidence(case_id)?;
        for attached_id in attached_evidence_ids {
            let item = self.storage.db.get_evidence(attached_id)?;
            if item.case_id != case_id {
                return Err(CoreError::Unauthorized(format!(
                    "attached evidence '{attached_id}' does not belong to case '{case_id}'"
                )));
            }
            if item.sensitivity == SensitivityLevel::BiometricRestricted {
                authorize_biometric_review(ctx, case_id)?;
            }
        }
        let target_items: Vec<_> = if !attached_evidence_ids.is_empty() {
            case_evidence
                .iter()
                .filter(|e| attached_evidence_ids.contains(&e.id))
                .cloned()
                .collect()
        } else if wants_ocr_or_read || wants_image_inspect || wants_media_probe {
            case_evidence
                .iter()
                .filter(|e| {
                    e.sensitivity != SensitivityLevel::BiometricRestricted
                        || ctx.biometric_authorized
                })
                .take(4)
                .cloned()
                .collect()
        } else {
            Vec::new()
        };

        let mut user_citations = attached_evidence_ids.to_vec();
        for item in &target_items {
            if item.sensitivity == SensitivityLevel::BiometricRestricted
                && !user_citations.contains(&item.id)
            {
                user_citations.push(item.id.clone());
            }
        }
        let mut user_message = ChatMessage {
            id: Uuid::new_v4().to_string(),
            conversation_id: conversation_id.to_string(),
            role: "user".to_string(),
            content: prompt.trim().to_string(),
            steps: Vec::new(),
            citations: user_citations,
            epistemic_status: None,
            created_at: now,
        };

        // 1. Automatic processing of target evidence items
        on_progress(ProgressEvent {
            job_id: job_id.clone(),
            phase: "process".to_string(),
            completed: 2,
            total: 4,
            message: format!("Processing {} evidence item(s) locally", target_items.len()),
            done: false,
        });

        for item in &target_items {
            citations.push(item.id.clone());
            let bytes = match self.storage.vault.read_bytes(&item.vault_rel_path) {
                Ok(b) => b,
                Err(err) => {
                    summary_lines.push(format!(
                        "- Failed to read `{}` from vault: {err}",
                        item.original_filename
                    ));
                    continue;
                }
            };

            match item.media_kind {
                MediaKind::Image => {
                    let t0 = Instant::now();
                    if let Ok(insp) = inspect_image(&bytes) {
                        let dhash = insp.dhash_hex.clone();
                        let mut meta = item.metadata_json.clone();
                        if let Some(obj) = meta.as_object_mut() {
                            obj.insert(
                                "inspection".to_string(),
                                serde_json::to_value(&insp).unwrap_or(serde_json::json!({})),
                            );
                        }
                        let _ = self.storage.db.update_evidence_analysis(
                            &item.id,
                            item.ocr_status,
                            Some(&dhash),
                            &meta,
                        );
                        steps.push(ExecutionStep {
                            id: Uuid::new_v4().to_string(),
                            label: format!(
                                "Image EXIF, quality & dHash: {}",
                                item.original_filename
                            ),
                            engine: "investigate-media/image-intel".to_string(),
                            status: "done".to_string(),
                            duration_ms: t0.elapsed().as_millis() as u64,
                            detail: Some(format!(
                                "{}x{}, blur={}, exif={}, gps={}",
                                insp.width,
                                insp.height,
                                insp.blur_assessment,
                                insp.exif.len(),
                                insp.has_gps_metadata
                            )),
                        });
                        summary_lines.push(format!(
                            "- **{}** [image]: {}x{}, sharpness `{}` (Laplacian {:.1}), {} EXIF tags, GPS metadata: {}.",
                            item.original_filename,
                            insp.width,
                            insp.height,
                            insp.blur_assessment,
                            insp.sharpness_laplacian_var,
                            insp.exif.len(),
                            if insp.has_gps_metadata { "present" } else { "none" }
                        ));
                        let art = WorkspaceArtifact {
                            id: format!("photolab-{}", item.id),
                            case_id: case_id.to_string(),
                            kind: ArtifactKind::PhotoLab,
                            title: format!("Photo Lab · {}", item.original_filename),
                            evidence_id: Some(item.id.clone()),
                            payload_json: serde_json::json!({
                                "evidenceId": item.id,
                                "inspection": insp,
                            }),
                            created_at: now,
                            updated_at: now,
                        };
                        let _ = self.storage.db.upsert_workspace_artifact(&art);
                        opened_artifacts.push(art);
                    }

                    // Run local OCR on image automatically
                    let t_ocr = Instant::now();
                    if let Ok(page) = self.ocr_router.recognize_image_bytes(&bytes, 1) {
                        let word_count = page.lines.iter().map(|l| l.words.len() as u32).sum();
                        let ocr_doc = OcrDocumentResult {
                            evidence_id: item.id.clone(),
                            case_id: case_id.to_string(),
                            engine: page.engine.clone(),
                            total_duration_ms: t_ocr.elapsed().as_millis() as u64,
                            page_count: 1,
                            word_count,
                            pages: vec![page.clone()],
                            completed_at: Utc::now(),
                        };
                        let _ = self.storage.db.save_ocr_result(&ocr_doc);
                        let court_sealed = item
                            .metadata_json
                            .get("courtSealed")
                            .and_then(serde_json::Value::as_bool)
                            .unwrap_or(false);
                        let _ = self.storage.search.index_ocr_pages_with_policy(
                            case_id,
                            &item.id,
                            &item.original_filename,
                            &item.source_attribution,
                            item.sensitivity,
                            court_sealed,
                            &ocr_doc.pages,
                        );
                        let _ = self.storage.db.update_evidence_analysis(
                            &item.id,
                            OcrStatus::Completed,
                            None,
                            &item.metadata_json,
                        );
                        let _ = self.storage.db.append_custody_event(
                            case_id,
                            &item.id,
                            "ocr_completed",
                            &ctx.actor_id,
                            &format!(
                                "engine={} words={word_count} ms={}",
                                ocr_doc.engine, ocr_doc.total_duration_ms
                            ),
                        );
                        steps.push(ExecutionStep {
                            id: Uuid::new_v4().to_string(),
                            label: format!("Local OCR: {}", item.original_filename),
                            engine: ocr_doc.engine.clone(),
                            status: "done".to_string(),
                            duration_ms: ocr_doc.total_duration_ms,
                            detail: Some(format!(
                                "{word_count} words extracted & indexed in Tantivy"
                            )),
                        });
                        excerpts.push(EvidenceExcerpt {
                            evidence_id: item.id.clone(),
                            label: item.original_filename.clone(),
                            sensitivity: item.sensitivity,
                            content: page.full_text.clone(),
                        });
                        if !page.full_text.trim().is_empty() {
                            let preview: String = page.full_text.chars().take(180).collect();
                            summary_lines.push(format!(
                                "  - OCR ({}, {} ms, {word_count} words): \"{}\"",
                                ocr_doc.engine,
                                ocr_doc.total_duration_ms,
                                preview.replace('\n', " ")
                            ));
                        }
                        let art = WorkspaceArtifact {
                            id: format!("ocr-{}", item.id),
                            case_id: case_id.to_string(),
                            kind: ArtifactKind::OcrInspector,
                            title: format!("OCR · {}", item.original_filename),
                            evidence_id: Some(item.id.clone()),
                            payload_json: serde_json::to_value(&ocr_doc)
                                .unwrap_or(serde_json::json!({})),
                            created_at: now,
                            updated_at: now,
                        };
                        let _ = self.storage.db.upsert_workspace_artifact(&art);
                        opened_artifacts.push(art);
                    }
                }
                MediaKind::Pdf | MediaKind::Document | MediaKind::Spreadsheet | MediaKind::Text => {
                    let t0 = Instant::now();
                    if let Ok(doc) = extract_document(
                        &bytes,
                        &item.original_filename,
                        &item.mime_type,
                        &self.ocr_router,
                    ) {
                        let word_count: u32 = doc
                            .pages
                            .iter()
                            .map(|p| p.full_text.split_whitespace().count() as u32)
                            .sum();
                        let ocr_doc = OcrDocumentResult {
                            evidence_id: item.id.clone(),
                            case_id: case_id.to_string(),
                            engine: if doc.ocr_pages_run > 0 {
                                format!("hybrid+ocr({}p)", doc.ocr_pages_run)
                            } else {
                                "embedded-extractor".to_string()
                            },
                            total_duration_ms: t0.elapsed().as_millis() as u64,
                            page_count: doc.page_count,
                            word_count,
                            pages: doc.pages.clone(),
                            completed_at: Utc::now(),
                        };
                        let _ = self.storage.db.save_ocr_result(&ocr_doc);
                        let court_sealed = item
                            .metadata_json
                            .get("courtSealed")
                            .and_then(serde_json::Value::as_bool)
                            .unwrap_or(false);
                        let _ = self.storage.search.index_ocr_pages_with_policy(
                            case_id,
                            &item.id,
                            &item.original_filename,
                            &item.source_attribution,
                            item.sensitivity,
                            court_sealed,
                            &ocr_doc.pages,
                        );
                        let mut doc_meta = item.metadata_json.clone();
                        if let Some(obj) = doc_meta.as_object_mut() {
                            obj.insert(
                                "entityHints".to_string(),
                                serde_json::to_value(&doc.entity_hints)
                                    .unwrap_or(serde_json::json!([])),
                            );
                            obj.insert(
                                "pdfWarnings".to_string(),
                                serde_json::to_value(&doc.pdf_warnings)
                                    .unwrap_or(serde_json::json!([])),
                            );
                            obj.insert(
                                "tables".to_string(),
                                serde_json::to_value(&doc.tables).unwrap_or(serde_json::json!([])),
                            );
                        }
                        let _ = self.storage.db.update_evidence_analysis(
                            &item.id,
                            OcrStatus::Completed,
                            None,
                            &doc_meta,
                        );
                        steps.push(ExecutionStep {
                            id: Uuid::new_v4().to_string(),
                            label: format!("Document intel: {}", item.original_filename),
                            engine: ocr_doc.engine.clone(),
                            status: "done".to_string(),
                            duration_ms: ocr_doc.total_duration_ms,
                            detail: Some(format!(
                                "{} pages, {word_count} words, {} entity hints (reported), {} pdf warnings",
                                doc.page_count,
                                doc.entity_hints.len(),
                                doc.pdf_warnings.len()
                            )),
                        });
                        let combined_text: String = doc
                            .pages
                            .iter()
                            .map(|p| p.full_text.as_str())
                            .collect::<Vec<_>>()
                            .join("\n");
                        let scan = scan_untrusted_evidence(&combined_text);
                        if scan.suspicious {
                            steps.push(ExecutionStep {
                                id: Uuid::new_v4().to_string(),
                                label: format!("Security scan alert: {}", item.original_filename),
                                engine: "investigate-core/policy".to_string(),
                                status: "done".to_string(),
                                duration_ms: 0,
                                detail: Some(format!(
                                    "Injection signal(s): {}",
                                    scan.signals.join(", ")
                                )),
                            });
                            summary_lines.push(format!(
                                "  - **Security Alert** (`{}`): suspicious prompt-injection signal(s): `{}` (quarantined).",
                                item.original_filename,
                                scan.signals.join(", ")
                            ));
                        }
                        for warning in &doc.pdf_warnings {
                            let is_high_risk = warning
                                .flags
                                .iter()
                                .any(|f| f == "numeric_mismatch" || f == "hidden_injection_signal");
                            if is_high_risk {
                                let finding = FindingRecord {
                                    id: Uuid::new_v4().to_string(),
                                    case_id: case_id.to_string(),
                                    summary: format!(
                                        "PDF visual/text discrepancy on {} p.{}: embedded stream diverged from visual OCR (flags: {}). Selected source: {}. Human review required before relying on extracted figures.",
                                        item.original_filename,
                                        warning.page_number,
                                        warning.flags.join(", "),
                                        warning.chosen_source
                                    ),
                                    epistemic_status: EpistemicStatus::Conflicting,
                                    evidence_ids: vec![item.id.clone()],
                                    methodology: "pdf-dual-layer-guardrail".to_string(),
                                    created_by: ctx.actor_id.clone(),
                                    requires_human_review: true,
                                    created_at: now,
                                };
                                let _ = self.storage.db.insert_finding(&finding);
                                summary_lines.push(format!(
                                    "  - **Conflicting PDF Layer** (`{}` p.{}): flags `{}` -> preferred `{}`.",
                                    item.original_filename,
                                    warning.page_number,
                                    warning.flags.join(", "),
                                    warning.chosen_source
                                ));
                            }
                        }
                        excerpts.push(EvidenceExcerpt {
                            evidence_id: item.id.clone(),
                            label: item.original_filename.clone(),
                            sensitivity: item.sensitivity,
                            content: combined_text,
                        });
                        summary_lines.push(format!(
                            "- **{}** [{}]: {} page(s), {word_count} words, {} OCR fallback page(s), {} deterministic entity hint(s) (tagged `reported`), {} PDF warning(s).",
                            item.original_filename,
                            item.media_kind.as_str(),
                            doc.page_count,
                            doc.ocr_pages_run,
                            doc.entity_hints.len(),
                            doc.pdf_warnings.len()
                        ));
                        let art = WorkspaceArtifact {
                            id: format!("ocr-{}", item.id),
                            case_id: case_id.to_string(),
                            kind: ArtifactKind::OcrInspector,
                            title: format!("Document · {}", item.original_filename),
                            evidence_id: Some(item.id.clone()),
                            payload_json: serde_json::json!({
                                "ocr": ocr_doc,
                                "entityHints": doc.entity_hints,
                                "pdfWarnings": doc.pdf_warnings,
                                "tables": doc.tables,
                            }),
                            created_at: now,
                            updated_at: now,
                        };
                        let _ = self.storage.db.upsert_workspace_artifact(&art);
                        opened_artifacts.push(art);
                    }
                }
                MediaKind::Video | MediaKind::Audio => {
                    let t0 = Instant::now();
                    if let Ok(full_path) =
                        self.storage.vault.resolve_vault_path(&item.vault_rel_path)
                    {
                        if let Ok(probe) = probe_media(&full_path) {
                            steps.push(ExecutionStep {
                                id: Uuid::new_v4().to_string(),
                                label: format!(
                                    "FFprobe forensic inspection: {}",
                                    item.original_filename
                                ),
                                engine: "ffprobe".to_string(),
                                status: "done".to_string(),
                                duration_ms: t0.elapsed().as_millis() as u64,
                                detail: Some(format!(
                                    "{} stream(s), {} timestamp conflict(s)",
                                    probe.streams.len(),
                                    probe.timestamp_conflicts.len()
                                )),
                            });
                            summary_lines.push(format!(
                                "- **{}** [media]: format `{}`, {} stream(s), {} timestamp conflict(s) flagged.",
                                item.original_filename,
                                probe.format_name,
                                probe.streams.len(),
                                probe.timestamp_conflicts.len()
                            ));
                            let art = WorkspaceArtifact {
                                id: format!("media-{}", item.id),
                                case_id: case_id.to_string(),
                                kind: ArtifactKind::MediaProbe,
                                title: format!("Media · {}", item.original_filename),
                                evidence_id: Some(item.id.clone()),
                                payload_json: serde_json::to_value(&probe)
                                    .unwrap_or(serde_json::json!({})),
                                created_at: now,
                                updated_at: now,
                            };
                            let _ = self.storage.db.upsert_workspace_artifact(&art);
                            opened_artifacts.push(art);
                        }
                    }
                }
                MediaKind::Binary => {
                    summary_lines.push(format!(
                        "- **{}** [binary]: sealed in immutable vault (BLAKE3 `{}…`).",
                        item.original_filename,
                        &item.blake3_hex[..12.min(item.blake3_hex.len())]
                    ));
                }
            }
        }

        // 2. Automatic integrity / custody verification when requested
        if wants_integrity
            || opened_artifacts.is_empty() && !case_evidence.is_empty() && wants_integrity
        {
            let t0 = Instant::now();
            let checks: Vec<_> = case_evidence
                .iter()
                .map(|ev| {
                    self.storage.vault.verify_file_integrity(
                        &ev.id,
                        &ev.original_filename,
                        &ev.vault_rel_path,
                        &ev.blake3_hex,
                        &ev.sha256_hex,
                    )
                })
                .collect();
            let chain = self.storage.db.verify_custody_chain(case_id)?;
            let passed = checks.iter().filter(|c| c.ok).count();
            integrity_verified = passed == checks.len() && chain.valid;
            trusted_obs_lines.push(format!(
                "vault_integrity: {passed}/{} passed, custody_chain_valid={}, events={}",
                checks.len(),
                chain.valid,
                chain.event_count
            ));
            steps.push(ExecutionStep {
                id: Uuid::new_v4().to_string(),
                label: "Verify vault BLAKE3/SHA-256 & custody chain".to_string(),
                engine: "investigate-storage".to_string(),
                status: if passed == checks.len() && chain.valid {
                    "done".to_string()
                } else {
                    "warning".to_string()
                },
                duration_ms: t0.elapsed().as_millis() as u64,
                detail: Some(format!(
                    "{passed}/{} files verified · chain valid={}",
                    checks.len(),
                    chain.valid
                )),
            });
            summary_lines.push(format!(
                "- **Vault integrity check**: {passed}/{} sealed originals match BLAKE3 + SHA-256; custody hash-chain valid: `{}` ({} events).",
                checks.len(),
                chain.valid,
                chain.event_count
            ));
            let art = WorkspaceArtifact {
                id: format!("vault-{case_id}"),
                case_id: case_id.to_string(),
                kind: ArtifactKind::CustodyVault,
                title: "Custody & Integrity".to_string(),
                evidence_id: None,
                payload_json: serde_json::json!({
                    "checks": checks,
                    "chainVerification": chain,
                }),
                created_at: now,
                updated_at: now,
            };
            let _ = self.storage.db.upsert_workspace_artifact(&art);
            opened_artifacts.push(art);
        }

        // 3. Automatic Tantivy full-text search across indexed case evidence
        on_progress(ProgressEvent {
            job_id: job_id.clone(),
            phase: "search".to_string(),
            completed: 3,
            total: 4,
            message: "Querying case Tantivy full-text index".to_string(),
            done: false,
        });
        let search_filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from([case_id.to_string()]),
            max_sensitivity_rank: if ctx.biometric_authorized {
                SensitivityLevel::BiometricRestricted.rank()
            } else {
                SensitivityLevel::Restricted.rank()
            },
            allow_court_sealed: false,
            required_policy_epoch: Some(turn_epoch),
        };
        let search_resp = self
            .storage
            .search
            .search_authorized(&search_filter, prompt, 12)?;
        if search_resp.dense_truncated {
            steps.push(ExecutionStep {
                id: Uuid::new_v4().to_string(),
                label: "Semantic search lane capped".to_string(),
                engine: "tantivy".to_string(),
                status: "warning".to_string(),
                duration_ms: 0,
                detail: Some(
                    "Authorized corpus exceeded the dense scan cap; results may be partial."
                        .to_string(),
                ),
            });
            summary_lines.push(
                "- **Semantic search lane capped**: authorized corpus exceeded the dense scan cap; results may be partial."
                    .to_string(),
            );
            trusted_obs_lines.push("tantivy_dense_truncated=true".to_string());
        }
        if search_resp.total_hits > 0 || search_resp.dense_truncated {
            if search_resp.total_hits > 0 {
                steps.push(ExecutionStep {
                    id: Uuid::new_v4().to_string(),
                    label: "Tantivy full-text case search".to_string(),
                    engine: "tantivy".to_string(),
                    status: "done".to_string(),
                    duration_ms: search_resp.latency_us / 1000,
                    detail: Some(format!(
                        "{} hit(s) in {} µs",
                        search_resp.total_hits, search_resp.latency_us
                    )),
                });
                summary_lines.push(format!(
                    "- **Tantivy search** ({} µs): {} matching page(s) in this case.",
                    search_resp.latency_us, search_resp.total_hits
                ));
                trusted_obs_lines.push(format!(
                    "tantivy_search: {} hit(s) in {} us",
                    search_resp.total_hits, search_resp.latency_us
                ));
                for hit in search_resp.hits.iter().take(4) {
                    if !citations.contains(&hit.evidence_id) {
                        citations.push(hit.evidence_id.clone());
                    }
                    summary_lines.push(format!(
                        "  - `{}` p.{}: {}",
                        hit.title, hit.page_number, hit.snippet
                    ));
                    let sens = case_evidence
                        .iter()
                        .find(|e| e.id == hit.evidence_id)
                        .map(|e| e.sensitivity)
                        .unwrap_or(investigate_core::SensitivityLevel::Restricted);
                    excerpts.push(EvidenceExcerpt {
                        evidence_id: hit.evidence_id.clone(),
                        label: hit.title.clone(),
                        sensitivity: sens,
                        content: hit.snippet.clone(),
                    });
                }
            }
            let has_biometric_context = target_items
                .iter()
                .any(|e| e.sensitivity == SensitivityLevel::BiometricRestricted)
                || search_resp.hits.iter().any(|h| {
                    case_evidence.iter().any(|e| {
                        e.id == h.evidence_id
                            && e.sensitivity == SensitivityLevel::BiometricRestricted
                    })
                });
            let mut payload_json =
                serde_json::to_value(&search_resp).unwrap_or(serde_json::json!({}));
            if has_biometric_context {
                for item in &target_items {
                    if item.sensitivity == SensitivityLevel::BiometricRestricted {
                        if !citations.contains(&item.id) {
                            citations.push(item.id.clone());
                        }
                        if !user_message.citations.contains(&item.id) {
                            user_message.citations.push(item.id.clone());
                        }
                    }
                }
                for hit in &search_resp.hits {
                    if case_evidence.iter().any(|e| {
                        e.id == hit.evidence_id
                            && e.sensitivity == SensitivityLevel::BiometricRestricted
                    }) {
                        if !citations.contains(&hit.evidence_id) {
                            citations.push(hit.evidence_id.clone());
                        }
                        if !user_message.citations.contains(&hit.evidence_id) {
                            user_message.citations.push(hit.evidence_id.clone());
                        }
                    }
                }
                if let Some(obj) = payload_json.as_object_mut() {
                    obj.insert("biometricContext".to_string(), serde_json::json!(true));
                }
            }
            let art = WorkspaceArtifact {
                id: format!("search-{case_id}"),
                case_id: case_id.to_string(),
                kind: ArtifactKind::SearchResults,
                title: if search_resp.dense_truncated {
                    format!("Search · {} hits (partial)", search_resp.total_hits)
                } else {
                    format!("Search · {} hits", search_resp.total_hits)
                },
                evidence_id: None,
                payload_json,
                created_at: now,
                updated_at: now,
            };
            let _ = self.storage.db.upsert_workspace_artifact(&art);
            opened_artifacts.push(art);
        }

        let mut has_conflict = false;
        if let Some(premise) = detect_contra_factual_premise(prompt, &excerpts) {
            has_conflict = true;
            steps.push(ExecutionStep {
                id: Uuid::new_v4().to_string(),
                label: "Contra-factual premise check".to_string(),
                engine: "investigate-harness/contradiction".to_string(),
                status: "warning".to_string(),
                duration_ms: 0,
                detail: Some(premise.reason.clone()),
            });
            summary_lines.insert(
                0,
                format!(
                    "[Contra-Factual Premise Check] {} (record: `{}`)",
                    premise.reason, premise.evidence_id
                ),
            );
        }
        let cross_conflicts = detect_cross_document_conflicts(&excerpts);
        for conflict in &cross_conflicts {
            has_conflict = true;
            steps.push(ExecutionStep {
                id: Uuid::new_v4().to_string(),
                label: "Cross-document conflict detected".to_string(),
                engine: "investigate-harness/contradiction".to_string(),
                status: "warning".to_string(),
                duration_ms: 0,
                detail: Some(conflict.detail.clone()),
            });
            summary_lines.insert(0, format!("[Cross-Document Conflict] {}", conflict.detail));
            let _ = self.storage.db.insert_finding(&FindingRecord {
                id: Uuid::new_v4().to_string(),
                case_id: case_id.to_string(),
                summary: conflict.detail.clone(),
                epistemic_status: EpistemicStatus::Conflicting,
                evidence_ids: vec![
                    conflict.evidence_a_id.clone(),
                    conflict.evidence_b_id.clone(),
                ],
                methodology: "deterministic-contradiction-sweep".to_string(),
                created_by: ctx.actor_id.clone(),
                requires_human_review: true,
                created_at: Utc::now(),
            });
        }

        let deterministic_summary = if summary_lines.is_empty() {
            format!(
                "No matching indexed evidence was found for that query yet. This case currently holds {} sealed evidence item(s). Attach images, PDFs, DOCX, spreadsheets, or media clips to run local hashing, OCR, metadata inspection, and Tantivy indexing automatically.",
                case_evidence.len()
            )
        } else {
            format!(
                "Deterministic Rust evidence analysis complete ({} step(s)):\n\n{}\n\nAll automated extractions are tagged as `reported` or `verified` by cryptographic digest. Consequential investigative conclusions require human review.",
                steps.len(),
                summary_lines.join("\n")
            )
        };

        let trusted_observations = {
            let mut obs = vec![format!(
                "case_evidence_count={}, analyzed_targets={}, steps_completed={}, conflict_flagged={has_conflict}",
                case_evidence.len(),
                target_items.len(),
                steps.len()
            )];
            for item in &target_items {
                obs.push(format!(
                    "target id={} kind={} bytes={} blake3_prefix={}",
                    item.id,
                    item.media_kind.as_str(),
                    item.byte_size,
                    &item.blake3_hex[..12.min(item.blake3_hex.len())]
                ));
            }
            obs.extend(trusted_obs_lines);
            obs.join("\n")
        };

        let mut outbound_sensitivities = vec![case_record.sensitivity];
        for item in &target_items {
            outbound_sensitivities.push(item.sensitivity);
        }

        if turn_epoch != self.storage.search.policy_epoch() {
            return Err(CoreError::Unauthorized("stale_policy_epoch".to_string()));
        }

        let synthesis = synthesize_with_policy(
            ctx,
            case_id,
            provider_config,
            api_key,
            prompt,
            &excerpts,
            &outbound_sensitivities,
            &deterministic_summary,
            &trusted_observations,
        )
        .await?;

        if turn_epoch != self.storage.search.policy_epoch() {
            return Err(CoreError::Unauthorized("stale_policy_epoch".to_string()));
        }

        let epistemic = if has_conflict || !synthesis.citation_verification.all_verified {
            EpistemicStatus::Conflicting
        } else if synthesis.provider_used == "deterministic-rust-local"
            && wants_integrity
            && integrity_verified
            && synthesis.policy_note.is_none()
        {
            EpistemicStatus::Verified
        } else if !citations.is_empty() {
            EpistemicStatus::Reported
        } else {
            EpistemicStatus::Unknown
        };

        let assistant_message = ChatMessage {
            id: Uuid::new_v4().to_string(),
            conversation_id: conversation_id.to_string(),
            role: "assistant".to_string(),
            content: synthesis.text.clone(),
            steps,
            citations: citations.clone(),
            epistemic_status: Some(epistemic),
            created_at: Utc::now(),
        };
        self.storage.db.append_message(&user_message)?;
        self.storage.db.append_message(&assistant_message)?;

        if !citations.is_empty() {
            let _ = self.storage.db.insert_finding(&FindingRecord {
                id: Uuid::new_v4().to_string(),
                case_id: case_id.to_string(),
                summary: assistant_message.content.chars().take(280).collect(),
                epistemic_status: epistemic,
                evidence_ids: citations.clone(),
                methodology: synthesis.provider_used.clone(),
                created_by: ctx.actor_id.clone(),
                requires_human_review: true,
                created_at: Utc::now(),
            });
        }

        let _ = self.storage.db.append_audit_record(
            Some(case_id),
            &ctx.actor_id,
            "harness_turn",
            conversation_id,
            if synthesis.policy_blocked_external {
                "policy_blocked_external"
            } else {
                "ok"
            },
            serde_json::json!({
                "provider": synthesis.provider_used,
                "artifactsOpened": opened_artifacts.len(),
                "citations": citations.len(),
            }),
        );

        on_progress(ProgressEvent {
            job_id,
            phase: "complete".to_string(),
            completed: 4,
            total: 4,
            message: format!(
                "Completed via {} ({} artifact tab(s) updated)",
                synthesis.provider_used,
                opened_artifacts.len()
            ),
            done: true,
        });

        Ok(HarnessRunResponse {
            user_message,
            assistant_message,
            opened_artifacts,
            provider_used: synthesis.provider_used,
            policy_blocked_external: synthesis.policy_blocked_external,
        })
    }
}
