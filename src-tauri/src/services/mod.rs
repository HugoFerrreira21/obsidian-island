pub mod audio;
pub mod com;
pub mod live_activities;
pub mod logging;
pub mod media;
pub mod notifications;
pub mod spotify;
pub mod supervisor;
pub mod system;

pub use com::ensure_com_initialized;
pub use supervisor::{global_supervisor, install_panic_hook, ServiceSupervisor};

/// Unified setup hook helper called from lib.rs setup callback.
pub fn setup_services(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        app.manage(global_supervisor().clone());
    }
    #[cfg(target_os = "windows")]
    {
        let handle = app.handle().clone();
        std::thread::spawn(move || {
            // Ensure persisted behavior filters (media source mode, fullscreen rules) are synced before listeners bind
            let _ = crate::core::settings::load_settings();

            // 1. Initialize persistent GSMTC event manager on background MTA thread
            match media::MediaEventManager::init(&handle) {
                Ok(mgr) => {
                    let _ = media::MEDIA_MANAGER.set(mgr);
                    log::info!("Persistent WinRT GSMTC Event Manager initialized");
                }
                Err(e) => {
                    log::error!("Failed to initialize GSMTC Event Manager: {}", e);
                }
            }

            // 2. Initialize notification listener & change events on background MTA thread
            notifications::setup_notifications(&handle);

            // 3. Initialize native Live Activities watchers (Volume HUD, Privacy, Bluetooth, Downloads)
            live_activities::setup_live_activities(&handle);

            // 4. Initialize lightweight WASAPI audio peak meter ("audio-level")
            audio::start_audio_level_monitor(&handle);
        });
    }
    let _ = app;
    Ok(())
}
