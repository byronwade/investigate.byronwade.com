#[cfg(target_os = "windows")]
use std::io::Cursor;
#[cfg(target_os = "windows")]
use std::time::Instant;

#[cfg(target_os = "windows")]
use image::Limits;
#[cfg(target_os = "windows")]
use investigate_core::{CoreError, CoreResult, NormRect, OcrLine, OcrPageResult, OcrWordBox};
#[cfg(target_os = "windows")]
use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
#[cfg(target_os = "windows")]
use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
#[cfg(target_os = "windows")]
use windows::Media::Ocr::OcrEngine;
#[cfg(target_os = "windows")]
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
#[cfg(target_os = "windows")]
use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

#[cfg(target_os = "windows")]
const MAX_PDF_RENDER_EDGE: f64 = 2400.0;

#[cfg(target_os = "windows")]
thread_local! {
    static WINRT_INITIALIZED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static THREAD_OCR_ENGINE: std::cell::RefCell<Option<OcrEngine>> = const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
fn ensure_winrt_mta() {
    WINRT_INITIALIZED.with(|flag| {
        if flag.get() {
            return;
        }
        // Safety: RoInitialize with RO_INIT_MULTITHREADED initializes COM/WinRT MTA once per thread.
        // Ignoring RPC_E_CHANGED_MODE (when already initialized STA by UI thread) is standard.
        let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        flag.set(true);
    });
}

#[cfg(target_os = "windows")]
fn decode_rgba_bounded(bytes: &[u8]) -> CoreResult<(Vec<u8>, u32, u32)> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| CoreError::Validation(format!("image format detection failed: {e}")))?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(16_384);
    limits.max_image_height = Some(16_384);
    limits.max_alloc = Some(512 * 1024 * 1024);
    reader.limits(limits);
    let dyn_img = reader
        .decode()
        .map_err(|e| CoreError::Validation(format!("image decode failed: {e}")))?;
    let rgba = dyn_img.to_rgba8();
    let (w, h) = rgba.dimensions();
    Ok((rgba.into_raw(), w, h))
}

#[cfg(target_os = "windows")]
fn create_ocr_engine() -> CoreResult<OcrEngine> {
    THREAD_OCR_ENGINE.with(|cell| {
        if let Some(ref existing) = *cell.borrow() {
            return Ok(existing.clone());
        }
        let engine = OcrEngine::TryCreateFromUserProfileLanguages()
            .map_err(|e| CoreError::Unavailable(format!("Windows OCR engine unavailable: {e}")))?;
        *cell.borrow_mut() = Some(engine.clone());
        Ok(engine)
    })
}

#[cfg(target_os = "windows")]
fn recognize_bitmap(
    engine: &OcrEngine,
    bitmap: &SoftwareBitmap,
    page_number: u32,
    width: u32,
    height: u32,
    started: Instant,
    extraction_method: &str,
) -> CoreResult<OcrPageResult> {
    let bgra = if bitmap.BitmapPixelFormat().ok() == Some(BitmapPixelFormat::Bgra8) {
        bitmap.clone()
    } else {
        SoftwareBitmap::Convert(bitmap, BitmapPixelFormat::Bgra8)
            .map_err(|e| CoreError::Internal(format!("SoftwareBitmap::Convert failed: {e}")))?
    };

    let op = engine
        .RecognizeAsync(&bgra)
        .map_err(|e| CoreError::Internal(format!("OcrEngine::RecognizeAsync start failed: {e}")))?;
    let result = op
        .join()
        .map_err(|e| CoreError::Internal(format!("OcrEngine::RecognizeAsync wait failed: {e}")))?;

    let full_text = result
        .Text()
        .map(|s| s.to_string_lossy())
        .unwrap_or_default();

    let text_angle_deg = result
        .TextAngle()
        .ok()
        .and_then(|opt| opt.Value().ok())
        .map(|v| v as f32);

    let wf = (width.max(1)) as f32;
    let hf = (height.max(1)) as f32;
    let mut lines = Vec::new();

    if let Ok(win_lines) = result.Lines() {
        for line in win_lines {
            let line_text = line.Text().map(|s| s.to_string_lossy()).unwrap_or_default();
            let mut words = Vec::new();
            if let Ok(win_words) = line.Words() {
                for word in win_words {
                    let word_text = word.Text().map(|s| s.to_string_lossy()).unwrap_or_default();
                    let rect = word.BoundingRect().unwrap_or_default();
                    words.push(OcrWordBox {
                        text: word_text,
                        bounds: NormRect {
                            x: (rect.X / wf).clamp(0.0, 1.0),
                            y: (rect.Y / hf).clamp(0.0, 1.0),
                            w: (rect.Width / wf).clamp(0.0, 1.0),
                            h: (rect.Height / hf).clamp(0.0, 1.0),
                        },
                        confidence: None,
                    });
                }
            }
            lines.push(OcrLine {
                text: line_text,
                words,
            });
        }
    }

    Ok(OcrPageResult {
        page_number,
        width,
        height,
        engine: "windows-media-ocr".to_string(),
        extraction_method: extraction_method.to_string(),
        duration_ms: started.elapsed().as_millis() as u64,
        text_angle_deg,
        full_text,
        lines,
    })
}

/// Recognize text and word bounding boxes from image bytes via native Windows.Media.Ocr.
#[cfg(target_os = "windows")]
pub fn recognize_image_bytes(bytes: &[u8], page_number: u32) -> CoreResult<OcrPageResult> {
    ensure_winrt_mta();
    let started = Instant::now();
    let (rgba, width, height) = decode_rgba_bounded(bytes)?;
    let engine = create_ocr_engine()?;

    let writer = DataWriter::new()
        .map_err(|e| CoreError::Internal(format!("DataWriter::new failed: {e}")))?;
    writer
        .WriteBytes(&rgba)
        .map_err(|e| CoreError::Internal(format!("DataWriter::WriteBytes failed: {e}")))?;
    let buffer = writer
        .DetachBuffer()
        .map_err(|e| CoreError::Internal(format!("DataWriter::DetachBuffer failed: {e}")))?;

    let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
        &buffer,
        BitmapPixelFormat::Rgba8,
        i32::try_from(width).map_err(|_| CoreError::Validation("image too wide".to_string()))?,
        i32::try_from(height).map_err(|_| CoreError::Validation("image too tall".to_string()))?,
    )
    .map_err(|e| CoreError::Internal(format!("SoftwareBitmap create failed: {e}")))?;

    recognize_bitmap(&engine, &bitmap, page_number, width, height, started, "ocr")
}

/// Render and OCR one 1-indexed PDF page using native Windows.Data.Pdf + Windows.Media.Ocr.
#[cfg(target_os = "windows")]
pub fn recognize_pdf_page(pdf_bytes: &[u8], page_number_1based: u32) -> CoreResult<OcrPageResult> {
    ensure_winrt_mta();
    let started = Instant::now();

    let stream = InMemoryRandomAccessStream::new()
        .map_err(|e| CoreError::Internal(format!("pdf stream init failed: {e}")))?;
    let writer = DataWriter::CreateDataWriter(&stream)
        .map_err(|e| CoreError::Internal(format!("pdf DataWriter failed: {e}")))?;
    writer
        .WriteBytes(pdf_bytes)
        .map_err(|e| CoreError::Internal(format!("pdf WriteBytes failed: {e}")))?;
    writer
        .StoreAsync()
        .map_err(|e| CoreError::Internal(format!("pdf StoreAsync failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("pdf StoreAsync wait failed: {e}")))?;
    writer
        .FlushAsync()
        .map_err(|e| CoreError::Internal(format!("pdf FlushAsync failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("pdf FlushAsync wait failed: {e}")))?;
    let _ = writer.DetachStream();
    stream
        .Seek(0)
        .map_err(|e| CoreError::Internal(format!("pdf Seek failed: {e}")))?;

    let pdf = PdfDocument::LoadFromStreamAsync(&stream)
        .map_err(|e| CoreError::Internal(format!("PdfDocument::LoadFromStreamAsync failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Validation(format!("PDF load failed: {e}")))?;

    let page_count = pdf
        .PageCount()
        .map_err(|e| CoreError::Internal(format!("pdf PageCount failed: {e}")))?;
    let idx = page_number_1based.saturating_sub(1);
    if idx >= page_count {
        return Err(CoreError::Validation(format!(
            "PDF page {page_number_1based} out of range (total {page_count})"
        )));
    }

    let page = pdf
        .GetPage(idx)
        .map_err(|e| CoreError::Internal(format!("pdf GetPage failed: {e}")))?;
    let size = page
        .Size()
        .map_err(|e| CoreError::Internal(format!("pdf page Size failed: {e}")))?;
    let scale = (MAX_PDF_RENDER_EDGE / size.Width.max(size.Height).max(1.0) as f64).min(2.0);
    let dest_w = ((size.Width as f64) * scale).round().max(1.0) as u32;
    let dest_h = ((size.Height as f64) * scale).round().max(1.0) as u32;

    let options = PdfPageRenderOptions::new()
        .map_err(|e| CoreError::Internal(format!("PdfPageRenderOptions failed: {e}")))?;
    let _ = options.SetDestinationWidth(dest_w);
    let _ = options.SetDestinationHeight(dest_h);

    let render_stream = InMemoryRandomAccessStream::new()
        .map_err(|e| CoreError::Internal(format!("pdf render stream failed: {e}")))?;
    page.RenderWithOptionsToStreamAsync(&render_stream, &options)
        .map_err(|e| CoreError::Internal(format!("pdf render start failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("pdf render wait failed: {e}")))?;
    render_stream
        .Seek(0)
        .map_err(|e| CoreError::Internal(format!("pdf render seek failed: {e}")))?;

    let decoder = BitmapDecoder::CreateAsync(&render_stream)
        .map_err(|e| CoreError::Internal(format!("BitmapDecoder start failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("BitmapDecoder wait failed: {e}")))?;
    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .map_err(|e| CoreError::Internal(format!("GetSoftwareBitmapAsync start failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("GetSoftwareBitmapAsync wait failed: {e}")))?;

    let w = bitmap.PixelWidth().unwrap_or(dest_w as i32).max(1) as u32;
    let h = bitmap.PixelHeight().unwrap_or(dest_h as i32).max(1) as u32;
    let engine = create_ocr_engine()?;

    recognize_bitmap(
        &engine,
        &bitmap,
        page_number_1based,
        w,
        h,
        started,
        "ocr_pdf_raster",
    )
}

/// Return PDF page count via native Windows.Data.Pdf.
#[cfg(target_os = "windows")]
pub fn pdf_page_count(pdf_bytes: &[u8]) -> CoreResult<u32> {
    ensure_winrt_mta();
    let stream = InMemoryRandomAccessStream::new()
        .map_err(|e| CoreError::Internal(format!("pdf stream init failed: {e}")))?;
    let writer = DataWriter::CreateDataWriter(&stream)
        .map_err(|e| CoreError::Internal(format!("pdf DataWriter failed: {e}")))?;
    writer
        .WriteBytes(pdf_bytes)
        .map_err(|e| CoreError::Internal(format!("pdf WriteBytes failed: {e}")))?;
    writer
        .StoreAsync()
        .map_err(|e| CoreError::Internal(format!("pdf StoreAsync failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Internal(format!("pdf StoreAsync wait failed: {e}")))?;
    let _ = writer.DetachStream();
    stream
        .Seek(0)
        .map_err(|e| CoreError::Internal(format!("pdf Seek failed: {e}")))?;
    let pdf = PdfDocument::LoadFromStreamAsync(&stream)
        .map_err(|e| CoreError::Internal(format!("PdfDocument load start failed: {e}")))?
        .join()
        .map_err(|e| CoreError::Validation(format!("PDF load failed: {e}")))?;
    pdf.PageCount()
        .map_err(|e| CoreError::Internal(format!("pdf PageCount failed: {e}")))
}

#[cfg(target_os = "windows")]
pub fn is_available() -> bool {
    ensure_winrt_mta();
    OcrEngine::TryCreateFromUserProfileLanguages().is_ok()
}
