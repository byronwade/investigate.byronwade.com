pub mod db;
pub mod search;
pub mod vault;

use std::path::Path;
use std::sync::Arc;

use investigate_core::CoreResult;

pub use db::{ChainVerificationResult, CustodyManifest, Database, Fre902CertificationSummary};
pub use search::{
    build_deterministic_embedding, chunk_page_with_breadcrumbs, cosine_similarity,
    extract_exact_identifiers, IndexDocument, SearchAuthFilter, SearchHit, SearchIndex,
    SearchResponse,
};
pub use vault::{EvidenceVault, IntegrityCheckItem, VaultWriteResult};

/// Unified local storage engine combining SQLite WAL, immutable Evidence Vault, and Tantivy FTS.
#[derive(Clone)]
pub struct Storage {
    pub db: Arc<Database>,
    pub vault: Arc<EvidenceVault>,
    pub search: Arc<SearchIndex>,
}

impl Storage {
    pub fn open(data_dir: &Path) -> CoreResult<Self> {
        let db = Arc::new(Database::open(&data_dir.join("investigate.sqlite3"))?);
        let vault = Arc::new(EvidenceVault::open(data_dir.join("vault"))?);
        let search = Arc::new(SearchIndex::open_with_db_migration(
            &data_dir.join("tantivy_index"),
            &db,
        )?);
        Ok(Self { db, vault, search })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::fs;
    use std::time::Instant;

    use super::*;
    use investigate_core::{OcrLine, OcrPageResult};

    #[test]
    fn vault_should_deduplicate_and_detect_tampering() {
        let dir = tempfile::tempdir().unwrap();
        let vault = EvidenceVault::open(dir.path().join("vault")).unwrap();
        let payload = b"immutable forensic record 2026";

        let w1 = vault.ingest_bytes(payload).unwrap();
        let w2 = vault.ingest_bytes(payload).unwrap();
        assert!(!w1.deduplicated);
        assert!(w2.deduplicated);
        assert_eq!(w1.blake3_hex, w2.blake3_hex);
        assert_eq!(w1.sha256_hex, w2.sha256_hex);

        let ok = vault.verify_file_integrity(
            "ev-1",
            "note.txt",
            &w1.rel_path,
            &w1.blake3_hex,
            &w1.sha256_hex,
        );
        assert!(ok.ok);

        let full = vault.resolve_vault_path(&w1.rel_path).unwrap();
        let mut perms = fs::metadata(&full).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perms.set_readonly(false);
        fs::set_permissions(&full, perms).unwrap();
        fs::write(&full, b"tampered forensic record 2026!").unwrap();

        let bad = vault.verify_file_integrity(
            "ev-1",
            "note.txt",
            &w1.rel_path,
            &w1.blake3_hex,
            &w1.sha256_hex,
        );
        assert!(!bad.ok);
    }

    #[test]
    fn vault_should_reject_path_traversal() {
        let dir = tempfile::tempdir().unwrap();
        let vault = EvidenceVault::open(dir.path().join("vault")).unwrap();
        let err = vault.resolve_vault_path("../secret.txt");
        assert!(err.is_err());
    }

    #[test]
    fn db_custody_chain_should_detect_tampering() {
        let db = Database::open_in_memory().unwrap();
        let e1 = db
            .append_custody_event("case-northridge-demo", "ev-1", "ingest", "det-1", "sealed")
            .unwrap();
        db.append_custody_event("case-northridge-demo", "ev-1", "ocr", "engine", "ok")
            .unwrap();

        assert!(
            db.verify_custody_chain("case-northridge-demo")
                .unwrap()
                .valid
        );
        db.tamper_custody_note_for_test(e1.seq, "altered note")
            .unwrap();
        let res = db.verify_custody_chain("case-northridge-demo").unwrap();
        assert!(!res.valid);
        assert_eq!(res.broken_at_seq, Some(e1.seq));
    }

    #[test]
    fn search_index_should_scope_results_to_case() {
        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        idx.index_ocr_pages(
            "case-a",
            "ev-a",
            "manifest.pdf",
            "Manifest A",
            &[OcrPageResult {
                page_number: 1,
                width: 800,
                height: 600,
                engine: "test".to_string(),
                extraction_method: "ocr".to_string(),
                duration_ms: 5,
                text_angle_deg: None,
                full_text: "Container ZXQ-9914 departed Northridge Pier 4".to_string(),
                lines: Vec::<OcrLine>::new(),
            }],
        )
        .unwrap();
        idx.index_text_document(&IndexDocument {
            doc_id: "ev-b:p1",
            case_id: "case-b",
            evidence_id: "ev-b",
            kind: "text",
            title: "other.txt",
            body: "Container ZXQ-9914 different case",
            page_number: 1,
            source_label: "Other",
        })
        .unwrap();

        let hits = idx.search(Some("case-a"), "ZXQ-9914", 10).unwrap();
        assert_eq!(hits.total_hits, 1);
        assert_eq!(hits.hits[0].evidence_id, "ev-a");
    }

    #[test]
    #[ignore = "release performance benchmark"]
    fn bench_hashing_and_tantivy_search() {
        let dir = tempfile::tempdir().unwrap();
        let vault = EvidenceVault::open(dir.path().join("vault")).unwrap();
        let payload = vec![0xA5_u8; 32 * 1024 * 1024]; // 32 MiB
        let t0 = Instant::now();
        let res = vault.ingest_bytes(&payload).unwrap();
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let mb_s = 32.0 / t0.elapsed().as_secs_f64();
        println!(
            "BENCH vault dual-hash (BLAKE3+SHA256) + write 32 MiB: {:.2} ms ({:.1} MB/s) b3={}",
            ms,
            mb_s,
            &res.blake3_hex[..12]
        );

        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        for i in 0..200_u64 {
            let doc_id = format!("doc-{i}");
            let ev_id = format!("ev-{i}");
            let title = format!("Exhibit {i}");
            let body = format!(
                "Harbor vessel manifest serial {i} pier four container delta cargo verified inspection note"
            );
            idx.index_text_document(&IndexDocument {
                doc_id: &doc_id,
                case_id: "case-bench",
                evidence_id: &ev_id,
                kind: "ocr_page",
                title: &title,
                body: &body,
                page_number: 1,
                source_label: "bench",
            })
            .unwrap();
        }
        let resp = idx
            .search(Some("case-bench"), "manifest container 142", 10)
            .unwrap();
        println!(
            "BENCH tantivy search (200 docs): {} us, {} hits",
            resp.latency_us, resp.total_hits
        );
        assert!(resp.total_hits >= 1);
    }

    #[test]
    fn search_should_prefilter_cases_sensitivity_and_policy_epoch() {
        use investigate_core::{CoreError, SensitivityLevel};
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();

        // 80% unauthorized-case skew matching identical query terms
        for i in 0..8_u32 {
            let doc_id = format!("other-{i}");
            let ev_id = format!("ev-other-{i}");
            idx.index_text_document_with_policy(
                &IndexDocument {
                    doc_id: &doc_id,
                    case_id: "case-other",
                    evidence_id: &ev_id,
                    kind: "text",
                    title: "Secret Note",
                    body: "Northridge corruption wire northridge wire transfer",
                    page_number: 1,
                    source_label: "other",
                },
                SensitivityLevel::Confidential,
                false,
            )
            .unwrap();
        }
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "open-1",
                case_id: "case-a",
                evidence_id: "ev-open-1",
                kind: "text",
                title: "Open Invoice",
                body: "Northridge corruption wire transfer review appendix",
                page_number: 1,
                source_label: "open",
            },
            SensitivityLevel::Internal,
            false,
        )
        .unwrap();
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "bio-1",
                case_id: "case-a",
                evidence_id: "ev-bio-1",
                kind: "text",
                title: "Biometric Face Scan",
                body: "Northridge corruption wire biometric template",
                page_number: 1,
                source_label: "bio",
            },
            SensitivityLevel::BiometricRestricted,
            false,
        )
        .unwrap();

        let filter_no_bio = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-a".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(idx.policy_epoch()),
        };
        let resp = idx
            .search_authorized(&filter_no_bio, "northridge corruption wire", 5)
            .unwrap();
        assert_eq!(resp.total_hits, 1);
        assert_eq!(resp.hits[0].evidence_id, "ev-open-1");

        let filter_with_bio = SearchAuthFilter {
            max_sensitivity_rank: SensitivityLevel::BiometricRestricted.rank(),
            ..filter_no_bio.clone()
        };
        let resp_bio = idx
            .search_authorized(&filter_with_bio, "northridge corruption wire", 5)
            .unwrap();
        assert_eq!(resp_bio.total_hits, 2);

        idx.bump_policy_epoch();
        let stale = idx.search_authorized(&filter_no_bio, "northridge", 5);
        assert!(matches!(stale, Err(CoreError::Unauthorized(_))));
    }

    #[test]
    fn search_should_boost_exact_identifiers_via_rrf_over_prose_noise() {
        use investigate_core::SensitivityLevel;
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        for i in 0..10_u32 {
            let doc_id = format!("noise-{i}");
            let ev_id = format!("ev-noise-{i}");
            idx.index_text_document_with_policy(
                &IndexDocument {
                    doc_id: &doc_id,
                    case_id: "case-a",
                    evidence_id: &ev_id,
                    kind: "text",
                    title: "Award Note",
                    body: "Invoice award vote sequence invoice award vote sequence",
                    page_number: 1,
                    source_label: "noise",
                },
                SensitivityLevel::Internal,
                false,
            )
            .unwrap();
        }
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "target-id",
                case_id: "case-a",
                evidence_id: "ev-de-1183",
                kind: "text",
                title: "Vendor Invoice DE-1183",
                body: "Case 245D-CG-3881127 dated before award vote.",
                page_number: 1,
                source_label: "invoice",
            },
            SensitivityLevel::Internal,
            false,
        )
        .unwrap();

        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-a".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: None,
        };
        let resp = idx
            .search_authorized(&filter, "DE-1183 invoice award vote", 5)
            .unwrap();
        assert_eq!(resp.hits[0].evidence_id, "ev-de-1183");
    }

    #[test]
    fn db_audit_chain_should_verify_and_detect_tampering() {
        let db = Database::open_in_memory().unwrap();
        let rec1 = db
            .append_audit_record(
                Some("case-northridge-demo"),
                "det-1",
                "record_human_review",
                "msg-1",
                "ok",
                serde_json::json!({ "verified": true }),
            )
            .unwrap();
        db.append_audit_record(
            Some("case-northridge-demo"),
            "det-1",
            "export_custody_manifest",
            "case-northridge-demo",
            "ok",
            serde_json::json!({}),
        )
        .unwrap();

        let ok = db.verify_audit_chain().unwrap();
        assert!(ok.valid);
        assert!(ok.event_count >= 2);

        db.tamper_audit_action_for_test(rec1.seq, "forged_action")
            .unwrap();
        let broken = db.verify_audit_chain().unwrap();
        assert!(!broken.valid);
        assert_eq!(broken.broken_at_seq, Some(rec1.seq));
    }

    #[test]
    fn export_custody_manifest_and_case_uco_should_include_merkle_roots_and_findings() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EpistemicStatus, EvidenceItem, FindingRecord, MediaKind, OcrStatus,
            SensitivityLevel,
        };

        let db = Database::open_in_memory().unwrap();
        let now = Utc::now();
        let case_id = "case-northridge-demo";
        db.insert_evidence(&EvidenceItem {
            id: "ev-merkle-1".to_string(),
            case_id: case_id.to_string(),
            original_filename: "invoice.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 2048,
            blake3_hex: "1".repeat(64),
            sha256_hex: "2".repeat(64),
            vault_rel_path: "originals/11/abc".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "synthetic test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.append_custody_event(case_id, "ev-merkle-1", "ingest", "det-1", "sealed")
            .unwrap();
        db.insert_finding(&FindingRecord {
            id: "find-1".to_string(),
            case_id: case_id.to_string(),
            summary: "Verified invoice total against primary scan pixels.".to_string(),
            epistemic_status: EpistemicStatus::Verified,
            evidence_ids: vec!["ev-merkle-1".to_string()],
            methodology: "cognitive-forcing-human-review".to_string(),
            created_by: "det-1".to_string(),
            requires_human_review: false,
            created_at: now,
        })
        .unwrap();

        let m1 = db.export_custody_manifest(case_id).unwrap();
        let m2 = db.export_custody_manifest(case_id).unwrap();
        assert_eq!(m1.evidence_merkle_root_sha256.len(), 64);
        assert_eq!(m1.custody_merkle_root_sha256.len(), 64);
        assert_eq!(
            m1.evidence_merkle_root_sha256,
            m2.evidence_merkle_root_sha256
        );
        assert_eq!(m1.custody_merkle_root_sha256, m2.custody_merkle_root_sha256);
        assert_eq!(m1.findings.len(), 1);
        assert_eq!(m1.fre_902_certification.rule_basis, "FRE 902(13)/(14)");
        assert!(m1.fre_902_certification.custody_chain_valid);
        assert!(m1.fre_902_certification.audit_chain_valid);
        assert_eq!(m1.fre_902_certification.evidence_count, 1);

        let jsonld = db.export_case_uco_jsonld(case_id).unwrap();
        assert!(jsonld.get("@context").is_some());
        let graph = jsonld
            .get("@graph")
            .and_then(serde_json::Value::as_array)
            .unwrap();
        let types: Vec<&str> = graph
            .iter()
            .filter_map(|node| node.get("@type").and_then(serde_json::Value::as_str))
            .collect();
        assert!(types.contains(&"case-investigation:Investigation"));
        assert!(types.contains(&"uco-observable:File"));
        assert!(types.contains(&"case-investigation:InvestigativeAction"));
        assert!(types.contains(&"uco-core:Annotation"));
    }

    #[test]
    fn search_should_retrieve_paraphrased_records_via_lane3_dense_rrf_without_acl_leak() {
        use investigate_core::SensitivityLevel;
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "auth-1",
                case_id: "case-a",
                evidence_id: "ev-auth-1",
                kind: "text",
                title: "Harbor Wire Invoice",
                body: "Harbor wire invoice settlement for Pier 4 berth.",
                page_number: 1,
                source_label: "authorized",
            },
            SensitivityLevel::Internal,
            false,
        )
        .unwrap();
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "other-case",
                case_id: "case-b",
                evidence_id: "ev-other",
                kind: "text",
                title: "Maritime Payment Record",
                body: "Maritime payment record exact match in another case.",
                page_number: 1,
                source_label: "other",
            },
            SensitivityLevel::Internal,
            false,
        )
        .unwrap();
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "bio-sealed",
                case_id: "case-a",
                evidence_id: "ev-bio",
                kind: "text",
                title: "Maritime Payment Record",
                body: "Maritime payment record restricted biometric template.",
                page_number: 1,
                source_label: "bio",
            },
            SensitivityLevel::BiometricRestricted,
            false,
        )
        .unwrap();
        idx.index_text_document_with_policy(
            &IndexDocument {
                doc_id: "court-sealed",
                case_id: "case-a",
                evidence_id: "ev-sealed",
                kind: "text",
                title: "Maritime Payment Record",
                body: "Maritime payment record sealed by court order.",
                page_number: 1,
                source_label: "sealed",
            },
            SensitivityLevel::Confidential,
            true,
        )
        .unwrap();

        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-a".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(idx.policy_epoch()),
        };

        let resp = idx
            .search_authorized(&filter, "maritime payment record", 5)
            .unwrap();
        assert_eq!(resp.total_hits, 1);
        assert_eq!(resp.hits[0].evidence_id, "ev-auth-1");

        let unrelated = idx
            .search_authorized(&filter, "zebra xylophone quantum", 5)
            .unwrap();
        assert_eq!(unrelated.total_hits, 0);
    }

    #[test]
    fn chunk_page_with_breadcrumbs_should_split_long_pages_and_preserve_short_pages() {
        let short = "Short harbor gate memo.";
        assert_eq!(
            chunk_page_with_breadcrumbs("memo.txt", 1, short, 1200),
            vec![short.to_string()]
        );

        let long = format!(
            "{}\n\n{}\n\n{}",
            "A".repeat(40),
            "B".repeat(40),
            "C".repeat(40)
        );
        let chunks = chunk_page_with_breadcrumbs("report.pdf", 3, &long, 50);
        assert!(chunks.len() >= 3);
        assert!(chunks[0].starts_with("[report.pdf · p.3 · c1] "));
        assert!(chunks[1].starts_with("[report.pdf · p.3 · c2] "));
        assert!(chunks[2].starts_with("[report.pdf · p.3 · c3] "));
    }

    #[test]
    fn search_should_fail_closed_when_authorized_case_ids_is_empty() {
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        idx.index_text_document(&IndexDocument {
            doc_id: "doc-1",
            case_id: "case-secret",
            evidence_id: "ev-secret",
            kind: "text",
            title: "Restricted File",
            body: "harbor manifest needle",
            page_number: 1,
            source_label: "secret",
        })
        .unwrap();

        let empty_filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::new(),
            max_sensitivity_rank: investigate_core::SensitivityLevel::BiometricRestricted.rank(),
            allow_court_sealed: true,
            required_policy_epoch: None,
        };
        assert_eq!(
            idx.search_authorized(&empty_filter, "needle", 10)
                .unwrap()
                .total_hits,
            0
        );
        assert_eq!(idx.search(None, "needle", 10).unwrap().total_hits, 0);
    }

    #[test]
    fn extract_exact_identifiers_should_exclude_iso_dates_and_keep_prefixed_codes() {
        let ids = extract_exact_identifiers("Filed 2026-01-01 invoice DE-1183 ref #4455 §99-1");
        assert!(!ids.iter().any(|id| id == "2026-01-01"));
        assert!(ids.iter().any(|id| id == "DE-1183"));
        assert!(ids.iter().any(|id| id == "#4455"));
        assert!(ids.iter().any(|id| id == "§99-1"));
    }

    #[test]
    fn search_lane3_should_scan_beyond_200_filler_documents() {
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        let fillers: Vec<(String, String)> = (0..220_u32)
            .map(|i| (format!("filler-{i}"), format!("ev-filler-{i}")))
            .collect();
        let mut batch: Vec<(IndexDocument<'_>, investigate_core::SensitivityLevel, bool)> = fillers
            .iter()
            .map(|(doc_id, ev_id)| {
                (
                    IndexDocument {
                        doc_id,
                        case_id: "case-a",
                        evidence_id: ev_id,
                        kind: "text",
                        title: "Routine Log",
                        body: "routine patrol status unchanged sector seven",
                        page_number: 1,
                        source_label: "log",
                    },
                    investigate_core::SensitivityLevel::Internal,
                    false,
                )
            })
            .collect();
        // Paraphrase-only match using maritime/finance concept clusters without exact query words
        batch.push((
            IndexDocument {
                doc_id: "target-para",
                case_id: "case-a",
                evidence_id: "ev-para",
                kind: "text",
                title: "Harbor Wire Invoice",
                body: "Harbor wire invoice settlement at dock berth",
                page_number: 1,
                source_label: "para",
            },
            investigate_core::SensitivityLevel::Internal,
            false,
        ));
        idx.index_text_documents_batch_for_test(&batch).unwrap();

        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-a".to_string()]),
            max_sensitivity_rank: investigate_core::SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(idx.policy_epoch()),
        };
        let resp = idx
            .search_authorized(&filter, "maritime payment record", 10)
            .unwrap();
        assert!(
            resp.hits.iter().any(|h| h.evidence_id == "ev-para"),
            "expected paraphrase match beyond 200 filler docs"
        );
    }

    #[test]
    fn legacy_tantivy_index_should_migrate_from_sqlite_without_losing_coverage() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-mig-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "migrated.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 128,
            blake3_hex: "a".repeat(64),
            sha256_hex: "b".repeat(64),
            vault_rel_path: "originals/aa/mig".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({ "courtSealed": true }),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-mig-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 4,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Migrated warrant ZEPHYR-901 record".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        // Create a pre-upgrade Tantivy index missing exact_ids / sensitivity_rank / court_sealed
        let idx_dir = dir.path().join("tantivy_index");
        fs::create_dir_all(&idx_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&idx_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(doc!(f_id => "old-1", f_body => "legacy"))
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        // Opening standalone without DB must refuse to wipe
        assert!(SearchIndex::open(&idx_dir).is_err());

        // Migrating with DB must preserve OCR coverage and apply courtSealed metadata
        let migrated = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        let no_sealed = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(migrated.policy_epoch()),
        };
        assert_eq!(
            migrated
                .search_authorized(&no_sealed, "ZEPHYR-901", 5)
                .unwrap()
                .total_hits,
            0
        );
        let allow_sealed = SearchAuthFilter {
            allow_court_sealed: true,
            ..no_sealed
        };
        assert_eq!(
            migrated
                .search_authorized(&allow_sealed, "ZEPHYR-901", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-mig-1"
        );
    }

    #[test]
    fn record_human_review_atomic_should_be_idempotent_and_keep_audit_chain_valid() {
        use chrono::Utc;
        use investigate_core::{EpistemicStatus, FindingRecord};

        let db = Database::open_in_memory().unwrap();
        let finding = FindingRecord {
            id: "review-deterministic-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            summary: "Verified primary exhibit.".to_string(),
            epistemic_status: EpistemicStatus::Verified,
            evidence_ids: vec!["ev-1".to_string()],
            methodology: "cognitive-forcing-human-review".to_string(),
            created_by: "det-1".to_string(),
            requires_human_review: false,
            created_at: Utc::now(),
        };

        db.record_human_review_atomic(&finding, "msg-1", &"c".repeat(64))
            .unwrap();
        let updated = FindingRecord {
            summary: "Updated verified primary exhibit.".to_string(),
            ..finding
        };
        db.record_human_review_atomic(&updated, "msg-1", &"d".repeat(64))
            .unwrap();

        let findings = db.list_findings("case-northridge-demo").unwrap();
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].summary, "Updated verified primary exhibit.");
        assert!(db.verify_audit_chain().unwrap().valid);
    }

    #[test]
    fn interrupted_migration_should_recover_from_backup_dir_and_migrate() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-rec-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "recovered.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "1".repeat(64),
            sha256_hex: "2".repeat(64),
            vault_rel_path: "originals/11/rec".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-rec-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 3,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Recovered PHOENIX-77 record".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        // Simulate crash between renaming primary index to .legacy-bak and renaming .migrating
        let backup_dir = dir.path().join("tantivy_index.legacy-bak");
        fs::create_dir_all(&backup_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&backup_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(doc!(f_id => "old-1", f_body => "legacy"))
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        let idx_dir = dir.path().join("tantivy_index");
        let recovered = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered.policy_epoch()),
        };
        assert_eq!(
            recovered
                .search_authorized(&filter, "PHOENIX-77", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-rec-1"
        );
    }

    #[test]
    fn has_evidence_view_receipt_should_require_ok_and_qualifying_flag() {
        let db = Database::open_in_memory().unwrap();
        db.append_audit_record(
            Some("case-northridge-demo"),
            "det-1",
            "open_artifact",
            "ev-empty",
            "empty_payload",
            serde_json::json!({ "qualifyingReceipt": false }),
        )
        .unwrap();
        assert!(!db
            .has_evidence_view_receipt("case-northridge-demo", "det-1", "ev-empty")
            .unwrap());

        db.append_audit_record(
            Some("case-northridge-demo"),
            "det-1",
            "open_artifact",
            "ev-legacy-ok",
            "ok",
            serde_json::json!({}),
        )
        .unwrap();
        assert!(!db
            .has_evidence_view_receipt("case-northridge-demo", "det-1", "ev-legacy-ok")
            .unwrap());

        db.append_audit_record(
            Some("case-northridge-demo"),
            "det-1",
            "open_artifact",
            "ev-real",
            "ok",
            serde_json::json!({ "qualifyingReceipt": true }),
        )
        .unwrap();
        assert!(db
            .has_evidence_view_receipt("case-northridge-demo", "det-1", "ev-real")
            .unwrap());
    }

    #[test]
    fn search_with_dense_limit_should_report_dense_truncated_when_cap_hit() {
        use std::collections::BTreeSet;

        let dir = tempfile::tempdir().unwrap();
        let idx = SearchIndex::open(&dir.path().join("idx")).unwrap();
        let entries: Vec<(String, String)> = (0..8_u32)
            .map(|i| (format!("d-{i}"), format!("ev-{i}")))
            .collect();
        let batch: Vec<(IndexDocument<'_>, investigate_core::SensitivityLevel, bool)> = entries
            .iter()
            .map(|(doc_id, ev_id)| {
                (
                    IndexDocument {
                        doc_id,
                        case_id: "case-a",
                        evidence_id: ev_id,
                        kind: "text",
                        title: "Note",
                        body: "harbor manifest entry",
                        page_number: 1,
                        source_label: "test",
                    },
                    investigate_core::SensitivityLevel::Internal,
                    false,
                )
            })
            .collect();
        idx.index_text_documents_batch_for_test(&batch).unwrap();

        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-a".to_string()]),
            max_sensitivity_rank: investigate_core::SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(idx.policy_epoch()),
        };
        let capped = idx
            .search_authorized_with_dense_limit(&filter, "maritime", 5, 4)
            .unwrap();
        assert!(capped.dense_truncated);
    }

    #[test]
    fn corrupt_staging_should_clean_up_and_recover_from_backup_dir() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-corrupt-rec".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "rec.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "3".repeat(64),
            sha256_hex: "4".repeat(64),
            vault_rel_path: "originals/33/rec".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-corrupt-rec".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 3,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Recovered ORACLE-88 record".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        let staging_dir = dir.path().join("tantivy_index.migrating");
        fs::create_dir_all(&staging_dir).unwrap();
        fs::write(staging_dir.join("meta.json"), "{not-valid-json").unwrap();

        let backup_dir = dir.path().join("tantivy_index.legacy-bak");
        fs::create_dir_all(&backup_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&backup_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(doc!(f_id => "old-1", f_body => "legacy"))
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        let idx_dir = dir.path().join("tantivy_index");
        let recovered = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        assert!(!staging_dir.exists());
        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered.policy_epoch()),
        };
        assert_eq!(
            recovered
                .search_authorized(&filter, "ORACLE-88", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-corrupt-rec"
        );
    }

    #[test]
    fn migration_should_retain_backup_when_legacy_evidence_id_missing_from_sqlite() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-present".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "present.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "5".repeat(64),
            sha256_hex: "6".repeat(64),
            vault_rel_path: "originals/55/present".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        // Two pages ensure staged_doc_count (2) >= legacy_doc_count (2) while ev-missing is absent.
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-present".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 2,
            word_count: 4,
            pages: vec![
                OcrPageResult {
                    page_number: 1,
                    width: 100,
                    height: 100,
                    engine: "test".to_string(),
                    extraction_method: "embedded".to_string(),
                    duration_ms: 1,
                    text_angle_deg: None,
                    full_text: "Present page one".to_string(),
                    lines: Vec::new(),
                },
                OcrPageResult {
                    page_number: 2,
                    width: 100,
                    height: 100,
                    engine: "test".to_string(),
                    extraction_method: "embedded".to_string(),
                    duration_ms: 1,
                    text_angle_deg: None,
                    full_text: "Present page two".to_string(),
                    lines: Vec::new(),
                },
            ],
            completed_at: now,
        })
        .unwrap();

        let idx_dir = dir.path().join("tantivy_index");
        fs::create_dir_all(&idx_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_ev = legacy_schema.add_text_field("evidence_id", STRING | STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&idx_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(doc!(f_id => "d1", f_ev => "ev-present", f_body => "present"))
            .unwrap();
        legacy_writer
            .add_document(doc!(f_id => "d2", f_ev => "ev-missing", f_body => "missing"))
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        let _migrated = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        assert!(dir.path().join("tantivy_index.legacy-bak").exists());
    }

    #[test]
    fn partial_page_staging_should_be_rejected_and_remigrated_from_backup() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-two-pages".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "twopage.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 200,
            blake3_hex: "7".repeat(64),
            sha256_hex: "8".repeat(64),
            vault_rel_path: "originals/77/twopage".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-two-pages".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 2,
            word_count: 6,
            pages: vec![
                OcrPageResult {
                    page_number: 1,
                    width: 100,
                    height: 100,
                    engine: "test".to_string(),
                    extraction_method: "embedded".to_string(),
                    duration_ms: 1,
                    text_angle_deg: None,
                    full_text: "Page one ALPHA-11".to_string(),
                    lines: Vec::new(),
                },
                OcrPageResult {
                    page_number: 2,
                    width: 100,
                    height: 100,
                    engine: "test".to_string(),
                    extraction_method: "embedded".to_string(),
                    duration_ms: 1,
                    text_angle_deg: None,
                    full_text: "Page two OMEGA-99".to_string(),
                    lines: Vec::new(),
                },
            ],
            completed_at: now,
        })
        .unwrap();

        // Build current-schema staging index containing only page 1 of 2
        let staging_dir = dir.path().join("tantivy_index.migrating");
        let staging = SearchIndex::open(&staging_dir).unwrap();
        staging
            .index_text_document(&IndexDocument {
                doc_id: "ev-two-pages:p1",
                case_id: "case-northridge-demo",
                evidence_id: "ev-two-pages",
                kind: "ocr_page",
                title: "twopage.pdf",
                body: "Page one ALPHA-11",
                page_number: 1,
                source_label: "test",
            })
            .unwrap();
        drop(staging);

        // Provide valid legacy backup so rejection triggers full remigration
        let backup_dir = dir.path().join("tantivy_index.legacy-bak");
        fs::create_dir_all(&backup_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&backup_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(doc!(f_id => "old-1", f_body => "legacy"))
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        let idx_dir = dir.path().join("tantivy_index");
        let recovered = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered.policy_epoch()),
        };
        let p2_hits = recovered.search_authorized(&filter, "OMEGA-99", 5).unwrap();
        assert_eq!(p2_hits.total_hits, 1);
        assert_eq!(p2_hits.hits[0].page_number, 2);
    }

    #[test]
    fn normal_migration_should_retain_backup_when_chunk_split_masks_missing_page() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-split".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "split.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 3000,
            blake3_hex: "9".repeat(64),
            sha256_hex: "0".repeat(64),
            vault_rel_path: "originals/99/split".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        // Single page > 2600 chars splits into >= 2 chunks, matching legacy live_docs=2
        // while ev-split:p2 is missing from SQLite.
        let long_page = format!(
            "{}\n\n{}\n\n{}",
            "A".repeat(1000),
            "B".repeat(1000),
            "C".repeat(1000)
        );
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-split".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 3,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: long_page,
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        let idx_dir = dir.path().join("tantivy_index");
        fs::create_dir_all(&idx_dir).unwrap();
        let mut legacy_schema = Schema::builder();
        let f_id = legacy_schema.add_text_field("doc_id", STRING | STORED);
        let f_ev = legacy_schema.add_text_field("evidence_id", STRING | STORED);
        let f_page = legacy_schema.add_u64_field("page_number", STORED);
        let f_body = legacy_schema.add_text_field("body", TEXT | STORED);
        let legacy_idx = Index::create_in_dir(&idx_dir, legacy_schema.build()).unwrap();
        let mut legacy_writer = legacy_idx.writer(16_000_000).unwrap();
        legacy_writer
            .add_document(
                doc!(f_id => "ev-split:p1", f_ev => "ev-split", f_page => 1_u64, f_body => "p1"),
            )
            .unwrap();
        legacy_writer
            .add_document(
                doc!(f_id => "ev-split:p2", f_ev => "ev-split", f_page => 2_u64, f_body => "p2"),
            )
            .unwrap();
        legacy_writer.commit().unwrap();
        drop(legacy_writer);
        drop(legacy_idx);

        let _migrated = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        assert!(dir.path().join("tantivy_index.legacy-bak").exists());
    }

    #[test]
    fn migration_should_retain_unmapped_legacy_backup_and_remove_fully_mapped_backup() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        // Case 1: unmapped legacy doc_id="old-1" must retain .legacy-bak
        let dir1 = tempfile::tempdir().unwrap();
        let db1 = Database::open(&dir1.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db1.insert_evidence(&EvidenceItem {
            id: "ev-clean".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "clean.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "a".repeat(64),
            sha256_hex: "b".repeat(64),
            vault_rel_path: "originals/aa/clean".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db1.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-clean".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 2,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Clean text".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();
        let idx1 = dir1.path().join("tantivy_index");
        fs::create_dir_all(&idx1).unwrap();
        let mut s1 = Schema::builder();
        let f_id1 = s1.add_text_field("doc_id", STRING | STORED);
        let f_b1 = s1.add_text_field("body", TEXT | STORED);
        let leg1 = Index::create_in_dir(&idx1, s1.build()).unwrap();
        let mut w1 = leg1.writer(16_000_000).unwrap();
        w1.add_document(doc!(f_id1 => "old-1", f_b1 => "legacy"))
            .unwrap();
        w1.commit().unwrap();
        drop(w1);
        drop(leg1);
        let _ = SearchIndex::open_with_db_migration(&idx1, &db1).unwrap();
        assert!(dir1.path().join("tantivy_index.legacy-bak").exists());

        // Case 2: fully mapped legacy index removes .legacy-bak after complete migration
        let dir2 = tempfile::tempdir().unwrap();
        let db2 = Database::open(&dir2.path().join("investigate.sqlite3")).unwrap();
        db2.insert_evidence(&EvidenceItem {
            id: "ev-clean".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "clean.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "c".repeat(64),
            sha256_hex: "d".repeat(64),
            vault_rel_path: "originals/cc/clean".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db2.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-clean".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 2,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Clean text".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();
        let idx2 = dir2.path().join("tantivy_index");
        fs::create_dir_all(&idx2).unwrap();
        let mut s2 = Schema::builder();
        let f_id2 = s2.add_text_field("doc_id", STRING | STORED);
        let f_ev2 = s2.add_text_field("evidence_id", STRING | STORED);
        let f_pg2 = s2.add_u64_field("page_number", STORED);
        let f_b2 = s2.add_text_field("body", TEXT | STORED);
        let leg2 = Index::create_in_dir(&idx2, s2.build()).unwrap();
        let mut w2 = leg2.writer(16_000_000).unwrap();
        w2.add_document(
            doc!(f_id2 => "ev-clean:p1", f_ev2 => "ev-clean", f_pg2 => 1_u64, f_b2 => "clean"),
        )
        .unwrap();
        w2.commit().unwrap();
        drop(w2);
        drop(leg2);
        let _ = SearchIndex::open_with_db_migration(&idx2, &db2).unwrap();
        assert!(!dir2.path().join("tantivy_index.legacy-bak").exists());
    }

    #[test]
    fn migration_should_preserve_previously_retained_legacy_backup() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-pres".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "pres.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "e".repeat(64),
            sha256_hex: "f".repeat(64),
            vault_rel_path: "originals/ee/pres".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-pres".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 2,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Preserved backup test".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        let existing_bak = dir.path().join("tantivy_index.legacy-bak");
        fs::create_dir_all(&existing_bak).unwrap();
        fs::write(existing_bak.join("sentinel.txt"), "keep-me").unwrap();

        let idx = dir.path().join("tantivy_index");
        fs::create_dir_all(&idx).unwrap();
        let mut s = Schema::builder();
        let f_id = s.add_text_field("doc_id", STRING | STORED);
        let f_ev = s.add_text_field("evidence_id", STRING | STORED);
        let f_pg = s.add_u64_field("page_number", STORED);
        let f_b = s.add_text_field("body", TEXT | STORED);
        let leg = Index::create_in_dir(&idx, s.build()).unwrap();
        let mut w = leg.writer(16_000_000).unwrap();
        w.add_document(doc!(f_id => "ev-pres:p1", f_ev => "ev-pres", f_pg => 1_u64, f_b => "pres"))
            .unwrap();
        w.commit().unwrap();
        drop(w);
        drop(leg);

        let _ = SearchIndex::open_with_db_migration(&idx, &db).unwrap();
        assert_eq!(
            fs::read_to_string(existing_bak.join("sentinel.txt")).unwrap(),
            "keep-me"
        );
        assert!(!dir.path().join("tantivy_index.legacy-bak.1").exists());
    }

    #[test]
    fn interrupted_migration_should_recover_from_numbered_backup_and_marker() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let make_ev_db = |dir: &Path, ev_id: &str, token: &str, hash_ch: &str| {
            let db = Database::open(&dir.join("investigate.sqlite3")).unwrap();
            let now = Utc::now();
            db.insert_evidence(&EvidenceItem {
                id: ev_id.to_string(),
                case_id: "case-northridge-demo".to_string(),
                original_filename: "rec.pdf".to_string(),
                mime_type: "application/pdf".to_string(),
                byte_size: 100,
                blake3_hex: hash_ch.repeat(64),
                sha256_hex: hash_ch.repeat(64),
                vault_rel_path: format!("originals/{ev_id}/rec"),
                media_kind: MediaKind::Pdf,
                sensitivity: SensitivityLevel::Confidential,
                custody_state: CustodyState::Sealed,
                collected_at: now,
                collected_by: "det-1".to_string(),
                source_attribution: "test".to_string(),
                metadata_json: serde_json::json!({}),
                perceptual_hash: None,
                ocr_status: OcrStatus::Completed,
                is_synthetic_demo: true,
                created_at: now,
            })
            .unwrap();
            db.save_ocr_result(&OcrDocumentResult {
                evidence_id: ev_id.to_string(),
                case_id: "case-northridge-demo".to_string(),
                engine: "test".to_string(),
                total_duration_ms: 1,
                page_count: 1,
                word_count: 3,
                pages: vec![OcrPageResult {
                    page_number: 1,
                    width: 100,
                    height: 100,
                    engine: "test".to_string(),
                    extraction_method: "embedded".to_string(),
                    duration_ms: 1,
                    text_angle_deg: None,
                    full_text: format!("Recovered {token} record"),
                    lines: Vec::new(),
                }],
                completed_at: now,
            })
            .unwrap();
            db
        };

        let write_legacy_doc = |dir: &Path, doc_id: &str, ev_id: Option<&str>| {
            fs::create_dir_all(dir).unwrap();
            let mut s = Schema::builder();
            let f_id = s.add_text_field("doc_id", STRING | STORED);
            let f_ev = s.add_text_field("evidence_id", STRING | STORED);
            let f_pg = s.add_u64_field("page_number", STORED);
            let f_b = s.add_text_field("body", TEXT | STORED);
            let leg = Index::create_in_dir(dir, s.build()).unwrap();
            let mut w = leg.writer(16_000_000).unwrap();
            if let Some(ev) = ev_id {
                w.add_document(doc!(f_id => doc_id, f_ev => ev, f_pg => 1_u64, f_b => "legacy"))
                    .unwrap();
            } else {
                w.add_document(doc!(f_id => doc_id, f_b => "legacy"))
                    .unwrap();
            }
            w.commit().unwrap();
            drop(w);
            drop(leg);
        };

        // 1. Without marker, prefer highest numbered .legacy-bak.1 over older .legacy-bak.
        let dir1 = tempfile::tempdir().unwrap();
        let db1 = make_ev_db(dir1.path(), "ev-num-rec", "NUMBAK-77", "1");
        let older_bak = dir1.path().join("tantivy_index.legacy-bak");
        write_legacy_doc(&older_bak, "old-0", None);
        fs::write(older_bak.join("sentinel.txt"), "older-keep-me").unwrap();
        let newer_bak = dir1.path().join("tantivy_index.legacy-bak.1");
        write_legacy_doc(&newer_bak, "ev-num-rec:p1", Some("ev-num-rec"));
        let corrupt_staging = dir1.path().join("tantivy_index.migrating");
        fs::create_dir_all(&corrupt_staging).unwrap();
        fs::write(corrupt_staging.join("meta.json"), "{bad-json").unwrap();

        let idx1 = dir1.path().join("tantivy_index");
        let recovered1 = SearchIndex::open_with_db_migration(&idx1, &db1).unwrap();
        assert!(!corrupt_staging.exists());
        assert_eq!(
            fs::read_to_string(older_bak.join("sentinel.txt")).unwrap(),
            "older-keep-me"
        );
        assert!(!newer_bak.exists());
        let filter1 = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered1.policy_epoch()),
        };
        assert_eq!(
            recovered1
                .search_authorized(&filter1, "NUMBAK-77", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-num-rec"
        );

        // 2. With explicit marker, recover the marked backup even when a higher number exists.
        let dir2 = tempfile::tempdir().unwrap();
        let db2 = make_ev_db(dir2.path(), "ev-mark-rec", "MARKER-88", "2");
        let marked_bak = dir2.path().join("tantivy_index.legacy-bak.1");
        write_legacy_doc(&marked_bak, "ev-mark-rec:p1", Some("ev-mark-rec"));
        let unrelated_bak = dir2.path().join("tantivy_index.legacy-bak.2");
        write_legacy_doc(&unrelated_bak, "old-2", None);
        fs::write(unrelated_bak.join("sentinel2.txt"), "keep-unrelated").unwrap();
        let marker = dir2.path().join("tantivy_index.migrating.backup");
        fs::write(&marker, "tantivy_index.legacy-bak.1").unwrap();
        let corrupt_staging2 = dir2.path().join("tantivy_index.migrating");
        fs::create_dir_all(&corrupt_staging2).unwrap();
        fs::write(corrupt_staging2.join("meta.json"), "{bad-json").unwrap();

        let idx2 = dir2.path().join("tantivy_index");
        let recovered2 = SearchIndex::open_with_db_migration(&idx2, &db2).unwrap();
        assert!(!marker.exists());
        assert!(!corrupt_staging2.exists());
        assert!(!marked_bak.exists());
        assert_eq!(
            fs::read_to_string(unrelated_bak.join("sentinel2.txt")).unwrap(),
            "keep-unrelated"
        );
        let filter2 = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered2.policy_epoch()),
        };
        assert_eq!(
            recovered2
                .search_authorized(&filter2, "MARKER-88", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-mark-rec"
        );
    }

    #[test]
    fn failed_rollback_should_preserve_marker_and_recover_correct_numbered_backup() {
        use chrono::Utc;
        use investigate_core::{
            CustodyState, EvidenceItem, MediaKind, OcrDocumentResult, OcrPageResult, OcrStatus,
            SensitivityLevel,
        };
        use std::collections::BTreeSet;
        use tantivy::schema::{Schema, STORED, STRING, TEXT};
        use tantivy::{doc, Index};

        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(&dir.path().join("investigate.sqlite3")).unwrap();
        let now = Utc::now();
        db.insert_evidence(&EvidenceItem {
            id: "ev-rb-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            original_filename: "rb.pdf".to_string(),
            mime_type: "application/pdf".to_string(),
            byte_size: 100,
            blake3_hex: "f".repeat(64),
            sha256_hex: "f".repeat(64),
            vault_rel_path: "originals/ev-rb-1/rb.pdf".to_string(),
            media_kind: MediaKind::Pdf,
            sensitivity: SensitivityLevel::Confidential,
            custody_state: CustodyState::Sealed,
            collected_at: now,
            collected_by: "det-1".to_string(),
            source_attribution: "test".to_string(),
            metadata_json: serde_json::json!({}),
            perceptual_hash: None,
            ocr_status: OcrStatus::Completed,
            is_synthetic_demo: true,
            created_at: now,
        })
        .unwrap();
        db.save_ocr_result(&OcrDocumentResult {
            evidence_id: "ev-rb-1".to_string(),
            case_id: "case-northridge-demo".to_string(),
            engine: "test".to_string(),
            total_duration_ms: 1,
            page_count: 1,
            word_count: 3,
            pages: vec![OcrPageResult {
                page_number: 1,
                width: 100,
                height: 100,
                engine: "test".to_string(),
                extraction_method: "embedded".to_string(),
                duration_ms: 1,
                text_angle_deg: None,
                full_text: "Recovered ROLLBACK-99 record".to_string(),
                lines: Vec::new(),
            }],
            completed_at: now,
        })
        .unwrap();

        let write_legacy_doc = |path: &Path, doc_id: &str, ev_id: Option<&str>| {
            fs::create_dir_all(path).unwrap();
            let mut s = Schema::builder();
            let f_id = s.add_text_field("doc_id", STRING | STORED);
            let f_ev = s.add_text_field("evidence_id", STRING | STORED);
            let f_pg = s.add_u64_field("page_number", STORED);
            let f_b = s.add_text_field("body", TEXT | STORED);
            let leg = Index::create_in_dir(path, s.build()).unwrap();
            let mut w = leg.writer(16_000_000).unwrap();
            if let Some(ev) = ev_id {
                w.add_document(doc!(f_id => doc_id, f_ev => ev, f_pg => 1_u64, f_b => "legacy"))
                    .unwrap();
            } else {
                w.add_document(doc!(f_id => doc_id, f_b => "legacy"))
                    .unwrap();
            }
            w.commit().unwrap();
            drop(w);
            drop(leg);
        };

        let bak0 = dir.path().join("tantivy_index.legacy-bak");
        write_legacy_doc(&bak0, "old-0", None);
        fs::write(bak0.join("sentinel0.txt"), "keep-0").unwrap();
        let bak2 = dir.path().join("tantivy_index.legacy-bak.2");
        write_legacy_doc(&bak2, "old-2", None);
        fs::write(bak2.join("sentinel2.txt"), "keep-2").unwrap();

        let idx_dir = dir.path().join("tantivy_index");
        write_legacy_doc(&idx_dir, "ev-rb-1:p1", Some("ev-rb-1"));
        let staging_dir = dir.path().join("tantivy_index.migrating");
        fs::create_dir_all(&staging_dir).unwrap();
        let target_bak_1 = dir.path().join("tantivy_index.legacy-bak.1");
        let marker = dir.path().join("tantivy_index.migrating.backup");

        let mut call_idx = 0_usize;
        let res = SearchIndex::swap_migrated_index_with(
            &idx_dir,
            &staging_dir,
            &target_bak_1,
            &marker,
            |from, to| {
                call_idx += 1;
                match call_idx {
                    1 => fs::rename(from, to),
                    2 => Err(std::io::Error::other("simulated promotion failure")),
                    _ => Err(std::io::Error::other("simulated rollback failure")),
                }
            },
        );
        assert!(res.is_err());
        assert_eq!(call_idx, 3);
        assert_eq!(
            fs::read_to_string(&marker).unwrap(),
            "tantivy_index.legacy-bak.1"
        );
        assert!(!idx_dir.exists());
        assert!(target_bak_1.exists());
        assert!(!staging_dir.exists());

        let recovered = SearchIndex::open_with_db_migration(&idx_dir, &db).unwrap();
        assert!(!marker.exists());
        assert_eq!(
            fs::read_to_string(bak0.join("sentinel0.txt")).unwrap(),
            "keep-0"
        );
        assert_eq!(
            fs::read_to_string(bak2.join("sentinel2.txt")).unwrap(),
            "keep-2"
        );
        assert!(!target_bak_1.exists());
        let filter = SearchAuthFilter {
            authorized_case_ids: BTreeSet::from(["case-northridge-demo".to_string()]),
            max_sensitivity_rank: SensitivityLevel::Restricted.rank(),
            allow_court_sealed: false,
            required_policy_epoch: Some(recovered.policy_epoch()),
        };
        assert_eq!(
            recovered
                .search_authorized(&filter, "ROLLBACK-99", 5)
                .unwrap()
                .hits[0]
                .evidence_id,
            "ev-rb-1"
        );
    }
}
