use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::Instant;

use investigate_core::{CoreError, CoreResult, OcrPageResult};
use serde::{Deserialize, Serialize};
use tantivy::collector::TopDocs;
use tantivy::query::{BooleanQuery, Occur, QueryParser, TermQuery};
use tantivy::schema::{Field, IndexRecordOption, Schema, Value, FAST, STORED, STRING, TEXT};
use tantivy::{doc, Index, IndexReader, IndexWriter, ReloadPolicy, TantivyDocument, Term};

/// Borrowed document payload for indexing a single text item into Tantivy.
#[derive(Debug, Clone, Copy)]
pub struct IndexDocument<'a> {
    pub doc_id: &'a str,
    pub case_id: &'a str,
    pub evidence_id: &'a str,
    pub kind: &'a str,
    pub title: &'a str,
    pub body: &'a str,
    pub page_number: u64,
    pub source_label: &'a str,
}

/// Full-text search hit returned by Tantivy.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub doc_id: String,
    pub case_id: String,
    pub evidence_id: String,
    pub kind: String,
    pub title: String,
    pub snippet: String,
    pub page_number: u64,
    pub source_label: String,
    pub score: f32,
}

/// Measured Tantivy query response including microsecond latency.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub total_hits: usize,
    pub latency_us: u64,
    pub hits: Vec<SearchHit>,
}

/// Incremental full-text index powered by Tantivy.
pub struct SearchIndex {
    index: Index,
    reader: IndexReader,
    writer: Mutex<IndexWriter>,
    f_doc_id: Field,
    f_case_id: Field,
    f_evidence_id: Field,
    f_kind: Field,
    f_title: Field,
    f_body: Field,
    f_page_number: Field,
    f_source_label: Field,
}

impl SearchIndex {
    pub fn open(dir: &Path) -> CoreResult<Self> {
        fs::create_dir_all(dir)?;
        let mut builder = Schema::builder();
        let f_doc_id = builder.add_text_field("doc_id", STRING | STORED);
        let f_case_id = builder.add_text_field("case_id", STRING | STORED);
        let f_evidence_id = builder.add_text_field("evidence_id", STRING | STORED);
        let f_kind = builder.add_text_field("kind", STRING | STORED);
        let f_title = builder.add_text_field("title", TEXT | STORED);
        let f_body = builder.add_text_field("body", TEXT | STORED);
        let f_page_number = builder.add_u64_field("page_number", STORED | FAST);
        let f_source_label = builder.add_text_field("source_label", STRING | STORED);
        let schema = builder.build();

        let index = if dir.join("meta.json").exists() {
            Index::open_in_dir(dir)
                .map_err(|e| CoreError::Internal(format!("tantivy open: {e}")))?
        } else {
            Index::create_in_dir(dir, schema)
                .map_err(|e| CoreError::Internal(format!("tantivy create: {e}")))?
        };

        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()
            .map_err(|e| CoreError::Internal(format!("tantivy reader: {e}")))?;

        let writer = index
            .writer(32_000_000)
            .map_err(|e| CoreError::Internal(format!("tantivy writer: {e}")))?;

        Ok(Self {
            index,
            reader,
            writer: Mutex::new(writer),
            f_doc_id,
            f_case_id,
            f_evidence_id,
            f_kind,
            f_title,
            f_body,
            f_page_number,
            f_source_label,
        })
    }

    pub fn index_text_document(&self, item: &IndexDocument<'_>) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        writer.delete_term(Term::from_field_text(self.f_doc_id, item.doc_id));
        writer
            .add_document(doc!(
                self.f_doc_id => item.doc_id,
                self.f_case_id => item.case_id,
                self.f_evidence_id => item.evidence_id,
                self.f_kind => item.kind,
                self.f_title => item.title,
                self.f_body => item.body,
                self.f_page_number => item.page_number,
                self.f_source_label => item.source_label,
            ))
            .map_err(|e| CoreError::Internal(format!("tantivy add doc: {e}")))?;
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy commit: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy reload: {e}")))?;
        Ok(())
    }

    pub fn index_ocr_pages(
        &self,
        case_id: &str,
        evidence_id: &str,
        title: &str,
        source_label: &str,
        pages: &[OcrPageResult],
    ) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        writer.delete_term(Term::from_field_text(self.f_evidence_id, evidence_id));
        for page in pages {
            let doc_id = format!("{evidence_id}:p{}", page.page_number);
            writer
                .add_document(doc!(
                    self.f_doc_id => doc_id,
                    self.f_case_id => case_id,
                    self.f_evidence_id => evidence_id,
                    self.f_kind => "ocr_page",
                    self.f_title => title,
                    self.f_body => page.full_text.as_str(),
                    self.f_page_number => u64::from(page.page_number),
                    self.f_source_label => source_label,
                ))
                .map_err(|e| CoreError::Internal(format!("tantivy add ocr page: {e}")))?;
        }
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy commit ocr: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy reload ocr: {e}")))?;
        Ok(())
    }

    pub fn delete_by_evidence(&self, evidence_id: &str) -> CoreResult<()> {
        let mut writer = self
            .writer
            .lock()
            .map_err(|_| CoreError::Internal("search writer mutex poisoned".to_string()))?;
        writer.delete_term(Term::from_field_text(self.f_evidence_id, evidence_id));
        writer
            .commit()
            .map_err(|e| CoreError::Internal(format!("tantivy delete commit: {e}")))?;
        self.reader
            .reload()
            .map_err(|e| CoreError::Internal(format!("tantivy delete reload: {e}")))?;
        Ok(())
    }

    /// Execute a case-scoped full-text search returning hits and exact latency in microseconds.
    pub fn search(
        &self,
        case_id: Option<&str>,
        query_text: &str,
        limit: usize,
    ) -> CoreResult<SearchResponse> {
        let trimmed = query_text.trim();
        let started = Instant::now();
        if trimmed.is_empty() {
            return Ok(SearchResponse {
                query: String::new(),
                total_hits: 0,
                latency_us: started.elapsed().as_micros() as u64,
                hits: Vec::new(),
            });
        }

        let searcher = self.reader.searcher();
        let parser = QueryParser::for_index(&self.index, vec![self.f_title, self.f_body]);
        let (parsed, _) = parser.parse_query_lenient(trimmed);

        let effective_query: Box<dyn tantivy::query::Query> = if let Some(cid) = case_id {
            let case_term = Term::from_field_text(self.f_case_id, cid);
            let case_q = TermQuery::new(case_term, IndexRecordOption::Basic);
            Box::new(BooleanQuery::new(vec![
                (Occur::Must, Box::new(case_q)),
                (Occur::Must, parsed),
            ]))
        } else {
            parsed
        };

        let top_docs = searcher
            .search(
                &effective_query,
                &TopDocs::with_limit(limit.clamp(1, 200)).order_by_score(),
            )
            .map_err(|e| CoreError::Internal(format!("tantivy search: {e}")))?;

        let terms: Vec<String> = trimmed
            .split_whitespace()
            .map(|t| t.to_ascii_lowercase())
            .filter(|t| t.len() >= 2)
            .collect();

        let mut hits = Vec::with_capacity(top_docs.len());
        for (score, addr) in top_docs {
            let retrieved: TantivyDocument = searcher
                .doc(addr)
                .map_err(|e| CoreError::Internal(format!("tantivy doc fetch: {e}")))?;
            let get_str = |field: Field| -> String {
                retrieved
                    .get_first(field)
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string()
            };
            let body = get_str(self.f_body);
            let snippet = build_snippet(&body, &terms, 180);
            let page_number = retrieved
                .get_first(self.f_page_number)
                .and_then(|v| v.as_u64())
                .unwrap_or(1);

            hits.push(SearchHit {
                doc_id: get_str(self.f_doc_id),
                case_id: get_str(self.f_case_id),
                evidence_id: get_str(self.f_evidence_id),
                kind: get_str(self.f_kind),
                title: get_str(self.f_title),
                snippet,
                page_number,
                source_label: get_str(self.f_source_label),
                score,
            });
        }

        Ok(SearchResponse {
            query: trimmed.to_string(),
            total_hits: hits.len(),
            latency_us: started.elapsed().as_micros() as u64,
            hits,
        })
    }
}

fn build_snippet(body: &str, lower_terms: &[String], max_chars: usize) -> String {
    let cleaned = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.chars().count() <= max_chars {
        return cleaned;
    }
    let lower = cleaned.to_ascii_lowercase();
    let match_pos = lower_terms
        .iter()
        .filter_map(|t| lower.find(t))
        .min()
        .unwrap_or(0);
    let byte_start = match_pos.saturating_sub(48);
    let mut start = byte_start;
    while start > 0 && !cleaned.is_char_boundary(start) {
        start -= 1;
    }
    let tail = &cleaned[start..];
    let excerpt: String = tail.chars().take(max_chars).collect();
    if start > 0 {
        format!("…{excerpt}…")
    } else {
        format!("{excerpt}…")
    }
}
