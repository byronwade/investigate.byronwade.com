use thiserror::Error;

/// Domain-level error type shared across all Investigate Rust crates.
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("unauthorized: {0}")]
    Unauthorized(String),

    #[error("sensitivity policy violation: {0}")]
    SensitivityViolation(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("validation error: {0}")]
    Validation(String),

    #[error("evidence integrity failure: {0}")]
    IntegrityFailure(String),

    #[error("operation cancelled")]
    Cancelled,

    #[error("capability unavailable: {0}")]
    Unavailable(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("internal error: {0}")]
    Internal(String),
}

pub type CoreResult<T> = Result<T, CoreError>;
