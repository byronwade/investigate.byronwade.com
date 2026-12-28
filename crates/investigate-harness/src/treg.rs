use std::time::Duration;

use chrono::Utc;
use investigate_core::{CoreError, CoreResult, EpistemicStatus, TregConnectorConfig};
use reqwest::header::HeaderMap;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Supported policy-gated treg OSINT lookup operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TregOperation {
    PeopleSearch,
    PeopleEnrich,
    IdentityResolve,
    EmailVerify,
    CompanyEnrich,
    CompanyAutocompleteFree,
    DomainWhois,
    WebSearch,
}

impl TregOperation {
    #[must_use]
    pub const fn endpoint_id(self) -> &'static str {
        match self {
            Self::PeopleSearch => "treg.people.search",
            Self::PeopleEnrich => "treg.people.enrich",
            Self::IdentityResolve => "treg.people.identity.resolve",
            Self::EmailVerify => "treg.people.email.verify",
            Self::CompanyEnrich => "treg.companies.enrich",
            Self::CompanyAutocompleteFree => "companyenrich.companies.autocomplete",
            Self::DomainWhois => "crawl4ai.domains.whois.lookup",
            Self::WebSearch => "treg.web.search",
        }
    }

    #[must_use]
    pub const fn is_free(self) -> bool {
        matches!(self, Self::CompanyAutocompleteFree)
    }
}

/// Optional routing profile for supported treg routed endpoints.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TregRouteVariant {
    #[default]
    Pro,
    Flash,
}

/// Typed input accepted by both Tauri IPC and the autonomous harness.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TregResearchInput {
    pub operation: TregOperation,
    #[serde(default)]
    pub route_variant: TregRouteVariant,
    pub subject_id: Option<String>,
    pub query: Option<String>,
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub linkedin_url: Option<String>,
    pub domain: Option<String>,
    pub company_domain: Option<String>,
    pub title: Option<String>,
    pub location: Option<String>,
    pub limit: Option<u32>,
    pub max_cost_usd: Option<f64>,
}

/// Normalized record returned from heterogeneous treg catalog providers.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TregResearchRecord {
    pub id: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub summary: Option<String>,
    pub url: Option<String>,
    pub email: Option<String>,
    pub email_verdict: Option<String>,
    pub domain: Option<String>,
    pub source_label: String,
}

/// Outcome struct matching `tregResearchResponseSchema` in `src/lib/shared/treg-research.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TregResearchOutcome {
    pub ok: bool,
    pub status: String,
    pub operation: TregOperation,
    pub endpoint_id: String,
    pub served_by: Option<String>,
    pub call_id: Option<String>,
    pub cost_micro: Option<i64>,
    pub result_state: Option<String>,
    pub opted_out_rows: u32,
    pub verification_verdict: Option<String>,
    pub domain_match: Option<bool>,
    pub epistemic_status: EpistemicStatus,
    pub requires_human_review: bool,
    pub message: String,
    pub records: Vec<TregResearchRecord>,
    pub raw_preview: Option<String>,
    pub fetched_at: String,
}

/// Reject cleartext HTTP token transmission except to exact local loopback hosts.
pub fn validate_treg_transport(base_url: &str, _token: Option<&str>) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| "treg base URL must be a valid URL".to_string())?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("refusing treg base URL containing embedded userinfo (@)".to_string());
    }
    match parsed.scheme() {
        "https" if parsed.host_str().is_some() => Ok(trimmed.to_string()),
        "http" if investigate_core::is_loopback_base_url(trimmed) => Ok(trimmed.to_string()),
        "http" => Err(
            "refusing to transmit treg requests over cleartext HTTP to a non-loopback host; use https://"
                .to_string(),
        ),
        _ => Err("treg base URL must use https:// (or loopback http:// for tests)".to_string()),
    }
}

/// Sanitize a single `X-Treg-Meta` value (letters, digits, `. _ - :`, no emails, <= 128 chars).
#[must_use]
pub fn sanitize_meta_value(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len().min(128));
    let mut prev_underscore = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | ':') {
            out.push(ch);
            prev_underscore = false;
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
        if out.len() >= 128 {
            break;
        }
    }
    let cleaned = out.trim_matches('_').to_string();
    if cleaned.is_empty() {
        "unknown".to_string()
    } else {
        cleaned
    }
}

fn clean_opt(val: &Option<String>) -> Option<String> {
    val.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn header_str(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn header_i64(headers: &HeaderMap, name: &str) -> Option<i64> {
    header_str(headers, name).and_then(|s| s.parse::<i64>().ok())
}

fn base_outcome(operation: TregOperation, status: &str, message: String) -> TregResearchOutcome {
    TregResearchOutcome {
        ok: false,
        status: status.to_string(),
        operation,
        endpoint_id: operation.endpoint_id().to_string(),
        served_by: None,
        call_id: None,
        cost_micro: None,
        result_state: None,
        opted_out_rows: 0,
        verification_verdict: None,
        domain_match: None,
        epistemic_status: EpistemicStatus::Reported,
        requires_human_review: true,
        message,
        records: Vec::new(),
        raw_preview: None,
        fetched_at: Utc::now().to_rfc3339(),
    }
}

fn format_micro_usd(micro: Option<i64>) -> String {
    let Some(val) = micro else {
        return "—".to_string();
    };
    if val == 0 {
        return "$0.00".to_string();
    }
    let usd = (val as f64) / 1_000_000.0;
    if usd < 0.01 {
        let s = format!("{usd:.6}");
        format!("${}", s.trim_end_matches('0'))
    } else {
        format!("${usd:.4}")
    }
}

fn redact_team_error(status: u16, error_code: Option<&str>) -> String {
    if error_code == Some("route_max_cost") {
        return "Lookup stopped before execution because estimated cost exceeded the configured per-call cap."
            .to_string();
    }
    if status == 402 || matches!(error_code, Some("insufficient_balance" | "funds_required")) {
        return "External research connector credit limit reached. Contact your workspace administrator."
            .to_string();
    }
    if status == 429 {
        return "External research connector rate or spend limit reached. Retry after the limit window resets."
            .to_string();
    }
    "External research connector refused this request due to team policy or permissions."
        .to_string()
}

fn read_str(obj: &serde_json::Map<String, serde_json::Value>, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(s) = obj.get(*key).and_then(serde_json::Value::as_str) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn normalize_row(
    row: &serde_json::Map<String, serde_json::Value>,
    index: usize,
    source_label: &str,
    fallback_verdict: Option<&str>,
) -> TregResearchRecord {
    let title = read_str(
        row,
        &[
            "full_name",
            "name",
            "title",
            "domain",
            "email",
            "company_name",
        ],
    )
    .unwrap_or_else(|| format!("Record {}", index + 1));

    let subtitle_parts: Vec<String> = [
        read_str(row, &["job_title", "headline", "role", "registrar"]),
        read_str(
            row,
            &["company", "company_name", "organization", "industry"],
        ),
        read_str(row, &["location", "country", "city"]),
    ]
    .into_iter()
    .flatten()
    .collect();
    let subtitle = (!subtitle_parts.is_empty()).then(|| subtitle_parts.join(" · "));

    let summary = read_str(row, &["summary", "description", "snippet", "bio", "status"]);
    let url = read_str(
        row,
        &["linkedin_url", "url", "website", "page_url", "profile_url"],
    );
    let email = read_str(row, &["email", "work_email"]);
    let email_verdict = read_str(row, &["email_status", "verdict", "status"]).or_else(|| {
        if email.is_some() || title.contains('@') {
            fallback_verdict.map(ToString::to_string)
        } else {
            None
        }
    });
    let domain = read_str(row, &["domain", "company_domain"]);
    let id = read_str(row, &["id", "linkedin_url", "url", "domain", "email"])
        .unwrap_or_else(|| format!("row-{}", index + 1));

    TregResearchRecord {
        id,
        title,
        subtitle,
        summary,
        url,
        email,
        email_verdict,
        domain,
        source_label: source_label.to_string(),
    }
}

fn normalize_payload(
    operation: TregOperation,
    payload: &serde_json::Value,
    served_by_header: Option<&str>,
) -> (Vec<TregResearchRecord>, Option<String>, Option<bool>) {
    let Some(root) = payload.as_object() else {
        return (Vec::new(), None, None);
    };
    let treg_meta = root.get("_treg").and_then(serde_json::Value::as_object);
    let output_obj = root.get("output").and_then(serde_json::Value::as_object);

    let served_by = served_by_header
        .map(ToString::to_string)
        .or_else(|| treg_meta.and_then(|m| read_str(m, &["served_by"])))
        .unwrap_or_else(|| operation.endpoint_id().to_string());

    let verification_verdict = treg_meta
        .and_then(|m| m.get("verification"))
        .and_then(serde_json::Value::as_object)
        .and_then(|v| read_str(v, &["verdict"]))
        .or_else(|| {
            if operation == TregOperation::EmailVerify {
                output_obj
                    .and_then(|o| read_str(o, &["verdict", "status"]))
                    .or_else(|| read_str(root, &["verdict", "status"]))
            } else {
                None
            }
        });

    let domain_match = treg_meta
        .and_then(|m| m.get("domain_match"))
        .and_then(serde_json::Value::as_bool);

    let list_opt = output_obj
        .and_then(|o| o.get("people"))
        .and_then(serde_json::Value::as_array)
        .or_else(|| {
            output_obj
                .and_then(|o| o.get("results"))
                .and_then(serde_json::Value::as_array)
        })
        .or_else(|| {
            output_obj
                .and_then(|o| o.get("items"))
                .and_then(serde_json::Value::as_array)
        })
        .or_else(|| root.get("items").and_then(serde_json::Value::as_array))
        .or_else(|| root.get("results").and_then(serde_json::Value::as_array))
        .or_else(|| root.get("people").and_then(serde_json::Value::as_array));

    let mut records = Vec::new();
    if let Some(items) = list_opt {
        for (idx, item) in items.iter().take(25).enumerate() {
            if let Some(obj) = item.as_object() {
                records.push(normalize_row(
                    obj,
                    idx,
                    &served_by,
                    verification_verdict.as_deref(),
                ));
            }
        }
    } else if let Some(out) = output_obj {
        if read_str(
            out,
            &[
                "full_name",
                "name",
                "title",
                "domain",
                "email",
                "linkedin_url",
                "verdict",
                "status",
                "registrar",
            ],
        )
        .is_some()
        {
            records.push(normalize_row(
                out,
                0,
                &served_by,
                verification_verdict.as_deref(),
            ));
        }
    } else if read_str(
        root,
        &[
            "domain",
            "domainName",
            "registrar",
            "name",
            "email",
            "verdict",
        ],
    )
    .is_some()
    {
        let mut cloned = root.clone();
        if !cloned.contains_key("name") {
            if let Some(dn) = read_str(root, &["domainName", "domain"]) {
                cloned.insert("name".to_string(), serde_json::Value::String(dn));
            }
        }
        records.push(normalize_row(
            &cloned,
            0,
            &served_by,
            verification_verdict.as_deref(),
        ));
    }

    (records, verification_verdict, domain_match)
}

fn bound_raw_preview(payload: &serde_json::Value) -> Option<String> {
    let serialized = serde_json::to_string_pretty(payload).ok()?;
    if serialized.chars().count() <= 12_000 {
        Some(serialized)
    } else {
        let truncated: String = serialized.chars().take(12_000).collect();
        Some(format!("{truncated}\n… [truncated]"))
    }
}

/// Execute a single bounded, attributed treg OSINT lookup using `reqwest` (`rustls-tls`).
/// Caller must enforce `investigate_core::authorize_external_research` before calling.
pub async fn execute_treg_research(
    config: &TregConnectorConfig,
    token: Option<&str>,
    case_id: &str,
    input: &TregResearchInput,
) -> CoreResult<TregResearchOutcome> {
    let Some(raw_token) = token.map(str::trim).filter(|t| !t.is_empty()) else {
        return Ok(base_outcome(
            input.operation,
            "unconfigured",
            "treg token is not configured in session or TREG_TOKEN env.".to_string(),
        ));
    };

    let base_url = match validate_treg_transport(&config.base_url, Some(raw_token)) {
        Ok(url) => url,
        Err(msg) => return Ok(base_outcome(input.operation, "invalidRequest", msg)),
    };

    let variant_suffix = if input.route_variant == TregRouteVariant::Flash {
        ":flash"
    } else {
        ""
    };
    let domain_val = clean_opt(&input.domain).or_else(|| clean_opt(&input.company_domain));
    let query_val = clean_opt(&input.query);
    let full_name_val = clean_opt(&input.full_name);
    let email_val = clean_opt(&input.email);
    let linkedin_val = clean_opt(&input.linkedin_url);
    let title_val = clean_opt(&input.title);
    let location_val = clean_opt(&input.location);
    let limit = input.limit.unwrap_or(10).clamp(1, 25);

    let (is_get, path_segment, query_param, body_json) = match input.operation {
        TregOperation::PeopleSearch => {
            if query_val.is_none()
                && full_name_val.is_none()
                && domain_val.is_none()
                && title_val.is_none()
            {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a query, full name, company domain, or job title.".to_string(),
                ));
            }
            let mut body = serde_json::Map::new();
            body.insert("limit".to_string(), serde_json::json!(limit));
            if let Some(q) = query_val {
                body.insert("q".to_string(), serde_json::Value::String(q));
            }
            if let Some(n) = full_name_val {
                body.insert("full_name".to_string(), serde_json::Value::String(n));
            }
            if let Some(d) = domain_val {
                body.insert("company_domain".to_string(), serde_json::Value::String(d));
            }
            if let Some(t) = title_val {
                body.insert("title".to_string(), serde_json::Value::String(t));
            }
            if let Some(l) = location_val {
                body.insert("location".to_string(), serde_json::Value::String(l));
            }
            (
                false,
                format!("treg.people.search{variant_suffix}"),
                None,
                Some(serde_json::Value::Object(body)),
            )
        }
        TregOperation::PeopleEnrich => {
            let has_name_domain = full_name_val.is_some() && domain_val.is_some();
            if email_val.is_none() && linkedin_val.is_none() && !has_name_domain {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Provide an email, LinkedIn URL, or full name together with a domain."
                        .to_string(),
                ));
            }
            let mut body = serde_json::Map::new();
            if let Some(n) = full_name_val {
                body.insert("full_name".to_string(), serde_json::Value::String(n));
            }
            if let Some(e) = email_val {
                body.insert("email".to_string(), serde_json::Value::String(e));
            }
            if let Some(u) = linkedin_val {
                body.insert("linkedin_url".to_string(), serde_json::Value::String(u));
            }
            if let Some(d) = domain_val {
                body.insert("domain".to_string(), serde_json::Value::String(d));
            }
            (
                false,
                format!("treg.people.enrich{variant_suffix}"),
                None,
                Some(serde_json::Value::Object(body)),
            )
        }
        TregOperation::IdentityResolve => {
            let Some(e) = email_val else {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a valid email address.".to_string(),
                ));
            };
            (
                false,
                "treg.people.identity.resolve".to_string(),
                None,
                Some(serde_json::json!({ "email": e })),
            )
        }
        TregOperation::EmailVerify => {
            let Some(e) = email_val else {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a valid email address.".to_string(),
                ));
            };
            (
                false,
                "treg.people.email.verify".to_string(),
                None,
                Some(serde_json::json!({ "email": e })),
            )
        }
        TregOperation::CompanyEnrich => {
            if domain_val.is_none() && query_val.is_none() {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Provide a company domain or name.".to_string(),
                ));
            }
            let mut body = serde_json::Map::new();
            if let Some(d) = domain_val {
                body.insert("domain".to_string(), serde_json::Value::String(d));
            }
            if let Some(q) = query_val {
                body.insert("name".to_string(), serde_json::Value::String(q));
            }
            (
                false,
                "treg.companies.enrich".to_string(),
                None,
                Some(serde_json::Value::Object(body)),
            )
        }
        TregOperation::CompanyAutocompleteFree => {
            let Some(q) = query_val else {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a company name or domain prefix.".to_string(),
                ));
            };
            (
                true,
                "companyenrich.companies.autocomplete:free".to_string(),
                Some(q),
                None,
            )
        }
        TregOperation::DomainWhois => {
            let Some(d) = domain_val else {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a domain name.".to_string(),
                ));
            };
            (
                false,
                "crawl4ai.domains.whois.lookup".to_string(),
                None,
                Some(serde_json::json!({ "domain": d })),
            )
        }
        TregOperation::WebSearch => {
            let Some(q) = query_val else {
                return Ok(base_outcome(
                    input.operation,
                    "invalidRequest",
                    "Enter a search query.".to_string(),
                ));
            };
            (
                false,
                "treg.web.search".to_string(),
                None,
                Some(serde_json::json!({ "q": q, "limit": limit })),
            )
        }
    };

    let url = format!("{base_url}/call/{path_segment}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| CoreError::Internal(format!("treg http client: {e}")))?;

    let mut meta_pairs = vec![
        "surface=desktop-harness".to_string(),
        format!("case={}", sanitize_meta_value(case_id)),
    ];
    if let Some(sid) = clean_opt(&input.subject_id) {
        meta_pairs.push(format!("subject={}", sanitize_meta_value(&sid)));
    }
    let meta_header = meta_pairs.join(", ");
    let idem_key = Uuid::new_v4().to_string();

    let mut req_builder = if is_get {
        let b = client.get(&url);
        if let Some(q) = query_param {
            b.query(&[("query", q)])
        } else {
            b
        }
    } else {
        let b = client.post(&url);
        if let Some(body) = body_json {
            b.json(&body)
        } else {
            b
        }
    };

    req_builder = req_builder
        .header("Accept", "application/json")
        .header("X-Treg-Token", raw_token)
        .header("X-Treg-Meta", meta_header)
        .header("Idempotency-Key", idem_key);

    if !input.operation.is_free() {
        let server_cap = config.max_cost_usd.clamp(0.0, 1.0);
        let requested_cap = input.max_cost_usd.unwrap_or(server_cap).clamp(0.0, 1.0);
        let effective_cap = requested_cap.min(server_cap);
        req_builder = req_builder.header("X-Treg-Route-Max-Cost", format!("{effective_cap:.4}"));
    }

    let response = match req_builder.send().await {
        Ok(r) => r,
        Err(err) => {
            let msg = if err.is_timeout() {
                "External research request timed out. Check treg call history before retrying."
                    .to_string()
            } else {
                "Could not reach the treg gateway. Verify network connectivity and try again."
                    .to_string()
            };
            return Ok(base_outcome(input.operation, "upstreamError", msg));
        }
    };

    let status_code = response.status().as_u16();
    let is_success = response.status().is_success();
    let headers = response.headers().clone();

    let call_id = header_str(&headers, "x-treg-call-id");
    let cost_micro = header_i64(&headers, "x-treg-cost-micro");
    let served_by = header_str(&headers, "x-treg-served-by");
    let result_state = header_str(&headers, "x-treg-result-state");
    let opted_out_rows = header_i64(&headers, "x-treg-opted-out-rows")
        .and_then(|v| u32::try_from(v.max(0)).ok())
        .unwrap_or(0);
    let is_treg_error = header_str(&headers, "x-treg-error").as_deref() == Some("1");
    let error_code = header_str(&headers, "x-treg-error-code");

    if status_code == 451
        || matches!(
            error_code.as_deref(),
            Some("opted_out" | "opted_out_answer")
        )
    {
        let mut out = base_outcome(
            input.operation,
            "optedOut",
            "Subject is on the opt-out suppression list (HTTP 451). Do not retry this lookup with another provider.".to_string(),
        );
        out.call_id = call_id;
        out.cost_micro = cost_micro;
        out.served_by = served_by;
        out.result_state = result_state;
        out.opted_out_rows = opted_out_rows;
        return Ok(out);
    }

    if is_treg_error && matches!(status_code, 402 | 403 | 429) {
        let mut out = base_outcome(
            input.operation,
            "budgetExceeded",
            redact_team_error(status_code, error_code.as_deref()),
        );
        out.call_id = call_id;
        out.cost_micro = cost_micro;
        out.served_by = served_by;
        out.result_state = result_state;
        out.opted_out_rows = opted_out_rows;
        return Ok(out);
    }

    if response.status().is_redirection() {
        let mut out = base_outcome(
            input.operation,
            "upstreamError",
            "Refused HTTP redirect from treg gateway to prevent credential forwarding.".to_string(),
        );
        out.call_id = call_id;
        out.cost_micro = cost_micro;
        out.served_by = served_by;
        out.result_state = result_state;
        out.opted_out_rows = opted_out_rows;
        return Ok(out);
    }

    if !is_success {
        let msg = if is_treg_error {
            match error_code {
                Some(code) => format!(
                    "External research gateway refused the request (HTTP {status_code}, {code})."
                ),
                None => {
                    format!("External research gateway refused the request (HTTP {status_code}).")
                }
            }
        } else {
            format!("Upstream provider returned HTTP {status_code}.")
        };
        let mut out = base_outcome(input.operation, "upstreamError", msg);
        out.call_id = call_id;
        out.cost_micro = cost_micro;
        out.served_by = served_by;
        out.result_state = result_state;
        out.opted_out_rows = opted_out_rows;
        return Ok(out);
    }

    let payload: serde_json::Value = match response.json().await {
        Ok(json) => json,
        Err(_) => {
            let mut out = base_outcome(
                input.operation,
                "upstreamError",
                "Received a non-JSON response from treg.".to_string(),
            );
            out.call_id = call_id;
            out.cost_micro = cost_micro;
            out.served_by = served_by;
            return Ok(out);
        }
    };

    let (records, verification_verdict, domain_match) =
        normalize_payload(input.operation, &payload, served_by.as_deref());
    let is_empty = result_state.as_deref() == Some("empty") || records.is_empty();
    let provider_label = served_by
        .clone()
        .unwrap_or_else(|| input.operation.endpoint_id().to_string());
    let cost_label = format_micro_usd(cost_micro);
    let message = if is_empty {
        format!(
            "No matching external records returned (cost {cost_label}). Results remain tagged as reported."
        )
    } else {
        format!(
            "Returned {} reported record(s) from {provider_label} (cost {cost_label}). Human verification required.",
            records.len()
        )
    };

    Ok(TregResearchOutcome {
        ok: true,
        status: if is_empty { "empty" } else { "ok" }.to_string(),
        operation: input.operation,
        endpoint_id: input.operation.endpoint_id().to_string(),
        served_by: Some(provider_label),
        call_id,
        cost_micro,
        result_state,
        opted_out_rows,
        verification_verdict,
        domain_match,
        epistemic_status: EpistemicStatus::Reported,
        requires_human_review: true,
        message,
        records,
        raw_preview: bound_raw_preview(&payload),
        fetched_at: Utc::now().to_rfc3339(),
    })
}
