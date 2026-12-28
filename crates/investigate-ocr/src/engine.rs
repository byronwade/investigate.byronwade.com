use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

use investigate_core::{CoreError, CoreResult, NormRect, OcrLine, OcrPageResult, OcrWordBox};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

/// Availability status for one OCR engine backend.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrEngineStatus {
    pub id: String,
    pub name: String,
    pub available: bool,
    pub supports_pdf: bool,
    pub hardware_accelerated: bool,
    pub detail: String,
}

/// Measured real OCR benchmark output produced against synthetic bitmap text images.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrBenchmarkResult {
    pub engine: String,
    pub pages_processed: u32,
    pub total_ms: u64,
    pub avg_ms_per_page: f64,
    pub pages_per_second: f64,
    pub token_recall_pct: f64,
    pub sample_recognized_text: String,
}

/// Unified multi-backend OCR router selecting the fastest available local engine:
/// 1. Native Windows.Media.Ocr + Windows.Data.Pdf (GPU/SIMD WinRT, zero downloads)
/// 2. Pure-Rust `ocrs` neural engine (when `.rten`/`.onnx` models are present locally)
/// 3. External `tesseract` CLI (if installed on PATH)
#[derive(Debug, Clone)]
pub struct OcrRouter {
    models_dir: PathBuf,
    ocrs_cache: Arc<crate::ocrs_engine::CachedOcrsEngine>,
}

impl OcrRouter {
    #[must_use]
    pub fn new(models_dir: impl Into<PathBuf>) -> Self {
        Self {
            models_dir: models_dir.into(),
            ocrs_cache: Arc::new(crate::ocrs_engine::CachedOcrsEngine::default()),
        }
    }

    #[must_use]
    pub fn models_dir(&self) -> &Path {
        &self.models_dir
    }

    /// Check all local OCR backends honestly without faking availability.
    #[must_use]
    pub fn engine_statuses(&self) -> Vec<OcrEngineStatus> {
        let mut statuses = Vec::new();

        #[cfg(target_os = "windows")]
        {
            let win_ok = crate::windows_ocr::is_available();
            statuses.push(OcrEngineStatus {
                id: "windows-media-ocr".to_string(),
                name: "Windows Native OCR (WinRT Media.Ocr + Data.Pdf)".to_string(),
                available: win_ok,
                supports_pdf: win_ok,
                hardware_accelerated: true,
                detail: if win_ok {
                    "Ready — zero-download OS-accelerated OCR with word bounding boxes".to_string()
                } else {
                    "No user-profile OCR language pack found in Windows settings".to_string()
                },
            });
        }

        let ocrs_ready = crate::ocrs_engine::is_available(&self.models_dir);
        statuses.push(OcrEngineStatus {
            id: "ocrs-neural".to_string(),
            name: "Pure-Rust ocrs Neural Engine (RTen/ONNX)".to_string(),
            available: ocrs_ready,
            supports_pdf: false,
            hardware_accelerated: false,
            detail: if ocrs_ready {
                format!(
                    "Local model files detected in {}",
                    self.models_dir.join("ocr").display()
                )
            } else {
                format!(
                    "Optional offline models not installed. Place text-detection.rten & text-recognition.rten in {}",
                    self.models_dir.join("ocr").display()
                )
            },
        });

        let tess_ok = command_exists("tesseract");
        statuses.push(OcrEngineStatus {
            id: "tesseract-cli".to_string(),
            name: "Tesseract CLI (TSV fallback)".to_string(),
            available: tess_ok,
            supports_pdf: false,
            hardware_accelerated: false,
            detail: if tess_ok {
                "tesseract found on PATH".to_string()
            } else {
                "Not installed on PATH (optional fallback)".to_string()
            },
        });

        statuses
    }

    #[must_use]
    pub fn primary_engine_id(&self) -> Option<String> {
        self.engine_statuses()
            .into_iter()
            .find(|s| s.available)
            .map(|s| s.id)
    }

    /// Recognize one image using the fastest available local OCR backend.
    pub fn recognize_image_bytes(
        &self,
        bytes: &[u8],
        page_number: u32,
    ) -> CoreResult<OcrPageResult> {
        #[cfg(target_os = "windows")]
        if crate::windows_ocr::is_available() {
            return crate::windows_ocr::recognize_image_bytes(bytes, page_number);
        }

        if crate::ocrs_engine::is_available(&self.models_dir) {
            return crate::ocrs_engine::recognize_image_bytes(
                &self.ocrs_cache,
                &self.models_dir,
                bytes,
                page_number,
            );
        }

        if command_exists("tesseract") {
            return recognize_with_tesseract(bytes, page_number);
        }

        Err(CoreError::Unavailable(
            "no local OCR engine available (Windows OCR, ocrs models, or tesseract)".to_string(),
        ))
    }

    /// Recognize a batch of image pages in parallel using bounded Rayon threads.
    pub fn recognize_image_batch(
        &self,
        images: &[Vec<u8>],
        cancel: Option<&Arc<AtomicBool>>,
    ) -> CoreResult<Vec<OcrPageResult>> {
        let results: Vec<CoreResult<OcrPageResult>> = images
            .par_iter()
            .enumerate()
            .map(|(idx, bytes)| {
                if let Some(flag) = cancel {
                    if flag.load(Ordering::Relaxed) {
                        return Err(CoreError::Cancelled);
                    }
                }
                self.recognize_image_bytes(bytes, (idx as u32) + 1)
            })
            .collect();

        let mut pages = Vec::with_capacity(results.len());
        for res in results {
            pages.push(res?);
        }
        pages.sort_by_key(|p| p.page_number);
        Ok(pages)
    }

    /// Recognize one 1-indexed PDF page via native PDF rasterization + OCR.
    pub fn recognize_pdf_page(
        &self,
        pdf_bytes: &[u8],
        page_number_1based: u32,
    ) -> CoreResult<OcrPageResult> {
        #[cfg(target_os = "windows")]
        if crate::windows_ocr::is_available() {
            return crate::windows_ocr::recognize_pdf_page(pdf_bytes, page_number_1based);
        }
        let _ = (pdf_bytes, page_number_1based);
        Err(CoreError::Unavailable(
            "native PDF OCR rasterization requires Windows.Data.Pdf + Windows.Media.Ocr"
                .to_string(),
        ))
    }

    /// Return total PDF page count when supported by the native rasterizer.
    pub fn pdf_page_count(&self, pdf_bytes: &[u8]) -> CoreResult<u32> {
        #[cfg(target_os = "windows")]
        {
            crate::windows_ocr::pdf_page_count(pdf_bytes)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = pdf_bytes;
            Err(CoreError::Unavailable(
                "native PDF rasterization unavailable on this OS".to_string(),
            ))
        }
    }

    /// Run a real, reproducible OCR benchmark on deterministic synthetic evidence pages.
    pub fn run_benchmark(&self, page_count: u32) -> CoreResult<OcrBenchmarkResult> {
        let count = page_count.clamp(1, 16);
        let expected_tokens = [
            "CASE", "2026", "EVIDENCE", "EXHIBIT", "SERIAL", "884210", "VERIFIED",
        ];
        let lines = [
            "CASE 2026 EVIDENCE EXHIBIT A",
            "SERIAL 884210 VERIFIED LOG",
            "NORTHRIDGE HARBOR MANIFEST",
        ];
        let sample_png = crate::synth::generate_synthetic_ocr_png(&lines, 4);
        let batch: Vec<Vec<u8>> = (0..count).map(|_| sample_png.clone()).collect();

        let started = Instant::now();
        let pages = self.recognize_image_batch(&batch, None)?;
        let total_ms = started.elapsed().as_millis() as u64;
        let avg_ms = (total_ms as f64) / (count as f64);
        let pps = if total_ms > 0 {
            (count as f64) / (total_ms as f64 / 1000.0)
        } else {
            count as f64
        };

        let sample_text = pages
            .first()
            .map(|p| p.full_text.clone())
            .unwrap_or_default();
        let upper = sample_text.to_ascii_uppercase();
        let matched = expected_tokens
            .iter()
            .filter(|t| upper.contains(**t))
            .count();
        let recall = (matched as f64 / expected_tokens.len() as f64) * 100.0;
        let engine = pages
            .first()
            .map(|p| p.engine.clone())
            .unwrap_or_else(|| "unavailable".to_string());

        Ok(OcrBenchmarkResult {
            engine,
            pages_processed: count,
            total_ms,
            avg_ms_per_page: avg_ms,
            pages_per_second: pps,
            token_recall_pct: recall,
            sample_recognized_text: sample_text,
        })
    }
}

fn command_exists(name: &str) -> bool {
    Command::new(name)
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn recognize_with_tesseract(bytes: &[u8], page_number: u32) -> CoreResult<OcrPageResult> {
    let started = Instant::now();
    let img = image::load_from_memory(bytes)
        .map_err(|e| CoreError::Validation(format!("image decode failed: {e}")))?;
    let width = img.width().max(1);
    let height = img.height().max(1);

    let tmp_in = tempfile::Builder::new()
        .suffix(".png")
        .tempfile()
        .map_err(CoreError::Io)?;
    img.save_with_format(tmp_in.path(), image::ImageFormat::Png)
        .map_err(|e| CoreError::Internal(format!("temp png write failed: {e}")))?;

    let output = Command::new("tesseract")
        .arg(tmp_in.path())
        .arg("stdout")
        .args(["--oem", "1", "--psm", "3", "tsv"])
        .output()
        .map_err(|e| CoreError::Internal(format!("tesseract spawn failed: {e}")))?;

    if !output.status.success() {
        return Err(CoreError::Internal(format!(
            "tesseract failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )));
    }

    let tsv = String::from_utf8_lossy(&output.stdout);
    let mut words = Vec::new();
    let mut full_parts = Vec::new();
    let wf = width as f32;
    let hf = height as f32;
    for (idx, row) in tsv.lines().enumerate() {
        if idx == 0 {
            continue;
        }
        let cols: Vec<&str> = row.split('\t').collect();
        if cols.len() < 12 {
            continue;
        }
        let text = cols[11].trim();
        if text.is_empty() {
            continue;
        }
        let left: f32 = cols[6].parse().unwrap_or(0.0);
        let top: f32 = cols[7].parse().unwrap_or(0.0);
        let w: f32 = cols[8].parse().unwrap_or(0.0);
        let h: f32 = cols[9].parse().unwrap_or(0.0);
        let conf: Option<f32> = cols[10]
            .parse::<f32>()
            .ok()
            .map(|c| (c / 100.0).clamp(0.0, 1.0));
        full_parts.push(text.to_string());
        words.push(OcrWordBox {
            text: text.to_string(),
            bounds: NormRect {
                x: (left / wf).clamp(0.0, 1.0),
                y: (top / hf).clamp(0.0, 1.0),
                w: (w / wf).clamp(0.0, 1.0),
                h: (h / hf).clamp(0.0, 1.0),
            },
            confidence: conf,
        });
    }

    let full_text = full_parts.join(" ");
    let lines = if words.is_empty() {
        Vec::new()
    } else {
        vec![OcrLine {
            text: full_text.clone(),
            words,
        }]
    };

    Ok(OcrPageResult {
        page_number,
        width,
        height,
        engine: "tesseract-cli".to_string(),
        extraction_method: "ocr".to_string(),
        duration_ms: started.elapsed().as_millis() as u64,
        text_angle_deg: None,
        full_text,
        lines,
    })
}
