use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use investigate_core::{CoreError, CoreResult, NormRect, OcrLine, OcrPageResult, OcrWordBox};
use ocrs::{ImageSource, OcrEngine, OcrEngineParams};
use rten::Model;

/// Thread-safe cached `ocrs` neural engine avoiding per-page model reloads.
#[derive(Default)]
pub struct CachedOcrsEngine {
    inner: Mutex<Option<(PathBuf, PathBuf, Arc<OcrEngine>)>>,
}

impl std::fmt::Debug for CachedOcrsEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CachedOcrsEngine").finish()
    }
}

impl CachedOcrsEngine {
    pub fn get_or_load(&self, models_dir: &Path) -> CoreResult<Arc<OcrEngine>> {
        let (det_path, rec_path) = find_model_pair(models_dir).ok_or_else(|| {
            CoreError::Unavailable(format!(
                "ocrs models missing under {}",
                models_dir.join("ocr").display()
            ))
        })?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| CoreError::Internal("ocrs engine cache lock poisoned".to_string()))?;
        if let Some((ref cd, ref cr, ref eng)) = *guard {
            if cd == &det_path && cr == &rec_path {
                return Ok(Arc::clone(eng));
            }
        }
        let detection_model = Model::load_file(&det_path)
            .map_err(|e| CoreError::Internal(format!("ocrs detection model load failed: {e}")))?;
        let recognition_model = Model::load_file(&rec_path)
            .map_err(|e| CoreError::Internal(format!("ocrs recognition model load failed: {e}")))?;
        let engine = Arc::new(
            OcrEngine::new(OcrEngineParams {
                detection_model: Some(detection_model),
                recognition_model: Some(recognition_model),
                ..Default::default()
            })
            .map_err(|e| CoreError::Internal(format!("ocrs engine init failed: {e}")))?,
        );
        *guard = Some((det_path, rec_path, Arc::clone(&engine)));
        Ok(engine)
    }
}

/// Resolve local `ocrs` model files (`.rten` preferred, `.onnx` fallback).
#[must_use]
pub fn find_model_pair(models_dir: &Path) -> Option<(PathBuf, PathBuf)> {
    let dir = models_dir.join("ocr");
    let rten_det = dir.join("text-detection.rten");
    let rten_rec = dir.join("text-recognition.rten");
    if rten_det.exists() && rten_rec.exists() {
        return Some((rten_det, rten_rec));
    }
    let onnx_det = dir.join("text-detection.onnx");
    let onnx_rec = dir.join("text-recognition.onnx");
    if onnx_det.exists() && onnx_rec.exists() {
        return Some((onnx_det, onnx_rec));
    }
    None
}

#[must_use]
pub fn is_available(models_dir: &Path) -> bool {
    find_model_pair(models_dir).is_some()
}

/// Pure-Rust neural OCR inference using cached `ocrs` 0.14 + `rten` 0.28 local models.
pub fn recognize_image_bytes(
    cache: &CachedOcrsEngine,
    models_dir: &Path,
    bytes: &[u8],
    page_number: u32,
) -> CoreResult<OcrPageResult> {
    let started = Instant::now();
    let engine = cache.get_or_load(models_dir)?;

    let img = image::load_from_memory(bytes)
        .map_err(|e| CoreError::Validation(format!("image decode failed: {e}")))?
        .into_rgb8();
    let width = img.width().max(1);
    let height = img.height().max(1);
    let raw = img.into_raw();

    let source = ImageSource::from_bytes(&raw, (width, height))
        .map_err(|e| CoreError::Validation(format!("ocrs image source error: {e}")))?;
    let ocr_input = engine
        .prepare_input(source)
        .map_err(|e| CoreError::Internal(format!("ocrs prepare_input failed: {e}")))?;
    let word_rects = engine
        .detect_words(&ocr_input)
        .map_err(|e| CoreError::Internal(format!("ocrs detect_words failed: {e}")))?;
    let line_rects = engine.find_text_lines(&ocr_input, &word_rects);
    let line_texts = engine
        .recognize_text(&ocr_input, &line_rects)
        .map_err(|e| CoreError::Internal(format!("ocrs recognize_text failed: {e}")))?;

    let wf = width as f32;
    let hf = height as f32;
    let mut lines = Vec::new();
    let mut full_lines = Vec::new();

    for (opt_line, rect_group) in line_texts.into_iter().zip(line_rects.iter()) {
        let Some(text_line) = opt_line else {
            continue;
        };
        let line_str = text_line.to_string();
        if line_str.trim().is_empty() {
            continue;
        }
        full_lines.push(line_str.clone());
        let words = rect_group
            .iter()
            .map(|r| {
                let corners = r.corners();
                let (mut min_x, mut min_y, mut max_x, mut max_y) = (
                    f32::INFINITY,
                    f32::INFINITY,
                    f32::NEG_INFINITY,
                    f32::NEG_INFINITY,
                );
                for c in corners {
                    min_x = min_x.min(c.x);
                    min_y = min_y.min(c.y);
                    max_x = max_x.max(c.x);
                    max_y = max_y.max(c.y);
                }
                OcrWordBox {
                    text: line_str.clone(),
                    bounds: NormRect {
                        x: (min_x / wf).clamp(0.0, 1.0),
                        y: (min_y / hf).clamp(0.0, 1.0),
                        w: ((max_x - min_x) / wf).clamp(0.0, 1.0),
                        h: ((max_y - min_y) / hf).clamp(0.0, 1.0),
                    },
                    confidence: None,
                }
            })
            .collect();
        lines.push(OcrLine {
            text: line_str,
            words,
        });
    }

    Ok(OcrPageResult {
        page_number,
        width,
        height,
        engine: "ocrs-neural".to_string(),
        extraction_method: "ocr_neural".to_string(),
        duration_ms: started.elapsed().as_millis() as u64,
        text_angle_deg: None,
        full_text: full_lines.join("\n"),
        lines,
    })
}
