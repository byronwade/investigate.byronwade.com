use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Investigator role for case-scoped RBAC checks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    LeadInvestigator,
    Investigator,
    Analyst,
    Reviewer,
    Auditor,
}

/// Data classification controlling retention and external AI egress.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SensitivityLevel {
    Public,
    Internal,
    Confidential,
    Restricted,
    BiometricRestricted,
}

impl SensitivityLevel {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Public => "public",
            Self::Internal => "internal",
            Self::Confidential => "confidential",
            Self::Restricted => "restricted",
            Self::BiometricRestricted => "biometricRestricted",
        }
    }

    #[must_use]
    pub const fn rank(self) -> u8 {
        match self {
            Self::Public => 0,
            Self::Internal => 1,
            Self::Confidential => 2,
            Self::Restricted => 3,
            Self::BiometricRestricted => 4,
        }
    }
}

/// Case lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CaseStatus {
    Open,
    OnHold,
    Closed,
}

/// Authorized case record.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaseRecord {
    pub id: String,
    pub number: String,
    pub title: String,
    pub description: String,
    pub case_type: String,
    pub status: CaseStatus,
    pub sensitivity: SensitivityLevel,
    pub authorization_scope: String,
    pub is_synthetic_demo: bool,
    pub lead_investigator: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Case-scoped subject (never exposed as an unrestricted global directory).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubjectRecord {
    pub id: String,
    pub case_id: String,
    pub display_name: String,
    pub role_label: String,
    pub notes: String,
    pub verification_status: EpistemicStatus,
    pub created_at: DateTime<Utc>,
}

/// Evidence modality classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    Image,
    Pdf,
    Document,
    Spreadsheet,
    Text,
    Video,
    Audio,
    Binary,
}

impl MediaKind {
    #[must_use]
    pub fn from_filename_and_mime(filename: &str, mime: &str) -> Self {
        let lower_name = filename.to_ascii_lowercase();
        let lower_mime = mime.to_ascii_lowercase();
        if lower_mime.starts_with("image/")
            || lower_name.ends_with(".png")
            || lower_name.ends_with(".jpg")
            || lower_name.ends_with(".jpeg")
            || lower_name.ends_with(".webp")
            || lower_name.ends_with(".tif")
            || lower_name.ends_with(".tiff")
            || lower_name.ends_with(".bmp")
            || lower_name.ends_with(".gif")
        {
            return Self::Image;
        }
        if lower_mime == "application/pdf" || lower_name.ends_with(".pdf") {
            return Self::Pdf;
        }
        if lower_name.ends_with(".docx")
            || lower_name.ends_with(".doc")
            || lower_name.ends_with(".odt")
        {
            return Self::Document;
        }
        if lower_name.ends_with(".xlsx")
            || lower_name.ends_with(".xlsm")
            || lower_name.ends_with(".xls")
            || lower_name.ends_with(".ods")
            || lower_name.ends_with(".csv")
        {
            return Self::Spreadsheet;
        }
        if lower_mime.starts_with("text/")
            || lower_name.ends_with(".txt")
            || lower_name.ends_with(".md")
            || lower_name.ends_with(".json")
            || lower_name.ends_with(".log")
        {
            return Self::Text;
        }
        if lower_mime.starts_with("video/")
            || lower_name.ends_with(".mp4")
            || lower_name.ends_with(".mov")
            || lower_name.ends_with(".mkv")
            || lower_name.ends_with(".avi")
            || lower_name.ends_with(".webm")
        {
            return Self::Video;
        }
        if lower_mime.starts_with("audio/")
            || lower_name.ends_with(".wav")
            || lower_name.ends_with(".mp3")
            || lower_name.ends_with(".m4a")
            || lower_name.ends_with(".flac")
            || lower_name.ends_with(".ogg")
        {
            return Self::Audio;
        }
        Self::Binary
    }

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Pdf => "pdf",
            Self::Document => "document",
            Self::Spreadsheet => "spreadsheet",
            Self::Text => "text",
            Self::Video => "video",
            Self::Audio => "audio",
            Self::Binary => "binary",
        }
    }
}

/// Custody lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CustodyState {
    Sealed,
    Processing,
    Reviewed,
    Exported,
    LegalHold,
}

/// OCR processing state for an evidence item.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OcrStatus {
    NotRun,
    Pending,
    Completed,
    NotApplicable,
    Failed,
}

/// Immutable original evidence item registered in the content-addressed vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceItem {
    pub id: String,
    pub case_id: String,
    pub original_filename: String,
    pub mime_type: String,
    pub byte_size: u64,
    pub blake3_hex: String,
    pub sha256_hex: String,
    pub vault_rel_path: String,
    pub media_kind: MediaKind,
    pub sensitivity: SensitivityLevel,
    pub custody_state: CustodyState,
    pub collected_at: DateTime<Utc>,
    pub collected_by: String,
    pub source_attribution: String,
    pub metadata_json: serde_json::Value,
    pub perceptual_hash: Option<String>,
    pub ocr_status: OcrStatus,
    pub is_synthetic_demo: bool,
    pub created_at: DateTime<Utc>,
}

/// Derived artifact linked back to an immutable original evidence record.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedArtifact {
    pub id: String,
    pub case_id: String,
    pub source_evidence_id: String,
    pub kind: String,
    pub label: String,
    pub vault_rel_path: String,
    pub blake3_hex: String,
    pub sha256_hex: String,
    pub recipe_json: serde_json::Value,
    pub tool_name: String,
    pub tool_version: String,
    pub created_by: String,
    pub created_at: DateTime<Utc>,
}

/// Hash-chained chain-of-custody record.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChainOfCustodyEvent {
    pub seq: i64,
    pub id: String,
    pub case_id: String,
    pub evidence_id: String,
    pub action: String,
    pub actor: String,
    pub notes: String,
    pub prev_event_hash: String,
    pub event_hash: String,
    pub timestamp: DateTime<Utc>,
}

/// Hash-chained system audit log entry.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRecord {
    pub seq: i64,
    pub id: String,
    pub case_id: Option<String>,
    pub actor: String,
    pub action: String,
    pub resource: String,
    pub outcome: String,
    pub details_json: serde_json::Value,
    pub prev_hash: String,
    pub record_hash: String,
    pub timestamp: DateTime<Utc>,
}

/// Epistemic classification required on every finding/claim (Master Prompt §21).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EpistemicStatus {
    Verified,
    Corroborated,
    Reported,
    Inferred,
    Conflicting,
    Unknown,
}

/// Normalized rectangle in `[0.0, 1.0]` image/page coordinates.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Single recognized OCR word with normalized bounding box.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrWordBox {
    pub text: String,
    pub bounds: NormRect,
    pub confidence: Option<f32>,
}

/// Single recognized line of OCR text.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrLine {
    pub text: String,
    pub words: Vec<OcrWordBox>,
}

/// OCR output for one image or document page.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrPageResult {
    pub page_number: u32,
    pub width: u32,
    pub height: u32,
    pub engine: String,
    pub extraction_method: String,
    pub duration_ms: u64,
    pub text_angle_deg: Option<f32>,
    pub full_text: String,
    pub lines: Vec<OcrLine>,
}

/// Full OCR result across all pages of an evidence item.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrDocumentResult {
    pub evidence_id: String,
    pub case_id: String,
    pub engine: String,
    pub total_duration_ms: u64,
    pub page_count: u32,
    pub word_count: u32,
    pub pages: Vec<OcrPageResult>,
    pub completed_at: DateTime<Utc>,
}

/// Source-grounded investigative finding.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindingRecord {
    pub id: String,
    pub case_id: String,
    pub summary: String,
    pub epistemic_status: EpistemicStatus,
    pub evidence_ids: Vec<String>,
    pub methodology: String,
    pub created_by: String,
    pub requires_human_review: bool,
    pub created_at: DateTime<Utc>,
}

/// Execution step displayed inside the conversational harness trace.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionStep {
    pub id: String,
    pub label: String,
    pub engine: String,
    pub status: String,
    pub duration_ms: u64,
    pub detail: Option<String>,
}

/// Conversation thread inside a case.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationRecord {
    pub id: String,
    pub case_id: String,
    pub title: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Message in a conversational harness thread.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub steps: Vec<ExecutionStep>,
    pub citations: Vec<String>,
    pub epistemic_status: Option<EpistemicStatus>,
    pub created_at: DateTime<Utc>,
}

/// Dynamic workspace artifact types (Master Prompt §4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ArtifactKind {
    OcrInspector,
    PhotoLab,
    CustodyVault,
    MediaProbe,
    SearchResults,
    ExternalResearch,
}

/// Persistent artifact tab record.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceArtifact {
    pub id: String,
    pub case_id: String,
    pub kind: ArtifactKind,
    pub title: String,
    pub evidence_id: Option<String>,
    pub payload_json: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Persistent user annotation on an artifact.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactAnnotation {
    pub id: String,
    pub artifact_id: String,
    pub case_id: String,
    pub author: String,
    pub note: String,
    pub bounds: Option<NormRect>,
    pub created_at: DateTime<Utc>,
}

/// Supported AI provider backends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AiProviderKind {
    DeterministicLocal,
    Ollama,
    OpenAiCompatible,
    Anthropic,
}

impl AiProviderKind {
    #[must_use]
    pub const fn is_local(self) -> bool {
        matches!(self, Self::DeterministicLocal | Self::Ollama)
    }
}

/// Return `true` only when `base_url` uses `http://` or `https://` targeting an explicit
/// loopback host (`localhost`, `127.0.0.1`, or `[::1]`) with optional numeric port and no userinfo.
#[must_use]
pub fn is_loopback_base_url(base_url: &str) -> bool {
    let trimmed = base_url.trim().to_ascii_lowercase();
    let rest = if let Some(s) = trimmed.strip_prefix("http://") {
        s
    } else if let Some(s) = trimmed.strip_prefix("https://") {
        s
    } else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    if let Some(after_v6) = authority.strip_prefix("[::1]") {
        if after_v6.is_empty() {
            return true;
        }
        return after_v6.strip_prefix(':').is_some_and(|p| {
            !p.is_empty()
                && p.bytes().all(|b| b.is_ascii_digit())
                && p.parse::<u16>().is_ok_and(|n| n > 0)
        });
    }
    let (host, port) = match authority.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (authority, None),
    };
    if host != "localhost" && host != "127.0.0.1" {
        return false;
    }
    match port {
        None => true,
        Some(p) => {
            !p.is_empty()
                && p.bytes().all(|b| b.is_ascii_digit())
                && p.parse::<u16>().is_ok_and(|n| n > 0)
        }
    }
}

/// Runtime AI provider settings (API keys are never logged or echoed back raw).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    pub provider_kind: AiProviderKind,
    pub base_url: String,
    pub model: String,
    pub allow_external_for_non_restricted: bool,
    #[serde(default)]
    pub has_api_key: bool,
}

impl AiProviderConfig {
    /// Return `true` only when this provider executes purely in-process or over an explicit
    /// loopback URL (a remote Ollama URL is never treated as local).
    #[must_use]
    pub fn is_strictly_local(&self) -> bool {
        match self.provider_kind {
            AiProviderKind::DeterministicLocal => true,
            AiProviderKind::Ollama => is_loopback_base_url(&self.base_url),
            AiProviderKind::OpenAiCompatible | AiProviderKind::Anthropic => false,
        }
    }
}

impl Default for AiProviderConfig {
    fn default() -> Self {
        Self {
            provider_kind: AiProviderKind::DeterministicLocal,
            base_url: "http://127.0.0.1:11434".to_string(),
            model: "deterministic-rust-v1".to_string(),
            allow_external_for_non_restricted: false,
            has_api_key: false,
        }
    }
}

/// Runtime settings for the policy-gated treg OSINT connector.
/// The org-scoped token is held in memory only (or read from `TREG_TOKEN` env) and never persisted.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TregConnectorConfig {
    pub enabled: bool,
    pub base_url: String,
    pub max_cost_usd: f64,
    pub allow_external_for_non_restricted: bool,
    #[serde(default)]
    pub has_token: bool,
}

impl Default for TregConnectorConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            base_url: "https://treg.to".to_string(),
            max_cost_usd: 0.05,
            allow_external_for_non_restricted: false,
            has_token: false,
        }
    }
}

/// Streaming progress event emitted to the UI over Tauri Channel.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub job_id: String,
    pub phase: String,
    pub completed: u32,
    pub total: u32,
    pub message: String,
    pub done: bool,
}

/// Compute a deterministic SHA-256 chain hash linking custody/audit records.
#[must_use]
pub fn compute_chain_hash(prev_hash: &str, payload: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(prev_hash.as_bytes());
    hasher.update(b"|");
    hasher.update(payload.as_bytes());
    hex::encode(hasher.finalize())
}

/// Compute both BLAKE3 and SHA-256 in a single pass over an in-memory buffer.
#[must_use]
pub fn dual_hash_bytes(data: &[u8]) -> (String, String) {
    let b3 = blake3::hash(data).to_hex().to_string();
    let sha = hex::encode(Sha256::digest(data));
    (b3, sha)
}

fn merkle_tree_hash_sha256(leaves: &[&[u8]]) -> [u8; 32] {
    match leaves {
        [] => Sha256::digest(b"").into(),
        [single] => {
            let mut hasher = Sha256::new();
            hasher.update([0x00]);
            hasher.update(single);
            hasher.finalize().into()
        }
        many => {
            let n = many.len();
            let k = 1_usize << (usize::BITS - 1 - (n - 1).leading_zeros());
            let (left_slice, right_slice) = many.split_at(k);
            let left = merkle_tree_hash_sha256(left_slice);
            let right = merkle_tree_hash_sha256(right_slice);
            let mut hasher = Sha256::new();
            hasher.update([0x01]);
            hasher.update(left);
            hasher.update(right);
            hasher.finalize().into()
        }
    }
}

/// Compute an RFC 9162 §2.1 domain-separated SHA-256 Merkle Tree Hash root.
#[must_use]
pub fn compute_merkle_root_sha256(leaves: &[&[u8]]) -> String {
    hex::encode(merkle_tree_hash_sha256(leaves))
}
