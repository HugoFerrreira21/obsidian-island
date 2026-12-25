// src-tauri/src/ui/mod.rs
// UI module declarations and public re-exports

pub mod tray;

pub use tray::{dispatch_workflow_action, parse_workflow_action_id, setup_tray};
