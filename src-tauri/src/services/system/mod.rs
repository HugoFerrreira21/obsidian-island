pub mod autostart;
pub mod types;

pub use autostart::*;
pub use types::*;

#[tauri::command]
pub fn get_platform_capabilities() -> crate::platform::PlatformCapabilities {
    crate::platform::current_capabilities()
}
