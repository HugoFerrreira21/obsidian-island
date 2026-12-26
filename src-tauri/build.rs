const APP_COMMANDS: &[&str] = &[
    // Core: window, sizing, hit-testing, blur, scale and multi-monitor.
    "set_click_through",
    "resize_window",
    "position_window",
    "resize_and_center",
    "set_x_offset",
    "begin_x_drag",
    "step_x_drag",
    "end_x_drag",
    "list_monitors",
    "set_target_monitor",
    "set_hit_test_shape",
    "set_window_blur_mode",
    "get_window_blur_mode",
    "get_scale_factor",
    "open_settings_window",
    // Core: fullscreen, foreground detection and settings persistence.
    "is_foreground_fullscreen",
    "get_foreground_app",
    "load_settings",
    "save_settings",
    "patch_settings",
    // Sakura Tamagotchi pets store, global eye cursor tracking and multi-monitor desktop overlay.
    "load_pet_store",
    "save_pet_store",
    "open_pet_overlay",
    "close_pet_overlay",
    "move_pet_overlay_to_monitor",
    "set_pet_overlay_hit_rects",
    "set_eye_tracking_enabled",
    "get_desktop_topology",
    "get_monitor_window_ledges",
    "get_fullscreen_monitors",
    // Media session and transport.
    "get_media_session",
    "media_play_pause",
    "media_pause",
    "media_next",
    "media_previous",
    "extract_accent_color",
    "get_current_media_update",
    "get_media_timeline",
    "seek_media",
    "get_media_playback_info",
    "media_toggle_repeat",
    "media_toggle_shuffle",
    "pause_other_sessions",
    // Spotify Web API.
    "spotify_get_state",
    "spotify_save_client_id",
    "spotify_start_auth",
    "spotify_disconnect",
    "spotify_toggle_shuffle",
    "spotify_cycle_repeat",
    "spotify_toggle_like",
    "spotify_skip_queue_steps",
    "spotify_open_uri",
    // System volume and live activities.
    "get_system_volume",
    "set_system_volume",
    "toggle_mute",
    "get_live_activities_snapshot",
    "adjust_system_volume_delta",
    "toggle_mic_mute",
    "open_downloads_target",
    // System integration.
    "check_autostart_enabled",
    "set_autostart_enabled",
    "get_platform_capabilities",
    // Notifications.
    "check_notification_access",
    "get_notifications",
    "dismiss_notification",
    "activate_notification",
    "activate_app_by_aumid",
    // Tray workflows and frontend observability.
    "dispatch_workflow_action",
    "log_frontend_error",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("failed to build the Tauri application and its ACL manifest");
}
