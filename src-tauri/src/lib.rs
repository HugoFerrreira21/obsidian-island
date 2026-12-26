// src-tauri/src/lib.rs
// Obsidian Island - Root Application Library

pub mod core;
pub mod platform;
pub mod services;
pub mod ui;
pub mod workflows;

#[cfg(desktop)]
use tauri::Manager;

// Public re-exports for integration test suite and backward-compatibility
pub use core::window::{
    evaluate_client_point, get_current_scale_factor, get_current_x_offset, load_position_offset,
    sanitize_blur_mode, save_position_offset, set_current_scale_factor, set_current_x_offset,
    update_hit_test_shape, HitTestShape, MonitorInfo,
};
pub use services::media::{
    get_cached_media_art, normalize_media_key, put_cached_media_art, MediaArtCacheEntry,
    MediaArtLruCache, DEFAULT_MEDIA_CACHE_CAPACITY, MAX_THUMBNAIL_BYTES,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }

    builder = builder.plugin(services::logging::build_log_plugin());

    #[cfg(target_os = "windows")]
    {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));
    }

    builder
        .invoke_handler(tauri::generate_handler![
            // Core: Window, sizing, hit-testing, blur, scale, multi-monitor
            core::window::set_click_through,
            core::window::resize_window,
            core::window::position_window,
            core::window::resize_and_center,
            core::window::set_x_offset,
            core::window::begin_x_drag,
            core::window::step_x_drag,
            core::window::end_x_drag,
            core::window::list_monitors,
            core::window::set_target_monitor,
            core::window::set_hit_test_shape,
            core::window::set_window_blur_mode,
            core::window::get_window_blur_mode,
            core::window::get_scale_factor,
            core::window::open_settings_window,
            // Core: Fullscreen & foreground detection
            core::fullscreen::is_foreground_fullscreen,
            core::fullscreen::get_foreground_app,
            // Core: Settings persistence
            core::settings::load_settings,
            core::settings::save_settings,
            core::settings::patch_settings,
            // Core: Sakura Tamagotchi pets store & multi-monitor desktop pet overlay
            core::pets::load_pet_store,
            core::pets::save_pet_store,
            core::window::open_pet_overlay,
            core::window::close_pet_overlay,
            core::window::move_pet_overlay_to_monitor,
            core::window::set_pet_overlay_hit_rects,
            services::pet::set_eye_tracking_enabled,
            services::pet::get_desktop_topology,
            services::pet::get_monitor_window_ledges,
            services::pet::get_fullscreen_monitors,
            // Services: Media session & GSMTC transport
            services::media::get_media_session,
            services::media::media_play_pause,
            services::media::media_pause,
            services::media::media_next,
            services::media::media_previous,
            services::media::extract_accent_color,
            services::media::get_current_media_update,
            services::media::get_media_timeline,
            services::media::seek_media,
            services::media::get_media_playback_info,
            services::media::media_toggle_repeat,
            services::media::media_toggle_shuffle,
            services::media::pause_other_sessions,
            // Services: Spotify Web API (PKCE, playlist context, real queue, shuffle/repeat/like)
            services::spotify::spotify_get_state,
            services::spotify::spotify_save_client_id,
            services::spotify::spotify_start_auth,
            services::spotify::spotify_disconnect,
            services::spotify::spotify_toggle_shuffle,
            services::spotify::spotify_cycle_repeat,
            services::spotify::spotify_toggle_like,
            services::spotify::spotify_skip_queue_steps,
            services::spotify::spotify_open_uri,
            // Services: WASAPI system master volume
            services::audio::get_system_volume,
            services::audio::set_system_volume,
            services::audio::toggle_mute,
            // Services: Live Activities (Volume HUD, Mic/Cam Privacy, Bluetooth, Downloads)
            services::live_activities::get_live_activities_snapshot,
            services::live_activities::volume_hud::adjust_system_volume_delta,
            services::live_activities::privacy::toggle_mic_mute,
            services::live_activities::downloads::open_downloads_target,
            // Services: System (autostart, capabilities)
            services::system::check_autostart_enabled,
            services::system::set_autostart_enabled,
            services::system::get_platform_capabilities,
            // Services: Notifications
            services::notifications::check_notification_access,
            services::notifications::get_notifications,
            services::notifications::dismiss_notification,
            services::notifications::activate_notification,
            services::notifications::activate_app_by_aumid,
            // UI: System tray & workflow dispatch
            ui::tray::dispatch_workflow_action,
            // Observability: frontend error reporting
            services::logging::log_frontend_error,
        ])
        .setup(|app| {
            #[cfg(desktop)]
            {
                ui::setup_tray(app)?;
                core::setup_window(app)?;
            }

            #[cfg(target_os = "windows")]
            {
                services::setup_services(app)?;
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
