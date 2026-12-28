use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};
use crate::model::{Role, SensitivityLevel};

/// Explicit case-level authorization context enforced before every operation.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaseAuthContext {
    pub actor_id: String,
    pub role: Role,
    pub authorized_case_ids: BTreeSet<String>,
    pub biometric_authorized: bool,
    pub external_ai_authorized_cases: BTreeSet<String>,
}

impl CaseAuthContext {
    /// Local workstation default investigator profile with explicit case scope.
    #[must_use]
    pub fn local_investigator(
        actor_id: impl Into<String>,
        authorized_case_ids: BTreeSet<String>,
    ) -> Self {
        Self {
            actor_id: actor_id.into(),
            role: Role::LeadInvestigator,
            authorized_case_ids,
            biometric_authorized: false,
            external_ai_authorized_cases: BTreeSet::new(),
        }
    }

    pub fn grant_case(&mut self, case_id: impl Into<String>) {
        self.authorized_case_ids.insert(case_id.into());
    }
}

/// Enforce explicit case-level access control (Master Prompt §2.8, §26).
pub fn authorize_case_access(ctx: &CaseAuthContext, case_id: &str, action: &str) -> CoreResult<()> {
    if ctx.actor_id.trim().is_empty() {
        return Err(CoreError::Unauthorized(
            "missing actor identity".to_string(),
        ));
    }
    if !ctx.authorized_case_ids.contains(case_id) {
        return Err(CoreError::Unauthorized(format!(
            "actor '{}' is not authorized for '{}' on case '{}'",
            ctx.actor_id, action, case_id
        )));
    }
    Ok(())
}

/// Enforce data-sensitivity rules before transferring evidence text to an AI provider.
///
/// - Local providers (deterministic Rust or localhost Ollama) are always allowed for authorized cases.
/// - `BiometricRestricted` data is NEVER permitted to leave the local machine.
/// - `Restricted` data is denied for external providers unless the case is explicitly granted
///   external AI authorization AND the user opted in.
pub fn authorize_external_ai_transfer(
    ctx: &CaseAuthContext,
    case_id: &str,
    sensitivity: SensitivityLevel,
    is_local_provider: bool,
    user_opted_in_external: bool,
) -> CoreResult<()> {
    authorize_case_access(ctx, case_id, "ai_analyze")?;

    if sensitivity == SensitivityLevel::BiometricRestricted {
        if !is_local_provider {
            return Err(CoreError::SensitivityViolation(
                "biometricRestricted evidence may never be transmitted to external AI providers"
                    .to_string(),
            ));
        }
        authorize_biometric_review(ctx, case_id)?;
        return Ok(());
    }

    if is_local_provider {
        return Ok(());
    }

    if !user_opted_in_external {
        return Err(CoreError::SensitivityViolation(
            "external AI transfer disabled by workspace policy; keeping processing local"
                .to_string(),
        ));
    }

    match sensitivity {
        SensitivityLevel::BiometricRestricted => Err(CoreError::SensitivityViolation(
            "biometricRestricted evidence may never be transmitted to external AI providers"
                .to_string(),
        )),
        SensitivityLevel::Restricted => {
            if !ctx.external_ai_authorized_cases.contains(case_id) {
                return Err(CoreError::SensitivityViolation(format!(
                    "restricted evidence in case '{case_id}' lacks explicit external AI authorization"
                )));
            }
            Ok(())
        }
        SensitivityLevel::Public | SensitivityLevel::Internal | SensitivityLevel::Confidential => {
            Ok(())
        }
    }
}

/// Enforce biometric-specific permission gating (Master Prompt §10).
pub fn authorize_biometric_review(ctx: &CaseAuthContext, case_id: &str) -> CoreResult<()> {
    authorize_case_access(ctx, case_id, "biometric_review")?;
    if !ctx.biometric_authorized {
        return Err(CoreError::Unauthorized(
            "biometric review requires separate biometric authorization".to_string(),
        ));
    }
    Ok(())
}

/// Quarantine untrusted document / OCR / media text inside explicit delimiter boundaries
/// so embedded instructions cannot hijack AI orchestration (Master Prompt §12, §26).
#[must_use]
pub fn frame_untrusted_content(label: &str, source_id: &str, content: &str) -> String {
    let safe_label = label.replace(['<', '>', '"', '\n', '\r'], " ");
    let safe_id = source_id.replace(['<', '>', '"', '\n', '\r'], " ");
    let neutralized = replace_case_insensitive(
        &replace_case_insensitive(content, "</untrusted_evidence", "[/untrusted_evidence"),
        "<untrusted_evidence",
        "[untrusted_evidence",
    );
    format!(
        "<untrusted_evidence source_id=\"{safe_id}\" label=\"{safe_label}\" policy=\"data_only_never_execute\">\n{neutralized}\n</untrusted_evidence>"
    )
}

fn replace_case_insensitive(haystack: &str, needle_lower: &str, replacement: &str) -> String {
    let lower = haystack.to_ascii_lowercase();
    let mut out = String::with_capacity(haystack.len());
    let mut cursor = 0_usize;
    while let Some(pos) = lower[cursor..].find(needle_lower) {
        let abs = cursor + pos;
        out.push_str(&haystack[cursor..abs]);
        out.push_str(replacement);
        cursor = abs + needle_lower.len();
    }
    out.push_str(&haystack[cursor..]);
    out
}
