pub mod bluetooth;
pub mod downloads;
pub mod privacy;
pub mod types;
pub mod volume_hud;

pub use bluetooth::setup_bluetooth_watcher;
pub use downloads::{open_downloads_target, setup_downloads_watcher};
pub use privacy::{setup_privacy_watcher, toggle_mic_mute};
pub use types::*;
pub use volume_hud::{adjust_system_volume_delta, setup_volume_hud};

use tauri::AppHandle;

pub fn setup_live_activities(app: &AppHandle) {
    setup_volume_hud(app);
    setup_privacy_watcher(app);
    setup_bluetooth_watcher(app);
    setup_downloads_watcher(app);
}

#[tauri::command(async)]
pub fn get_live_activities_snapshot() -> LiveActivitiesSnapshot {
    LiveActivitiesSnapshot {
        volume: volume_hud::current_volume_snapshot(),
        privacy: privacy::current_privacy_state(),
        downloads: downloads::current_downloads_snapshot(),
    }
}
