pub mod db;
pub mod search;
pub mod vault;

use std::path::Path;
use std::sync::Arc;

use investigate_core::CoreResult;

pub use db::{ChainVerificationResult, CustodyManifest, Database};
pub use search::{IndexDocument, SearchHit, SearchIndex, SearchResponse};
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
        let search = Arc::new(SearchIndex::open(&data_dir.join("tantivy_index"))?);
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
}
