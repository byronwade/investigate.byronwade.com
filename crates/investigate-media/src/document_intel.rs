use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read};

use calamine::{open_workbook_auto_from_rs, DataRef, Reader, Xlsx};
use investigate_core::{
    scan_untrusted_evidence, CoreError, CoreResult, EpistemicStatus, MediaKind, OcrPageResult,
};
use investigate_ocr::OcrRouter;
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use regex::Regex;
use serde::{Deserialize, Serialize};
use zip::ZipArchive;

const MIN_EMBEDDED_PDF_CHARS: usize = 20;
const MIN_PRINTABLE_RATIO: f32 = 0.85;
const MAX_REPLACEMENT_RATIO: f32 = 0.01;
const MAX_CONTROL_RATIO: f32 = 0.02;
const VISUAL_DIVERGENCE_THRESHOLD: f32 = 0.25;
const MAX_TEXT_PREVIEW_BYTES: usize = 4 * 1024 * 1024;
const MAX_DOCUMENT_INPUT_BYTES: usize = 50 * 1024 * 1024;
const MAX_DOCX_ENTRIES: usize = 2048;

/// Quality telemetry computed on a PDF page's embedded text stream.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfStreamQuality {
    pub non_whitespace_chars: usize,
    pub printable_ratio: f32,
    pub replacement_char_ratio: f32,
    pub cid_token_count: usize,
    pub control_char_ratio: f32,
}

/// Forensic warning emitted when a PDF page's embedded stream diverges from visual content.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfPageWarning {
    pub page_number: u32,
    pub chosen_source: String,
    pub flags: Vec<String>,
    pub visual_divergence: f32,
    pub embedded_numeric_tokens: Vec<String>,
    pub visual_numeric_tokens: Vec<String>,
}

/// Deterministic entity hint extracted from document text (never treated as verified fact).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityHint {
    pub kind: String,
    pub value: String,
    pub page_number: u32,
    pub epistemic_status: EpistemicStatus,
}

/// Structured table AST extracted from CSV, spreadsheet, or DOCX sources.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredTable {
    pub title: String,
    pub page_number: u32,
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
    #[serde(default)]
    pub truncated: bool,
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
    #[serde(default)]
    pub pdf_warnings: Vec<PdfPageWarning>,
    #[serde(default)]
    pub tables: Vec<StructuredTable>,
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
    let (pages, ocr_pages_run, pdf_warnings, tables) = match kind {
        MediaKind::Pdf => {
            let (pages, ocr_run, warnings) = extract_pdf(bytes, ocr_router)?;
            (pages, ocr_run, warnings, Vec::new())
        }
        MediaKind::Document => {
            let (pages, tables) = extract_docx(bytes)?;
            (pages, 0, Vec::new(), tables)
        }
        MediaKind::Spreadsheet => {
            let (pages, tables) = extract_spreadsheet(bytes, filename)?;
            (pages, 0, Vec::new(), tables)
        }
        MediaKind::Text => (extract_plain_text(bytes), 0, Vec::new(), Vec::new()),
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
        pdf_warnings,
        tables,
    })
}

/// Compute embedded PDF stream validity ratios and `cid:` glyph artifacts.
#[must_use]
pub fn compute_pdf_stream_quality(text: &str) -> PdfStreamQuality {
    let mut non_whitespace_chars = 0_usize;
    let mut printable_chars = 0_usize;
    let mut replacement_chars = 0_usize;
    let mut control_chars = 0_usize;

    for ch in text.chars() {
        if ch.is_whitespace() {
            continue;
        }
        non_whitespace_chars += 1;
        if ch == '\u{FFFD}' {
            replacement_chars += 1;
            continue;
        }
        let code = ch as u32;
        if (code < 0x20 && ch != '\t' && ch != '\n' && ch != '\r') || code == 0x7F {
            control_chars += 1;
            continue;
        }
        if (0x20..=0x7E).contains(&code) || code >= 0xA0 {
            printable_chars += 1;
        }
    }

    let cid_token_count = Regex::new(r"(?i)cid:\d+")
        .map(|re| re.find_iter(text).count())
        .unwrap_or(0);

    if non_whitespace_chars == 0 {
        return PdfStreamQuality {
            non_whitespace_chars: 0,
            printable_ratio: 0.0,
            replacement_char_ratio: 0.0,
            cid_token_count,
            control_char_ratio: 0.0,
        };
    }

    let denom = non_whitespace_chars as f32;
    PdfStreamQuality {
        non_whitespace_chars,
        printable_ratio: printable_chars as f32 / denom,
        replacement_char_ratio: replacement_chars as f32 / denom,
        cid_token_count,
        control_char_ratio: control_chars as f32 / denom,
    }
}

/// Extract normalized deduplicated currency, date, and numeric tokens (`>= 3` digits).
#[must_use]
pub fn extract_numeric_date_tokens(text: &str) -> Vec<String> {
    let Ok(re) = Regex::new(
        r"(?:(?:\$\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\$\d+(?:\.\d{2})?)\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}/\d{1,2}/\d{2,4}\b|\b\d{3,}\b)",
    ) else {
        return Vec::new();
    };
    let mut set = BTreeSet::new();
    for m in re.find_iter(text) {
        set.insert(m.as_str().trim().to_string());
    }
    set.into_iter().collect()
}

/// Compute normalized token Jaccard divergence (`0.0` identical, `1.0` disjoint).
#[must_use]
pub fn compute_token_jaccard_divergence(a: &str, b: &str) -> f32 {
    let tokenize = |s: &str| -> BTreeSet<String> {
        s.split(|c: char| {
            !(c.is_ascii_alphanumeric() || c == '$' || c == '.' || c == '/' || c == '-')
        })
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
        .collect()
    };
    let set_a = tokenize(a);
    let set_b = tokenize(b);
    if set_a.is_empty() && set_b.is_empty() {
        return 0.0;
    }
    let intersection = set_a.intersection(&set_b).count();
    let union = set_a.len() + set_b.len() - intersection;
    if union == 0 {
        return 0.0;
    }
    1.0 - (intersection as f32 / union as f32)
}

/// Evaluate embedded PDF text against optional visual OCR text and embedded-image presence.
/// Returns `(extraction_method, selected_text, optional_warning)`.
#[must_use]
pub fn evaluate_pdf_dual_layer(
    page_number: u32,
    embedded_text: &str,
    visual_ocr_text: Option<&str>,
    has_embedded_images: bool,
) -> (String, String, Option<PdfPageWarning>) {
    let quality = compute_pdf_stream_quality(embedded_text);
    let scan = scan_untrusted_evidence(embedded_text);
    let mut flags: Vec<String> = Vec::new();

    let is_sparse = quality.non_whitespace_chars < MIN_EMBEDDED_PDF_CHARS;
    if is_sparse {
        flags.push("empty_or_sparse_stream".to_string());
    }

    let is_broken_cmap = quality.non_whitespace_chars > 0
        && (quality.printable_ratio < MIN_PRINTABLE_RATIO
            || quality.replacement_char_ratio > MAX_REPLACEMENT_RATIO
            || quality.cid_token_count > 0
            || quality.control_char_ratio > MAX_CONTROL_RATIO);
    if is_broken_cmap {
        flags.push("broken_tounicode_cmap".to_string());
    }

    if has_embedded_images {
        flags.push("high_raster_coverage".to_string());
    }

    let embedded_numeric_tokens = extract_numeric_date_tokens(embedded_text);
    let visual_numeric_tokens = visual_ocr_text
        .map(extract_numeric_date_tokens)
        .unwrap_or_default();

    let mut visual_divergence = 0.0_f32;
    let mut has_numeric_mismatch = false;
    let mut has_hidden_injection = false;

    if let Some(vis) = visual_ocr_text {
        if quality.non_whitespace_chars > 0 {
            visual_divergence = compute_token_jaccard_divergence(embedded_text, vis);
            if embedded_numeric_tokens != visual_numeric_tokens {
                has_numeric_mismatch = true;
                flags.push("numeric_mismatch".to_string());
            }
            if visual_divergence > VISUAL_DIVERGENCE_THRESHOLD {
                flags.push("text_layer_mismatch".to_string());
            }
            let vis_scan = scan_untrusted_evidence(vis);
            if scan.suspicious && !vis_scan.suspicious {
                has_hidden_injection = true;
                flags.push("hidden_injection_signal".to_string());
            }
        }
    } else if scan.suspicious {
        has_hidden_injection = true;
        flags.push("hidden_injection_signal".to_string());
    }

    // Mixed digital-header + embedded raster scan pages legitimately carry different tokens
    // between header text and scanned body, so merge them unless stream is broken or injected.
    let prefer_visual = is_sparse
        || is_broken_cmap
        || has_hidden_injection
        || (has_numeric_mismatch && !has_embedded_images);

    let (method, selected_text) = if let Some(vis) = visual_ocr_text {
        let vis_trimmed = vis.trim();
        let emb_trimmed = embedded_text.trim();
        if prefer_visual && !vis_trimmed.is_empty() {
            ("visual_ocr_preferred".to_string(), vis_trimmed.to_string())
        } else if has_embedded_images && !vis_trimmed.is_empty() && !emb_trimmed.is_empty() {
            (
                "merged_dual_layer".to_string(),
                format!("{emb_trimmed}\n{vis_trimmed}"),
            )
        } else {
            ("embedded_text".to_string(), emb_trimmed.to_string())
        }
    } else {
        (
            "embedded_text".to_string(),
            embedded_text.trim().to_string(),
        )
    };

    let warning = if flags.is_empty() {
        None
    } else {
        Some(PdfPageWarning {
            page_number,
            chosen_source: method.clone(),
            flags,
            visual_divergence,
            embedded_numeric_tokens,
            visual_numeric_tokens,
        })
    };

    (method, selected_text, warning)
}

const MAX_FORM_RESOURCE_DEPTH: usize = 4;

fn resources_dict_has_image(
    doc: &lopdf::Document,
    resources: &lopdf::Dictionary,
    depth: usize,
    visited: &mut BTreeSet<lopdf::ObjectId>,
) -> bool {
    if depth > MAX_FORM_RESOURCE_DEPTH {
        return false;
    }
    let Ok(xobj_obj) = resources.get(b"XObject") else {
        return false;
    };
    let resolved_dict = match xobj_obj {
        lopdf::Object::Dictionary(d) => Some(d),
        lopdf::Object::Reference(id) => doc.get_dictionary(*id).ok(),
        _ => None,
    };
    let Some(xobjects) = resolved_dict else {
        return false;
    };
    for (_, val) in xobjects.iter() {
        let (stream_dict, ref_id) = match val {
            lopdf::Object::Stream(s) => (Some(&s.dict), None),
            lopdf::Object::Reference(id) => match doc.get_object(*id) {
                Ok(lopdf::Object::Stream(s)) => (Some(&s.dict), Some(*id)),
                Ok(lopdf::Object::Dictionary(d)) => (Some(d), Some(*id)),
                _ => (None, Some(*id)),
            },
            lopdf::Object::Dictionary(d) => (Some(d), None),
            _ => (None, None),
        };
        if let Some(id) = ref_id {
            if !visited.insert(id) {
                continue;
            }
        }
        let Some(d) = stream_dict else {
            continue;
        };
        let Ok(subtype) = d.get(b"Subtype").and_then(lopdf::Object::as_name) else {
            continue;
        };
        if subtype == b"Image" {
            return true;
        }
        if subtype == b"Form" {
            if let Ok(nested_obj) = d.get(b"Resources") {
                let nested_dict = match nested_obj {
                    lopdf::Object::Dictionary(nd) => Some(nd),
                    lopdf::Object::Reference(nid) => {
                        if visited.insert(*nid) {
                            doc.get_dictionary(*nid).ok()
                        } else {
                            None
                        }
                    }
                    _ => None,
                };
                if let Some(nd) = nested_dict {
                    if resources_dict_has_image(doc, nd, depth + 1, visited) {
                        return true;
                    }
                }
            }
        }
    }
    false
}

fn page_has_embedded_images(doc: &lopdf::Document, page_id: lopdf::ObjectId) -> bool {
    let Ok((direct_resources, indirect_resource_ids)) = doc.get_page_resources(page_id) else {
        return false;
    };
    let mut visited = BTreeSet::new();
    if let Some(resources) = direct_resources {
        if resources_dict_has_image(doc, resources, 0, &mut visited) {
            return true;
        }
    }
    for res_id in indirect_resource_ids {
        if !visited.insert(res_id) {
            continue;
        }
        if let Ok(resources) = doc.get_dictionary(res_id) {
            if resources_dict_has_image(doc, resources, 0, &mut visited) {
                return true;
            }
        }
    }
    false
}

fn extract_pdf(
    bytes: &[u8],
    ocr_router: &OcrRouter,
) -> CoreResult<(Vec<OcrPageResult>, u32, Vec<PdfPageWarning>)> {
    let embedded_pages: Vec<(u32, String, bool)> = match lopdf::Document::load_mem(bytes) {
        Ok(doc) => {
            let mut entries: Vec<(u32, lopdf::ObjectId)> = doc.get_pages().into_iter().collect();
            entries.sort_by_key(|(p, _)| *p);
            entries
                .into_iter()
                .map(|(p, page_id)| {
                    let text = doc.extract_text(&[p]).unwrap_or_default();
                    let has_img = page_has_embedded_images(&doc, page_id);
                    (p, text, has_img)
                })
                .collect()
        }
        Err(_) => {
            let count = ocr_router.pdf_page_count(bytes).unwrap_or(1);
            (1..=count).map(|p| (p, String::new(), true)).collect()
        }
    };

    let mut pages = Vec::with_capacity(embedded_pages.len());
    let mut warnings = Vec::new();
    let mut ocr_pages_run = 0_u32;

    for (page_num, embedded_text, has_images) in embedded_pages {
        let quality = compute_pdf_stream_quality(&embedded_text);
        let scan = scan_untrusted_evidence(&embedded_text);
        let is_sparse = quality.non_whitespace_chars < MIN_EMBEDDED_PDF_CHARS;
        let is_broken_cmap = quality.non_whitespace_chars > 0
            && (quality.printable_ratio < MIN_PRINTABLE_RATIO
                || quality.replacement_char_ratio > MAX_REPLACEMENT_RATIO
                || quality.cid_token_count > 0
                || quality.control_char_ratio > MAX_CONTROL_RATIO);
        let needs_ocr = is_sparse || is_broken_cmap || has_images || scan.suspicious;

        if !needs_ocr {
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

        match ocr_router.recognize_pdf_page(bytes, page_num) {
            Ok(mut ocr_page) => {
                ocr_pages_run += 1;
                let (method, selected_text, maybe_warn) = evaluate_pdf_dual_layer(
                    page_num,
                    &embedded_text,
                    Some(&ocr_page.full_text),
                    has_images,
                );
                if let Some(w) = maybe_warn {
                    warnings.push(w);
                }
                ocr_page.extraction_method = method;
                ocr_page.full_text = selected_text;
                if ocr_page.extraction_method == "embedded_text" {
                    ocr_page.lines.clear();
                }
                pages.push(ocr_page);
            }
            Err(_) => {
                let (_, selected_text, maybe_warn) =
                    evaluate_pdf_dual_layer(page_num, &embedded_text, None, has_images);
                if let Some(w) = maybe_warn {
                    warnings.push(w);
                }
                pages.push(OcrPageResult {
                    page_number: page_num,
                    width: 0,
                    height: 0,
                    engine: "unavailable".to_string(),
                    extraction_method: "ocr_unavailable".to_string(),
                    duration_ms: 0,
                    text_angle_deg: None,
                    full_text: selected_text,
                    lines: Vec::new(),
                });
            }
        }
    }

    Ok((pages, ocr_pages_run, warnings))
}

const MAX_TABLE_ROWS: usize = 501;
const MAX_TABLE_COLS: usize = 64;
const MAX_TABLE_CELLS: usize = 16_000;
const MAX_TABLE_BYTES: usize = 2 * 1024 * 1024;
const MAX_SPREADSHEET_INDEX_ROWS: usize = 1000;
const MAX_SPREADSHEET_INDEX_COLS: usize = 256;
const MAX_XLSX_SCAN_CELLS: usize = 200_000;

/// Parse RFC 4180 CSV content handling quoted fields, escaped quotes (`""`), and CRLF/LF.
/// Preserves raw cell whitespace and empty records (including final quoted empty record);
/// applies optional row/column/cell/byte bounds and returns `(rows, truncated)`.
#[must_use]
pub fn parse_csv_rows_bounded(
    input: &str,
    max_rows: Option<usize>,
    max_cols: Option<usize>,
    max_cells: Option<usize>,
    max_bytes: Option<usize>,
) -> (Vec<Vec<String>>, bool) {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut in_quotes = false;
    let mut total_bytes = 0_usize;
    let mut total_cells = 0_usize;
    let mut truncated = false;
    let mut skip_rest_of_row = false;
    let mut record_started = false;
    let mut stop_parsing = false;
    let mut chars = input.chars().peekable();

    let push_cell = |row: &mut Vec<String>,
                     cell: &mut String,
                     total_bytes: &mut usize,
                     total_cells: &mut usize,
                     skip_rest_of_row: &mut bool,
                     truncated: &mut bool|
     -> bool {
        if *skip_rest_of_row {
            cell.clear();
            return true;
        }
        if let Some(cap_cols) = max_cols {
            if row.len() >= cap_cols {
                *skip_rest_of_row = true;
                *truncated = true;
                cell.clear();
                return true;
            }
        }
        if let Some(cap_cells) = max_cells {
            if *total_cells >= cap_cells {
                *truncated = true;
                cell.clear();
                return false;
            }
        }
        if let Some(cap_bytes) = max_bytes {
            let next_bytes = total_bytes.saturating_add(cell.len());
            if next_bytes > cap_bytes {
                *truncated = true;
                cell.clear();
                return false;
            }
            *total_bytes = next_bytes;
        } else {
            *total_bytes = total_bytes.saturating_add(cell.len());
        }
        *total_cells = total_cells.saturating_add(1);
        row.push(std::mem::take(cell));
        true
    };

    let finish_row = |rows: &mut Vec<Vec<String>>,
                      row: &mut Vec<String>,
                      skip_rest_of_row: &mut bool,
                      record_started: &mut bool,
                      truncated: &mut bool|
     -> bool {
        *skip_rest_of_row = false;
        *record_started = false;
        if let Some(cap_rows) = max_rows {
            if rows.len() >= cap_rows {
                *truncated = true;
                row.clear();
                return false;
            }
        }
        rows.push(std::mem::take(row));
        true
    };

    while let Some(ch) = chars.next() {
        record_started = true;
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    if !skip_rest_of_row {
                        if let Some(cap_bytes) = max_bytes {
                            if total_bytes.saturating_add(cell.len()).saturating_add(1) > cap_bytes
                            {
                                truncated = true;
                                stop_parsing = true;
                                break;
                            }
                        }
                        cell.push('"');
                    }
                } else {
                    in_quotes = false;
                }
            } else if !skip_rest_of_row {
                if let Some(cap_bytes) = max_bytes {
                    if total_bytes
                        .saturating_add(cell.len())
                        .saturating_add(ch.len_utf8())
                        > cap_bytes
                    {
                        truncated = true;
                        stop_parsing = true;
                        break;
                    }
                }
                cell.push(ch);
            }
            continue;
        }
        match ch {
            '"' => {
                in_quotes = true;
            }
            ',' => {
                if !push_cell(
                    &mut row,
                    &mut cell,
                    &mut total_bytes,
                    &mut total_cells,
                    &mut skip_rest_of_row,
                    &mut truncated,
                ) {
                    stop_parsing = true;
                    break;
                }
            }
            '\r' => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                if !push_cell(
                    &mut row,
                    &mut cell,
                    &mut total_bytes,
                    &mut total_cells,
                    &mut skip_rest_of_row,
                    &mut truncated,
                ) {
                    stop_parsing = true;
                    break;
                }
                if !finish_row(
                    &mut rows,
                    &mut row,
                    &mut skip_rest_of_row,
                    &mut record_started,
                    &mut truncated,
                ) {
                    stop_parsing = true;
                    break;
                }
            }
            '\n' => {
                if !push_cell(
                    &mut row,
                    &mut cell,
                    &mut total_bytes,
                    &mut total_cells,
                    &mut skip_rest_of_row,
                    &mut truncated,
                ) {
                    stop_parsing = true;
                    break;
                }
                if !finish_row(
                    &mut rows,
                    &mut row,
                    &mut skip_rest_of_row,
                    &mut record_started,
                    &mut truncated,
                ) {
                    stop_parsing = true;
                    break;
                }
            }
            _ => {
                if !skip_rest_of_row {
                    if let Some(cap_bytes) = max_bytes {
                        if total_bytes
                            .saturating_add(cell.len())
                            .saturating_add(ch.len_utf8())
                            > cap_bytes
                        {
                            truncated = true;
                            stop_parsing = true;
                            break;
                        }
                    }
                    cell.push(ch);
                }
            }
        }
    }

    if record_started && !stop_parsing {
        if push_cell(
            &mut row,
            &mut cell,
            &mut total_bytes,
            &mut total_cells,
            &mut skip_rest_of_row,
            &mut truncated,
        ) {
            let _ = finish_row(
                &mut rows,
                &mut row,
                &mut skip_rest_of_row,
                &mut record_started,
                &mut truncated,
            );
        }
    } else if record_started && !row.is_empty() && max_rows.is_none_or(|cap| rows.len() < cap) {
        rows.push(row);
    }

    (rows, truncated)
}

fn is_invisible_non_content(c: char) -> bool {
    matches!(
        c,
        '\u{FEFF}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{2060}' | '\u{00AD}'
    ) || c.is_control()
}

fn has_visible_content(s: &str) -> bool {
    s.chars()
        .any(|c| !c.is_whitespace() && !is_invisible_non_content(c))
}

/// Stream RFC 4180 CSV into search-indexable flat text capped at `max_bytes`
/// without allocating a row/cell AST matrix.
fn format_csv_index_text(input: &str, max_bytes: usize) -> String {
    let mut out = String::with_capacity(input.len().min(max_bytes));
    let mut in_quotes = false;
    let mut has_content = false;
    let mut chars = input.chars().peekable();

    let push_str_bounded = |out: &mut String, s: &str| -> bool {
        if out.len().saturating_add(s.len()) > max_bytes {
            return false;
        }
        out.push_str(s);
        true
    };
    let push_char_bounded = |out: &mut String, ch: char| -> bool {
        if out.len().saturating_add(ch.len_utf8()) > max_bytes {
            return false;
        }
        out.push(ch);
        true
    };

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    has_content = true;
                    if !push_char_bounded(&mut out, '"') {
                        break;
                    }
                } else {
                    in_quotes = false;
                }
            } else {
                if !ch.is_whitespace() && !is_invisible_non_content(ch) {
                    has_content = true;
                }
                if !push_char_bounded(&mut out, ch) {
                    break;
                }
            }
            continue;
        }
        match ch {
            '"' => in_quotes = true,
            ',' => {
                if !push_str_bounded(&mut out, " | ") {
                    break;
                }
            }
            '\r' => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                if !push_char_bounded(&mut out, '\n') {
                    break;
                }
            }
            '\n' => {
                if !push_char_bounded(&mut out, '\n') {
                    break;
                }
            }
            _ => {
                if !ch.is_whitespace() && !is_invisible_non_content(ch) {
                    has_content = true;
                }
                if !push_char_bounded(&mut out, ch) {
                    break;
                }
            }
        }
    }

    if !has_content {
        return String::new();
    }
    out
}

/// Parse RFC 4180 CSV content handling quoted fields, escaped quotes (`""`), and CRLF/LF.
/// Caps output at bounded display table limits while preserving raw cell whitespace and empty records.
#[must_use]
pub fn parse_csv_rows(input: &str) -> Vec<Vec<String>> {
    parse_csv_rows_bounded(
        input,
        Some(MAX_TABLE_ROWS),
        Some(MAX_TABLE_COLS),
        Some(MAX_TABLE_CELLS),
        Some(MAX_TABLE_BYTES),
    )
    .0
}

fn build_structured_table(
    title: String,
    page_number: u32,
    raw_rows: Vec<Vec<String>>,
    initial_truncated: bool,
) -> Option<StructuredTable> {
    if raw_rows.is_empty() {
        return None;
    }
    let mut truncated = initial_truncated;
    let mut bounded_rows: Vec<Vec<String>> = Vec::with_capacity(raw_rows.len().min(MAX_TABLE_ROWS));
    let mut total_bytes = 0_usize;
    let mut max_width = 0_usize;

    for mut row in raw_rows {
        if bounded_rows.len() >= MAX_TABLE_ROWS {
            truncated = true;
            break;
        }
        if row.len() > MAX_TABLE_COLS {
            row.truncate(MAX_TABLE_COLS);
            truncated = true;
        }
        let next_width = max_width.max(row.len());
        let next_row_count = bounded_rows.len() + 1;
        if next_width > 0 && next_row_count.saturating_mul(next_width) > MAX_TABLE_CELLS {
            truncated = true;
            break;
        }
        let row_bytes: usize = row.iter().map(String::len).sum();
        if total_bytes.saturating_add(row_bytes) > MAX_TABLE_BYTES {
            truncated = true;
            break;
        }
        total_bytes = total_bytes.saturating_add(row_bytes);
        max_width = next_width;
        bounded_rows.push(row);
    }

    if bounded_rows.is_empty()
        || !bounded_rows
            .iter()
            .any(|row| row.iter().any(|cell| has_visible_content(cell)))
    {
        return None;
    }
    for r in &mut bounded_rows {
        if r.len() < max_width {
            r.resize(max_width, String::new());
        }
    }
    let headers = bounded_rows.remove(0);
    Some(StructuredTable {
        title,
        page_number,
        headers,
        rows: bounded_rows,
        truncated,
    })
}

fn extract_docx(bytes: &[u8]) -> CoreResult<(Vec<OcrPageResult>, Vec<StructuredTable>)> {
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
    let mut has_source_content = false;
    let mut table_depth = 0_usize;
    let mut in_cell = false;
    let mut current_table: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_cell = String::new();
    let mut tables: Vec<StructuredTable> = Vec::new();

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => match e.name().as_ref() {
                "w:t" => in_text = true,
                "w:tab" => {
                    out.push('\t');
                    if in_cell {
                        current_cell.push(' ');
                    }
                }
                "w:tbl" => {
                    table_depth += 1;
                    if table_depth == 1 {
                        current_table.clear();
                    }
                }
                "w:tr" if table_depth == 1 => {
                    current_row.clear();
                }
                "w:tc" if table_depth == 1 => {
                    in_cell = true;
                    current_cell.clear();
                }
                _ => {}
            },
            Ok(Event::Empty(e)) => match e.name().as_ref() {
                "w:tab" => {
                    out.push('\t');
                    if in_cell {
                        current_cell.push(' ');
                    }
                }
                "w:br" => {
                    out.push('\n');
                    if in_cell {
                        current_cell.push(' ');
                    }
                }
                _ => {}
            },
            Ok(Event::Text(t)) if in_text => {
                out.push_str(t.as_ref());
                if has_visible_content(t.as_ref()) {
                    has_source_content = true;
                }
                if in_cell {
                    current_cell.push_str(t.as_ref());
                }
            }
            Ok(Event::End(e)) => match e.name().as_ref() {
                "w:t" => in_text = false,
                "w:p" => {
                    out.push('\n');
                    if in_cell && !current_cell.is_empty() && !current_cell.ends_with(' ') {
                        current_cell.push(' ');
                    }
                }
                "w:tc" => {
                    out.push_str(" | ");
                    if table_depth == 1 && in_cell {
                        current_row.push(current_cell.trim().to_string());
                        current_cell.clear();
                        in_cell = false;
                    }
                }
                "w:tr" => {
                    out.push('\n');
                    if table_depth == 1 && current_row.iter().any(|c| has_visible_content(c)) {
                        current_table.push(std::mem::take(&mut current_row));
                    } else {
                        current_row.clear();
                    }
                }
                "w:tbl" => {
                    if table_depth == 1 {
                        let title = format!("Table {}", tables.len() + 1);
                        if let Some(table) = build_structured_table(
                            title,
                            1,
                            std::mem::take(&mut current_table),
                            false,
                        ) {
                            tables.push(table);
                        }
                    }
                    table_depth = table_depth.saturating_sub(1);
                }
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

    let pages = if has_source_content {
        vec![OcrPageResult {
            page_number: 1,
            width: 0,
            height: 0,
            engine: "quick-xml-docx".to_string(),
            extraction_method: "embedded_xml".to_string(),
            duration_ms: 0,
            text_angle_deg: None,
            full_text: out.trim().to_string(),
            lines: Vec::new(),
        }]
    } else {
        Vec::new()
    };
    Ok((pages, tables))
}

fn format_xlsx_data_ref(val: &DataRef<'_>) -> String {
    match val {
        DataRef::Int(v) => v.to_string(),
        DataRef::Float(v) => v.to_string(),
        DataRef::String(v) => v.clone(),
        DataRef::SharedString(v) => (*v).to_string(),
        DataRef::Bool(v) => v.to_string(),
        DataRef::DateTime(v) => format!("{v}"),
        DataRef::DateTimeIso(v) | DataRef::DurationIso(v) => v.clone(),
        DataRef::Error(e) => format!("{e}"),
        DataRef::Empty => String::new(),
    }
}

fn extract_xlsx_streaming(bytes: &[u8]) -> CoreResult<(Vec<OcrPageResult>, Vec<StructuredTable>)> {
    {
        let mut archive = ZipArchive::new(Cursor::new(bytes))
            .map_err(|e| CoreError::Validation(format!("XLSX zip decode failed: {e}")))?;
        if archive.len() > MAX_DOCX_ENTRIES {
            return Err(CoreError::Validation(
                "XLSX archive exceeds entry safety limit".to_string(),
            ));
        }
        let mut total_uncompressed = 0_u64;
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index(i) {
                total_uncompressed = total_uncompressed.saturating_add(entry.size());
                if total_uncompressed > MAX_DOCUMENT_INPUT_BYTES as u64 {
                    return Err(CoreError::Validation(
                        "XLSX archive exceeds uncompressed safety limit".to_string(),
                    ));
                }
            }
        }
    }
    let mut xlsx: Xlsx<_> = Xlsx::new(Cursor::new(bytes))
        .map_err(|e| CoreError::Validation(format!("XLSX decode failed: {e}")))?;
    let sheet_names = xlsx.sheet_names().to_vec();
    let mut pages = Vec::new();
    let mut tables = Vec::new();
    for (idx, name) in sheet_names.into_iter().enumerate() {
        let page_number = (idx as u32) + 1;
        let Ok(mut reader) = xlsx.worksheet_cells_reader(&name) else {
            continue;
        };
        let mut index_rows: BTreeMap<usize, BTreeMap<usize, String>> = BTreeMap::new();
        let mut table_rows: BTreeMap<usize, BTreeMap<usize, String>> = BTreeMap::new();
        let mut index_bytes = 0_usize;
        let mut table_cells = 0_usize;
        let mut table_bytes = 0_usize;
        let mut scanned_cells = 0_usize;
        let mut sheet_truncated = false;

        while let Some(cell) = reader
            .next_cell()
            .map_err(|e| CoreError::Validation(format!("XLSX stream error: {e}")))?
        {
            scanned_cells = scanned_cells.saturating_add(1);
            if scanned_cells > MAX_XLSX_SCAN_CELLS {
                sheet_truncated = true;
                break;
            }
            let (r_u32, c_u32) = cell.get_position();
            let r = r_u32 as usize;
            let c = c_u32 as usize;
            let s = format_xlsx_data_ref(cell.get_value());
            if r < MAX_SPREADSHEET_INDEX_ROWS
                && c < MAX_SPREADSHEET_INDEX_COLS
                && index_bytes.saturating_add(s.len()) <= MAX_TEXT_PREVIEW_BYTES
            {
                index_bytes = index_bytes.saturating_add(s.len());
                index_rows.entry(r).or_default().insert(c, s.clone());
            }
            if r >= MAX_TABLE_ROWS || c >= MAX_TABLE_COLS {
                sheet_truncated = true;
                continue;
            }
            if table_cells >= MAX_TABLE_CELLS
                || table_bytes.saturating_add(s.len()) > MAX_TABLE_BYTES
            {
                sheet_truncated = true;
                continue;
            }
            table_bytes = table_bytes.saturating_add(s.len());
            table_cells = table_cells.saturating_add(1);
            table_rows.entry(r).or_default().insert(c, s);
        }

        let has_non_empty_cell = index_rows
            .values()
            .any(|cols| cols.values().any(|v| has_visible_content(v)));
        let mut text = format!("# Sheet: {name}\n");
        for cols in index_rows.into_values() {
            if text.len() >= MAX_TEXT_PREVIEW_BYTES {
                break;
            }
            let max_col = cols.keys().next_back().copied().unwrap_or(0);
            for col_idx in 0..=max_col {
                if col_idx > 0 && text.len() < MAX_TEXT_PREVIEW_BYTES {
                    text.push('\t');
                }
                let val = cols.get(&col_idx).map(String::as_str).unwrap_or("");
                if text.len().saturating_add(val.len()) > MAX_TEXT_PREVIEW_BYTES {
                    break;
                }
                text.push_str(val);
            }
            if text.len() < MAX_TEXT_PREVIEW_BYTES {
                text.push('\n');
            }
        }

        let sheet_rows: Vec<Vec<String>> = table_rows
            .into_values()
            .map(|cols| {
                let max_col = cols.keys().next_back().copied().unwrap_or(0);
                let mut row = Vec::with_capacity(max_col.saturating_add(1));
                for col_idx in 0..=max_col {
                    row.push(cols.get(&col_idx).cloned().unwrap_or_default());
                }
                row
            })
            .collect();
        if let Some(table) = build_structured_table(name, page_number, sheet_rows, sheet_truncated)
        {
            tables.push(table);
        }
        if has_non_empty_cell {
            pages.push(OcrPageResult {
                page_number,
                width: 0,
                height: 0,
                engine: "calamine-streaming".to_string(),
                extraction_method: "structured_table".to_string(),
                duration_ms: 0,
                text_angle_deg: None,
                full_text: text.trim().to_string(),
                lines: Vec::new(),
            });
        }
    }
    Ok((pages, tables))
}

fn extract_spreadsheet(
    bytes: &[u8],
    filename: &str,
) -> CoreResult<(Vec<OcrPageResult>, Vec<StructuredTable>)> {
    let lower_name = filename.to_ascii_lowercase();
    if lower_name.ends_with(".csv") {
        let slice = if bytes.len() > MAX_TEXT_PREVIEW_BYTES {
            &bytes[..MAX_TEXT_PREVIEW_BYTES]
        } else {
            bytes
        };
        let raw_lossy = String::from_utf8_lossy(slice);
        let raw = raw_lossy.strip_prefix('\u{FEFF}').unwrap_or(&raw_lossy);
        let text = format_csv_index_text(raw, MAX_TEXT_PREVIEW_BYTES);
        if !has_visible_content(&text) {
            return Ok((Vec::new(), Vec::new()));
        }
        let (display_rows, display_truncated) = parse_csv_rows_bounded(
            raw,
            Some(MAX_TABLE_ROWS),
            Some(MAX_TABLE_COLS),
            Some(MAX_TABLE_CELLS),
            Some(MAX_TABLE_BYTES),
        );
        let tables =
            build_structured_table(filename.to_string(), 1, display_rows, display_truncated)
                .into_iter()
                .collect();
        return Ok((
            vec![OcrPageResult {
                page_number: 1,
                width: 0,
                height: 0,
                engine: "csv-rfc4180".to_string(),
                extraction_method: "structured_table".to_string(),
                duration_ms: 0,
                text_angle_deg: None,
                full_text: text,
                lines: Vec::new(),
            }],
            tables,
        ));
    }
    let is_xlsx_zip = lower_name.ends_with(".xlsx")
        || lower_name.ends_with(".xlsm")
        || (bytes.starts_with(b"PK\x03\x04")
            && ZipArchive::new(Cursor::new(bytes))
                .ok()
                .is_some_and(|mut z| z.by_name("xl/workbook.xml").is_ok()));
    if is_xlsx_zip {
        return extract_xlsx_streaming(bytes);
    }
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes))
        .map_err(|e| CoreError::Validation(format!("spreadsheet decode failed: {e}")))?;
    let sheet_names = workbook.sheet_names().to_vec();
    let mut pages = Vec::new();
    let mut tables = Vec::new();
    for (idx, name) in sheet_names.into_iter().enumerate() {
        let page_number = (idx as u32) + 1;
        if let Ok(range) = workbook.worksheet_range(&name) {
            let mut text = format!("# Sheet: {name}\n");
            let mut has_non_empty_cell = false;
            let mut sheet_rows: Vec<Vec<String>> = Vec::new();
            let mut sheet_truncated = false;
            let mut sheet_cells = 0_usize;
            let mut sheet_bytes = 0_usize;
            let mut stop_table_collect = false;
            for (row_idx, row) in range.rows().take(MAX_SPREADSHEET_INDEX_ROWS).enumerate() {
                if text.len() < MAX_TEXT_PREVIEW_BYTES {
                    for (col_idx, cell) in row.iter().take(MAX_SPREADSHEET_INDEX_COLS).enumerate() {
                        let s = cell.to_string();
                        if has_visible_content(&s) {
                            has_non_empty_cell = true;
                        }
                        if col_idx > 0 && text.len() < MAX_TEXT_PREVIEW_BYTES {
                            text.push('\t');
                        }
                        if text.len().saturating_add(s.len()) > MAX_TEXT_PREVIEW_BYTES {
                            break;
                        }
                        text.push_str(&s);
                    }
                    if text.len() < MAX_TEXT_PREVIEW_BYTES {
                        text.push('\n');
                    }
                }
                if stop_table_collect {
                    continue;
                }
                if row_idx >= MAX_TABLE_ROWS {
                    sheet_truncated = true;
                    stop_table_collect = true;
                    continue;
                }
                let mut bounded_row = Vec::with_capacity(row.len().min(MAX_TABLE_COLS));
                for (col_idx, cell) in row.iter().enumerate() {
                    if col_idx >= MAX_TABLE_COLS {
                        sheet_truncated = true;
                        break;
                    }
                    if sheet_cells >= MAX_TABLE_CELLS {
                        sheet_truncated = true;
                        stop_table_collect = true;
                        break;
                    }
                    let s = cell.to_string();
                    if has_visible_content(&s) {
                        has_non_empty_cell = true;
                    }
                    if sheet_bytes.saturating_add(s.len()) > MAX_TABLE_BYTES {
                        sheet_truncated = true;
                        stop_table_collect = true;
                        break;
                    }
                    sheet_bytes = sheet_bytes.saturating_add(s.len());
                    sheet_cells = sheet_cells.saturating_add(1);
                    bounded_row.push(s);
                }
                if !bounded_row.is_empty() || !stop_table_collect {
                    sheet_rows.push(bounded_row);
                }
            }
            if let Some(table) =
                build_structured_table(name, page_number, sheet_rows, sheet_truncated)
            {
                tables.push(table);
            }
            if has_non_empty_cell {
                pages.push(OcrPageResult {
                    page_number,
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
    }
    Ok((pages, tables))
}

fn extract_plain_text(bytes: &[u8]) -> Vec<OcrPageResult> {
    let slice = if bytes.len() > MAX_TEXT_PREVIEW_BYTES {
        &bytes[..MAX_TEXT_PREVIEW_BYTES]
    } else {
        bytes
    };
    let text = String::from_utf8_lossy(slice);
    let trimmed = text.strip_prefix('\u{FEFF}').unwrap_or(&text).trim();
    if !has_visible_content(trimmed) {
        return Vec::new();
    }
    vec![OcrPageResult {
        page_number: 1,
        width: 0,
        height: 0,
        engine: "utf8-lossy".to_string(),
        extraction_method: "plain_text".to_string(),
        duration_ms: 0,
        text_angle_deg: None,
        full_text: trimmed.to_string(),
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
