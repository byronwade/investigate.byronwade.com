pub mod engine;
pub mod ocrs_engine;
pub mod synth;
#[cfg(target_os = "windows")]
pub mod windows_ocr;

pub use engine::{OcrBenchmarkResult, OcrEngineStatus, OcrRouter};
pub use synth::generate_synthetic_ocr_png;

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;

    use super::*;

    #[test]
    fn router_should_recognize_synthetic_evidence_image() {
        let dir = tempfile::tempdir().unwrap();
        let router = OcrRouter::new(dir.path());
        if router.primary_engine_id().is_none() {
            return;
        }
        let png = generate_synthetic_ocr_png(
            &["CASE 2026 EVIDENCE EXHIBIT A", "SERIAL 884210 VERIFIED"],
            4,
        );
        let page = router.recognize_image_bytes(&png, 1).unwrap();
        let upper = page.full_text.to_ascii_uppercase();
        assert!(upper.contains("CASE"), "got: {upper}");
        assert!(upper.contains("884210"), "got: {upper}");
        assert!(!page.lines.is_empty());
        assert!(!page.lines[0].words.is_empty());
        let b = page.lines[0].words[0].bounds;
        assert!((0.0..=1.0).contains(&b.x) && (0.0..=1.0).contains(&b.w));
    }

    #[test]
    fn router_should_process_parallel_batch_and_respect_cancellation() {
        let dir = tempfile::tempdir().unwrap();
        let router = OcrRouter::new(dir.path());
        if router.primary_engine_id().is_none() {
            return;
        }
        let png = generate_synthetic_ocr_png(&["EXHIBIT 42 HARBOR"], 4);
        let batch = vec![png.clone(), png.clone(), png.clone(), png];
        let pages = router.recognize_image_batch(&batch, None).unwrap();
        assert_eq!(pages.len(), 4);

        let cancel = Arc::new(AtomicBool::new(true));
        let err = router.recognize_image_batch(&batch, Some(&cancel));
        assert!(matches!(err, Err(investigate_core::CoreError::Cancelled)));
    }

    #[test]
    #[ignore = "release performance benchmark"]
    fn bench_native_ocr_throughput() {
        let dir = tempfile::tempdir().unwrap();
        let router = OcrRouter::new(dir.path());
        let result = router.run_benchmark(8).unwrap();
        println!(
            "BENCH ocr engine={} pages={} total_ms={} avg_ms={:.2} pages_per_sec={:.2} recall={:.1}% sample='{}'",
            result.engine,
            result.pages_processed,
            result.total_ms,
            result.avg_ms_per_page,
            result.pages_per_second,
            result.token_recall_pct,
            result.sample_recognized_text.replace('\n', " / ")
        );
        assert!(result.token_recall_pct >= 70.0);
    }
}
