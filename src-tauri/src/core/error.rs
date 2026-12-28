use serde::Serialize;
use std::fmt;

/// Structured, serializable error type carrying stable machine-readable codes
/// for IPC consumers instead of untyped ad-hoc strings.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::new("INVALID_INPUT", message)
    }

    pub fn io(message: impl Into<String>) -> Self {
        Self::new("IO_ERROR", message)
    }

    pub fn platform_unsupported(message: impl Into<String>) -> Self {
        Self::new("PLATFORM_UNSUPPORTED", message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<AppError> for String {
    fn from(err: AppError) -> Self {
        err.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_app_error_display_and_json() {
        let err = AppError::invalid_input("width must be finite");
        assert_eq!(err.to_string(), "[INVALID_INPUT] width must be finite");
        let val = serde_json::to_value(&err).unwrap();
        assert_eq!(val["code"], "INVALID_INPUT");
    }
}
