use std::io::{Cursor, Read};

use calamine::{open_workbook_auto_from_rs, Reader};
use investigate_core::{CoreError, CoreResult, EpistemicStatus, MediaKind, OcrPageResult};
use investigate_ocr::OcrRouter;
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use regex::Regex;
use serde::{Deserialize, Serialize};
use zip::ZipArchive;

const MIN_EMBEDDED_PDF_CHARS: usize = 20;
const MAX_TEXT_PREVIEW_BYTES: usize = 4 * 1024 * 1024;
const MAX_DOCUMENT_INPUT_BYTES: usize = 50 * 1024 * 1024;
const MAX_DOCX_ENTRIES: usize = 2048;

/// Deterministic entity hint extracted from document text (never treated as verified fact).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityHint {
    pub kind: String,
    pub value: String,
    pub page_number: u32,
    pub epistemic_status: EpistemicStatus,
}

/// Extracted document intelligence payload across PDF, DOCX, spreadsheets, and text files.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentExtraction {
    pub media_kind: MediaKind,
    pub page_count: u32,
    pub pages: Vec<OcrPageResult>,
    pub ocr_pages_run: u32,
    pub entity_hints: Vec<EntityHint>,
}

/// Extract text, tables, scanned-page OCR fallback, and deterministic entity hints.
pub fn extract_document(
    bytes: &[u8],
    filename: &str,
    mime_type: &str,
    ocr_router: &OcrRouter,
) -> CoreResult<DocumentExtraction> {
    if bytes.len() > MAX_DOCUMENT_INPUT_BYTES {
        return Err(CoreError::Validation(format!(
            "document '{filename}' exceeds {} MiB safety limit",
            MAX_DOCUMENT_INPUT_BYTES / (1024 * 1024)
        )));
    }
    let kind = MediaKind::from_filename_and_mime(filename, mime_type);
    let (pages, ocr_pages_run) = match kind {
        MediaKind::Pdf => extract_pdf(bytes, ocr_router)?,
        MediaKind::Document => (extract_docx(bytes)?, 0),
        MediaKind::Spreadsheet => (extract_spreadsheet(bytes, filename)?, 0),
        MediaKind::Text => (extract_plain_text(bytes), 0),
        _ => {
            return Err(CoreError::Validation(format!(
                "unsupported document modality for '{filename}'"
            )));
        }
    };

    let entity_hints = extract_entity_hints(&pages);
    let page_count = pages.len() as u32;
    Ok(DocumentExtraction {
        media_kind: kind,
        page_count,
        pages,
        ocr_pages_run,
        entity_hints,
    })
}

fn extract_pdf(bytes: &[u8], ocr_router: &OcrRouter) -> CoreResult<(Vec<OcrPageResult>, u32)> {
    let embedded_pages: Vec<(u32, String)> = match lopdf::Document::load_mem(bytes) {
        Ok(doc) => {
            let mut page_nums: Vec<u32> = doc.get_pages().keys().copied().collect();
            page_nums.sort_unstable();
            page_nums
                .into_iter()
                .map(|p| {
                    let text = doc.extract_text(&[p]).unwrap_or_default();
                    (p, text)
                })
                .collect()
        }
        Err(_) => {
            let count = ocr_router.pdf_page_count(bytes).unwrap_or(1);
            (1..=count).map(|p| (p, String::new())).collect()
        }
    };

    let mut pages = Vec::with_capacity(embedded_pages.len());
    let mut ocr_pages_run = 0_u32;

    for (page_num, embedded_text) in embedded_pages {
        let non_ws = embedded_text.chars().filter(|c| !c.is_whitespace()).count();
        if non_ws >= MIN_EMBEDDED_PDF_CHARS {
            pages.push(OcrPageResult {
                page_number: page_num,
                width: 0,
                height: 0,
                engine: "lopdf-embedded".to_string(),
                extraction_method: "embedded_text".to_string(),
                duration_ms: 0,
                text_angle_deg: None,
                full_text: embedded_text.trim().to_string(),
                lines: Vec::new(),
            });
            continue;
        }

        // Automatic OCR fallback for scanned/image-only PDF pages
        match ocr_router.recognize_pdf_page(bytes, page_num) {
            Ok(ocr_page) => {
                ocr_pages_run += 1;
                pages.push(ocr_page);
            }
            Err(_) => {
                pages.push(OcrPageResult {
                    page_number: page_num,
                    width: 0,
                    height: 0,
                    engine: "unavailable".to_string(),
                    extraction_method: "ocr_unavailable".to_string(),
                    duration_ms: 0,
                    text_angle_deg: None,
                    full_text: embedded_text.trim().to_string(),
                    lines: Vec::new(),
                });
            }
        }
    }

    Ok((pages, ocr_pages_run))
}

fn extract_docx(bytes: &[u8]) -> CoreResult<Vec<OcrPageResult>> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| CoreError::Validation(format!("invalid DOCX archive: {e}")))?;
    if archive.len() > MAX_DOCX_ENTRIES {
        return Err(CoreError::Validation(format!(
            "DOCX archive exceeds {MAX_DOCX_ENTRIES} entry safety limit"
        )));
    }
    let mut entry = archive
        .by_name("word/document.xml")
        .map_err(|_| CoreError::Validation("DOCX missing word/document.xml".to_string()))?;
    if entry.size() > (MAX_TEXT_PREVIEW_BYTES as u64) * 4 {
        return Err(CoreError::Validation(
            "DOCX word/document.xml exceeds uncompressed size safety limit".to_string(),
        ));
    }

    let mut xml = String::new();
    entry
        .by_ref()
        .take(MAX_TEXT_PREVIEW_BYTES as u64)
        .read_to_string(&mut xml)
        .map_err(CoreError::Io)?;

    let mut reader = XmlReader::from_str(&xml);
    reader.config_mut().trim_text(false);
    let mut out = String::new();
    let mut in_text = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => match e.name().as_ref() {
                "w:t" => in_text = true,
                "w:tab" => out.push('\t'),
                _ => {}
            },
            Ok(Event::Empty(e)) => match e.name().as_ref() {
                "w:tab" => out.push('\t'),
                "w:br" => out.push('\n'),
                _ => {}
            },
            Ok(Event::Text(t)) if in_text => {
                out.push_str(t.as_ref());
            }
            Ok(Event::End(e)) => match e.name().as_ref() {
                "w:t" => in_text = false,
                "w:p" | "w:tr" => out.push('\n'),
                "w:tc" => out.push_str(" | "),
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(err) => {
                return Err(CoreError::Validation(format!(
                    "DOCX XML parse error: {err}"
                )));
            }
            _ => {}
        }
    }

    Ok(vec![OcrPageResult {
        page_number: 1,
        width: 0,
        height: 0,
        engine: "quick-xml-docx".to_string(),
        extraction_method: "embedded_xml".to_string(),
        duration_ms: 0,
        text_angle_deg: None,
        full_text: out.trim().to_string(),
        lines: Vec::new(),
    }])
}

fn extract_spreadsheet(bytes: &[u8], filename: &str) -> CoreResult<Vec<OcrPageResult>> {
    if filename.to_ascii_lowercase().ends_with(".csv") {
        return Ok(extract_plain_text(bytes));
    }
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes))
        .map_err(|e| CoreError::Validation(format!("spreadsheet decode failed: {e}")))?;
    let sheet_names = workbook.sheet_names().to_vec();
    let mut pages = Vec::new();
    for (idx, name) in sheet_names.into_iter().enumerate() {
        if let Ok(range) = workbook.worksheet_range(&name) {
            let mut text = format!("# Sheet: {name}\n");
            for row in range.rows().take(1000) {
                let cells: Vec<String> = row.iter().map(|c| c.to_string()).collect();
                text.push_str(&cells.join("\t"));
                text.push('\n');
            }
            pages.push(OcrPageResult {
                page_number: (idx as u32) + 1,
                width: 0,
                height: 0,
                engine: "calamine".to_string(),
                extraction_method: "structured_table".to_string(),
                duration_ms: 0,
                text_angle_deg: None,
                full_text: text.trim().to_string(),
                lines: Vec::new(),
            });
        }
    }
    Ok(pages)
}

fn extract_plain_text(bytes: &[u8]) -> Vec<OcrPageResult> {
    let slice = if bytes.len() > MAX_TEXT_PREVIEW_BYTES {
        &bytes[..MAX_TEXT_PREVIEW_BYTES]
    } else {
        bytes
    };
    let text = String::from_utf8_lossy(slice).to_string();
    vec![OcrPageResult {
        page_number: 1,
        width: 0,
        height: 0,
        engine: "utf8-lossy".to_string(),
        extraction_method: "plain_text".to_string(),
        duration_ms: 0,
        text_angle_deg: None,
        full_text: text.trim().to_string(),
        lines: Vec::new(),
    }]
}

/// Deterministic pattern extraction clearly tagged as `Reported` hints for human verification.
fn extract_entity_hints(pages: &[OcrPageResult]) -> Vec<EntityHint> {
    let Ok(date_re) = Regex::new(r"\b(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}\b") else {
        return Vec::new();
    };
    let Ok(email_re) = Regex::new(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b") else {
        return Vec::new();
    };
    let Ok(money_re) = Regex::new(r"\$\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})?\b") else {
        return Vec::new();
    };
    let Ok(exhibit_re) = Regex::new(r"\b(?:EXHIBIT|CASE|MANIFEST|REF)[-\s#:]*[A-Z0-9-]{3,16}\b")
    else {
        return Vec::new();
    };

    let mut hints = Vec::new();
    for page in pages {
        let mut push_matches = |kind: &str, re: &Regex| {
            for m in re.find_iter(&page.full_text).take(25) {
                hints.push(EntityHint {
                    kind: kind.to_string(),
                    value: m.as_str().to_string(),
                    page_number: page.page_number,
                    epistemic_status: EpistemicStatus::Reported,
                });
            }
        };
        push_matches("date", &date_re);
        push_matches("email", &email_re);
        push_matches("amount", &money_re);
        push_matches("reference", &exhibit_re);
        if hints.len() >= 100 {
            hints.truncate(100);
            break;
        }
    }
    hints
}
