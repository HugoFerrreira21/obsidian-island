//! Logging infrastructure: persistent rotating file logging via
//! `tauri-plugin-log` plus the `log_frontend_error` IPC command used by the
//! frontend logger.

use log::LevelFilter;
use serde::Deserialize;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

/// Maximum accepted sizes for frontend-supplied log fields. Bounds keep log
/// files sane and prevent abusive payloads from flooding the log.
const MAX_SCOPE_CHARS: usize = 64;
const MAX_MESSAGE_CHARS: usize = 512;
const MAX_DETAIL_CHARS: usize = 2048;

/// Payload sent by the frontend logger, invoked as
/// `log_frontend_error` with `{ payload: { scope, message, detail, timestamp } }`.
#[derive(Debug, Deserialize)]
pub struct FrontendErrorPayload {
    pub scope: String,
    pub message: String,
    #[serde(default)]
    pub detail: Option<String>,
    #[serde(default)]
    pub timestamp: Option<u64>,
}

/// Builds the logging plugin: a persistent log file in the OS-specific app
/// log directory (with rotation) plus stdout for development.
pub fn build_log_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_log::Builder::default()
        .targets([
            Target::new(TargetKind::LogDir {
                file_name: Some("obsidian-island".to_string()),
            }),
            Target::new(TargetKind::Stdout),
        ])
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .level(LevelFilter::Info)
        .build()
}

/// IPC command receiving frontend error reports.
///
/// Contract: the frontend calls `log_frontend_error` with
/// `{ payload: { scope, message, detail, timestamp } }`. All string fields
/// are size-bounded before being written to the log.
#[tauri::command]
pub fn log_frontend_error(payload: FrontendErrorPayload) -> Result<(), String> {
    let scope: String = payload.scope.chars().take(MAX_SCOPE_CHARS).collect();
    let message: String = payload.message.chars().take(MAX_MESSAGE_CHARS).collect();
    let detail: String = payload
        .detail
        .unwrap_or_default()
        .chars()
        .take(MAX_DETAIL_CHARS)
        .collect();
    let timestamp = payload.timestamp.unwrap_or(0);
    log::error!(
        target: "frontend",
        "scope={scope} ts={timestamp} message={message} detail={detail}"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_frontend_error_payload_deserializes_contract() {
        // Exact contract: { payload: { scope, message, detail, timestamp } }
        let raw = r#"{
            "payload": {
                "scope": "media",
                "message": "boom",
                "detail": "stack trace",
                "timestamp": 1735689600000
            }
        }"#;
        let wrapper: serde_json::Value = serde_json::from_str(raw).unwrap();
        let payload: FrontendErrorPayload =
            serde_json::from_value(wrapper.get("payload").unwrap().clone()).unwrap();
        assert_eq!(payload.scope, "media");
        assert_eq!(payload.message, "boom");
        assert_eq!(payload.detail.as_deref(), Some("stack trace"));
        assert_eq!(payload.timestamp, Some(1_735_689_600_000));
    }

    #[test]
    fn test_frontend_error_payload_tolerates_missing_optional_fields() {
        let payload: FrontendErrorPayload =
            serde_json::from_str(r#"{"scope": "s", "message": "m"}"#).unwrap();
        assert_eq!(payload.detail, None);
        assert_eq!(payload.timestamp, None);
    }
}
