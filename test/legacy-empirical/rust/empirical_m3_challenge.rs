// src-tauri/tests/empirical_m3_challenge.rs
// Empirical Challenger Verification and Adversarial Stress-Test Harness for Milestone 3 (Backend Modular Refactoring)

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Barrier};
use std::thread;

// Test both root-level exports and submodule-level exports
use pillar_lib::{
    evaluate_client_point, get_cached_media_art, get_current_scale_factor, normalize_media_key,
    put_cached_media_art, sanitize_blur_mode, set_current_scale_factor, update_hit_test_shape,
    HitTestShape, MediaArtCacheEntry, MediaArtLruCache, DEFAULT_MEDIA_CACHE_CAPACITY,
    MAX_THUMBNAIL_BYTES,
};

fn make_entry(r: u8, g: u8, b: u8, thumb: Option<&str>) -> MediaArtCacheEntry {
    MediaArtCacheEntry {
        accent_color: [r, g, b],
        thumbnail: thumb.map(|s| s.to_string()),
    }
}

// =============================================================================
// 1. Line Count & Architectural Decomposition Enforcement
// =============================================================================

#[test]
fn empirical_test_lib_rs_line_count_strictly_under_200() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let lib_rs_path = manifest_dir.join("src").join("lib.rs");
    assert!(lib_rs_path.exists(), "src/lib.rs must exist");

    let content = fs::read_to_string(&lib_rs_path).expect("failed to read src/lib.rs");
    let line_count = content.lines().count();

    println!("src/lib.rs measured line count: {}", line_count);
    assert!(
        line_count < 200,
        "src/lib.rs must be strictly < 200 lines, but found {}",
        line_count
    );
}

#[test]
fn empirical_test_submodule_directory_structure_exists() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let src_dir = manifest_dir.join("src");

    // Required submodules per Milestone 3 architecture: core/, services/, ui/
    let core_dir = src_dir.join("core");
    let services_dir = src_dir.join("services");
    let ui_dir = src_dir.join("ui");

    assert!(core_dir.is_dir(), "src/core/ directory must exist");
    assert!(services_dir.is_dir(), "src/services/ directory must exist");
    assert!(ui_dir.is_dir(), "src/ui/ directory must exist");

    // Core module files
    assert!(core_dir.join("mod.rs").is_file(), "core/mod.rs must exist");
    assert!(
        core_dir.join("window.rs").is_file(),
        "core/window.rs must exist"
    );
    assert!(
        core_dir.join("settings.rs").is_file(),
        "core/settings.rs must exist"
    );
    assert!(
        core_dir.join("fullscreen.rs").is_file(),
        "core/fullscreen.rs must exist"
    );

    // Services module files
    assert!(
        services_dir.join("mod.rs").is_file(),
        "services/mod.rs must exist"
    );
    assert!(
        services_dir.join("media").is_dir(),
        "services/media/ must exist"
    );
    assert!(
        services_dir.join("audio").is_dir(),
        "services/audio/ must exist"
    );
    assert!(
        services_dir.join("notifications").is_dir(),
        "services/notifications/ must exist"
    );
    assert!(
        services_dir.join("system").is_dir(),
        "services/system/ must exist"
    );

    // UI module files
    assert!(ui_dir.join("mod.rs").is_file(), "ui/mod.rs must exist");
    assert!(ui_dir.join("tray.rs").is_file(), "ui/tray.rs must exist");
}

// =============================================================================
// 2. All 57 Active IPC Commands Declaration and Dispatcher Resolution
// =============================================================================

const ACTIVE_IPC_COMMANDS: [&str; 57] = [
    // Core: Window, sizing, hit-testing, blur, scale, multi-monitor (15 commands)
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
    // Core: Fullscreen & foreground detection (2 commands)
    "is_foreground_fullscreen",
    "get_foreground_app",
    // Core: Settings persistence (2 commands)
    "load_settings",
    "save_settings",
    // Services: Media session & GSMTC transport (12 commands)
    "get_media_session",
    "media_play_pause",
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
    // Services: Spotify Web API (9 commands)
    "spotify_get_state",
    "spotify_save_client_id",
    "spotify_start_auth",
    "spotify_disconnect",
    "spotify_toggle_shuffle",
    "spotify_cycle_repeat",
    "spotify_toggle_like",
    "spotify_skip_queue_steps",
    "spotify_open_uri",
    // Services: WASAPI system master volume (3 commands)
    "get_system_volume",
    "set_system_volume",
    "toggle_mute",
    // Services: Live Activities (4 commands)
    "get_live_activities_snapshot",
    "adjust_system_volume_delta",
    "toggle_mic_mute",
    "open_downloads_target",
    // Services: System (autostart, capabilities) (3 commands)
    "check_autostart_enabled",
    "set_autostart_enabled",
    "get_platform_capabilities",
    // Services: Notifications (5 commands)
    "check_notification_access",
    "get_notifications",
    "dismiss_notification",
    "activate_notification",
    "activate_app_by_aumid",
    // UI: System tray & workflow dispatch (1 command)
    "dispatch_workflow_action",
    // Observability: frontend error reporting (1 command)
    "log_frontend_error",
];

#[test]
fn empirical_test_all_57_ipc_commands_declared_in_lib_rs() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let lib_rs_path = manifest_dir.join("src").join("lib.rs");
    let content = fs::read_to_string(&lib_rs_path).expect("failed to read src/lib.rs");

    // Extract invoke_handler block
    let handler_start = content
        .find("tauri::generate_handler![")
        .expect("must contain tauri::generate_handler![");
    let handler_end = content[handler_start..]
        .find("])")
        .expect("must close invoke_handler with ])");
    let handler_block = &content[handler_start..handler_start + handler_end];

    let mut found_count = 0;
    for &cmd in &ACTIVE_IPC_COMMANDS {
        let pattern = format!("::{}", cmd);
        assert!(
            handler_block.contains(&pattern),
            "Command '{}' is missing from tauri::generate_handler in lib.rs",
            cmd
        );
        found_count += 1;
    }

    assert_eq!(
        found_count, 57,
        "Exactly 57 active commands must be registered in lib.rs"
    );
}

#[test]
fn empirical_test_all_57_ipc_commands_have_tauri_command_attribute() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let src_dir = manifest_dir.join("src");

    let command_file_mapping: Vec<(&str, Vec<&str>)> = vec![
        (
            "core/window/commands.rs",
            vec![
                "set_click_through",
                "resize_window",
                "position_window",
                "resize_and_center",
                "set_x_offset",
                "set_window_blur_mode",
                "get_window_blur_mode",
                "open_settings_window",
            ],
        ),
        (
            "core/window/drag.rs",
            vec!["begin_x_drag", "step_x_drag", "end_x_drag"],
        ),
        (
            "core/window/monitor.rs",
            vec!["list_monitors", "set_target_monitor", "get_scale_factor"],
        ),
        ("core/window/hit_test.rs", vec!["set_hit_test_shape"]),
        (
            "core/fullscreen.rs",
            vec!["is_foreground_fullscreen", "get_foreground_app"],
        ),
        ("core/settings.rs", vec!["load_settings", "save_settings"]),
        (
            "services/media/mod.rs",
            vec![
                "get_media_session",
                "media_play_pause",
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
            ],
        ),
        (
            "services/spotify/mod.rs",
            vec![
                "spotify_get_state",
                "spotify_save_client_id",
                "spotify_start_auth",
                "spotify_disconnect",
                "spotify_toggle_shuffle",
                "spotify_cycle_repeat",
                "spotify_toggle_like",
                "spotify_skip_queue_steps",
                "spotify_open_uri",
            ],
        ),
        (
            "services/audio/volume.rs",
            vec!["get_system_volume", "set_system_volume", "toggle_mute"],
        ),
        (
            "services/live_activities/mod.rs",
            vec!["get_live_activities_snapshot"],
        ),
        (
            "services/live_activities/volume_hud.rs",
            vec!["adjust_system_volume_delta"],
        ),
        (
            "services/live_activities/privacy.rs",
            vec!["toggle_mic_mute"],
        ),
        (
            "services/live_activities/downloads.rs",
            vec!["open_downloads_target"],
        ),
        (
            "services/system/autostart.rs",
            vec!["check_autostart_enabled", "set_autostart_enabled"],
        ),
        ("services/system/mod.rs", vec!["get_platform_capabilities"]),
        (
            "services/notifications/mod.rs",
            vec![
                "check_notification_access",
                "get_notifications",
                "dismiss_notification",
                "activate_notification",
                "activate_app_by_aumid",
            ],
        ),
        ("ui/tray.rs", vec!["dispatch_workflow_action"]),
        ("services/logging.rs", vec!["log_frontend_error"]),
    ];

    let mut total_verified = 0;
    for (rel_path, commands) in &command_file_mapping {
        let file_path = src_dir.join(rel_path);
        assert!(
            file_path.exists(),
            "Expected command source file to exist: {:?}",
            file_path
        );

        let content = fs::read_to_string(&file_path)
            .unwrap_or_else(|_| panic!("Failed to read {:?}", file_path));

        for &cmd in commands {
            let fn_pattern = format!("fn {}(", cmd);
            assert!(
                content.contains(&fn_pattern),
                "File {:?} must define '{}'",
                rel_path,
                fn_pattern
            );

            let fn_idx = content
                .find(&fn_pattern)
                .unwrap_or_else(|| panic!("Could not find fn {}", cmd));
            let preceding_slice = &content[..fn_idx];
            assert!(
                preceding_slice.contains("#[tauri::command"),
                "Command '{}' in {:?} must be decorated with #[tauri::command]",
                cmd,
                rel_path
            );

            total_verified += 1;
        }
    }

    assert_eq!(
        total_verified, 57,
        "All 57 active commands must be verified with #[tauri::command]"
    );
}

// =============================================================================
// 3. Adversarial Stress Testing: core::window symbols
// =============================================================================

#[test]
fn empirical_test_hit_test_shape_serde_and_adversarial_normalization() {
    // 1. Deserialization with camelCase aliases
    let json_camel = r#"{
        "width": 200.0,
        "height": 50.0,
        "borderRadius": 25.0,
        "topOffset": 10.0,
        "xOffset": 5.0
    }"#;
    let shape_camel: HitTestShape =
        serde_json::from_str(json_camel).expect("failed to deserialize camelCase HitTestShape");
    assert_eq!(shape_camel.width, 200.0);
    assert_eq!(shape_camel.height, 50.0);
    assert_eq!(shape_camel.border_radius, 25.0);
    assert_eq!(shape_camel.top_offset, 10.0);
    assert_eq!(shape_camel.x_offset, Some(5.0));

    // 2. Deserialization with snake_case
    let json_snake = r#"{
        "width": 140.0,
        "height": 34.0,
        "border_radius": 17.0,
        "top_offset": 0.0
    }"#;
    let shape_snake: HitTestShape =
        serde_json::from_str(json_snake).expect("failed to deserialize snake_case HitTestShape");
    assert_eq!(shape_snake.width, 140.0);
    assert_eq!(shape_snake.border_radius, 17.0);
    assert_eq!(shape_snake.x_offset, None);

    // 3. Adversarial normalization: massive radius clamped to min(width, height) / 2.0
    let oversized_radius = HitTestShape {
        width: 100.0,
        height: 40.0,
        border_radius: 999.0,
        top_offset: 10.0,
        x_offset: None,
    };
    let norm = oversized_radius.normalized();
    assert_eq!(
        norm.border_radius, 20.0,
        "Radius 999 must clamp to height/2 = 20.0"
    );

    // 4. Adversarial normalization: negative dimensions clamped to 0.0
    let negative_shape = HitTestShape {
        width: -50.0,
        height: -30.0,
        border_radius: -10.0,
        top_offset: -5.0,
        x_offset: Some(-20.0),
    };
    let norm_neg = negative_shape.normalized();
    assert_eq!(norm_neg.width, 0.0);
    assert_eq!(norm_neg.height, 0.0);
    assert_eq!(norm_neg.border_radius, 0.0);
    assert_eq!(norm_neg.top_offset, 0.0);
    assert_eq!(norm_neg.x_offset, Some(-20.0));
}

#[test]
fn empirical_test_evaluate_client_point_adversarial_oracle_sweep() {
    let shape = HitTestShape {
        width: 140.0,
        height: 34.0,
        border_radius: 17.0,
        top_offset: 5.0,
        x_offset: None,
    };

    // Outside bounds checks:
    // Left of body
    assert_eq!(evaluate_client_point(-0.001, 10.0, &shape), -1);
    // Right of body
    assert_eq!(evaluate_client_point(140.001, 10.0, &shape), -1);
    // Above top_offset (cy < 5.0)
    assert_eq!(evaluate_client_point(70.0, 4.999, &shape), -1);
    // Below bottom (cy > 5.0 + 34.0 = 39.0)
    assert_eq!(evaluate_client_point(70.0, 39.001, &shape), -1);

    // Exact boundary checks (should be inside or on boundary):
    // Center point: (70.0, 22.0) -> HTCLIENT (1)
    assert_eq!(evaluate_client_point(70.0, 22.0, &shape), 1);
    // Top-most center point: (70.0, 5.0) -> HTCLIENT (1)
    assert_eq!(evaluate_client_point(70.0, 5.0, &shape), 1);
    // Bottom-most center point: (70.0, 39.0) -> HTCLIENT (1)
    assert_eq!(evaluate_client_point(70.0, 39.0, &shape), 1);

    // Corner Arc Exact Circle Equation Check
    // Corner circle center for top-left is at (r, top_offset + r) = (17.0, 22.0)
    // Points along the circular arc: dx^2 + dy^2 <= 17^2 = 289
    // At cx = 17 - 12 = 5.0, rel_y = 17 - 12 = 5.0 (cy = 22.0):
    // dx = -12, dy = -12 -> 144 + 144 = 288 <= 289 -> Inside!
    assert_eq!(evaluate_client_point(5.0, 5.0 + 5.0, &shape), 1);
    // At cx = 0.0, cy = 5.0: dx = -17, dy = -17 -> 289 + 289 = 578 > 289 -> Outside!
    assert_eq!(evaluate_client_point(0.0, 5.0, &shape), -1);

    // Degenerate zero-dimension shape: must always return -1
    let zero_shape = HitTestShape {
        width: 0.0,
        height: 0.0,
        border_radius: 0.0,
        top_offset: 0.0,
        x_offset: None,
    };
    assert_eq!(evaluate_client_point(0.0, 0.0, &zero_shape), -1);
    assert_eq!(evaluate_client_point(10.0, 10.0, &zero_shape), -1);
}

#[test]
fn empirical_test_scale_factor_adversarial_clamping_and_multithreaded_stress() {
    // 1. Clamping zero, negative, and invalid scale factors to 1.0
    set_current_scale_factor(0.0);
    assert_eq!(get_current_scale_factor(), 1.0);

    set_current_scale_factor(-5.0);
    assert_eq!(get_current_scale_factor(), 1.0);

    set_current_scale_factor(-0.0);
    assert_eq!(get_current_scale_factor(), 1.0);

    // Valid scales
    set_current_scale_factor(1.5);
    assert_eq!(get_current_scale_factor(), 1.5);

    set_current_scale_factor(2.25);
    assert_eq!(get_current_scale_factor(), 2.25);

    // Reset to 1.0
    set_current_scale_factor(1.0);

    // 2. High-concurrency multithreaded stress test
    let num_threads = 64;
    let barrier = Arc::new(Barrier::new(num_threads));
    let mut handles = Vec::new();

    for t in 0..num_threads {
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            b.wait();
            for i in 1..=500 {
                let scale = 1.0 + ((t * 10 + (i % 5)) as f64) * 0.05;
                set_current_scale_factor(scale);
                let read = get_current_scale_factor();
                assert!(read >= 1.0, "Scale factor must never be < 1.0");
            }
        }));
    }

    for h in handles {
        h.join()
            .expect("thread panicked in scale factor stress test");
    }

    // Reset to 1.0
    set_current_scale_factor(1.0);
}

#[test]
fn empirical_test_sanitize_blur_mode_adversarial_inputs() {
    // Valid modes
    assert_eq!(sanitize_blur_mode("Acrylic"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Mica"), "Mica");
    assert_eq!(sanitize_blur_mode("None"), "None");

    // Adversarial inputs must all fall back to "Acrylic"
    assert_eq!(sanitize_blur_mode("acrylic"), "Acrylic");
    assert_eq!(sanitize_blur_mode("MICA"), "Acrylic");
    assert_eq!(sanitize_blur_mode("none"), "Acrylic");
    assert_eq!(sanitize_blur_mode(""), "Acrylic");
    assert_eq!(sanitize_blur_mode(" "), "Acrylic");
    assert_eq!(sanitize_blur_mode("\0"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Acrylic\0"), "Acrylic");
    assert_eq!(sanitize_blur_mode("DropShadow"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Transparent"), "Acrylic");
    assert_eq!(sanitize_blur_mode("BlurEffect123"), "Acrylic");

    let long_garbage = "A".repeat(10_000);
    assert_eq!(sanitize_blur_mode(&long_garbage), "Acrylic");
}

#[test]
fn empirical_test_update_hit_test_shape_concurrent_stress() {
    let num_threads = 32;
    let barrier = Arc::new(Barrier::new(num_threads));
    let mut handles = Vec::new();

    for t in 0..num_threads {
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            b.wait();
            for i in 0..200 {
                let shape = HitTestShape {
                    width: 100.0 + (t as f64),
                    height: 30.0 + (i as f64 % 20.0),
                    border_radius: 15.0,
                    top_offset: 5.0,
                    x_offset: None,
                };
                update_hit_test_shape(shape);
                // Also evaluate concurrently
                let _ = evaluate_client_point(50.0, 15.0, &shape);
            }
        }));
    }

    for h in handles {
        h.join()
            .expect("thread panicked in shape update stress test");
    }

    // Restore default shape
    update_hit_test_shape(HitTestShape::default());
}

// =============================================================================
// 4. Adversarial Stress Testing: services::media symbols
// =============================================================================

#[test]
fn empirical_test_media_constants_and_cache_entry_integrity() {
    assert_eq!(DEFAULT_MEDIA_CACHE_CAPACITY, 50);
    assert_eq!(MAX_THUMBNAIL_BYTES, 2_000_000);

    let entry1 = make_entry(255, 128, 64, Some("base64_data_uri"));
    let entry2 = entry1.clone();
    assert_eq!(entry1, entry2);
    assert_eq!(entry1.accent_color, [255, 128, 64]);
    assert_eq!(entry1.thumbnail, Some("base64_data_uri".to_string()));

    let empty_entry = make_entry(0, 0, 0, None);
    assert_ne!(entry1, empty_entry);
    assert_eq!(empty_entry.thumbnail, None);
}

#[test]
fn empirical_test_normalize_media_key_adversarial_whitespace_and_unicode() {
    // Normalization trims whitespace
    assert_eq!(
        normalize_media_key("  Hello  ", "\tWorld\n\r"),
        ("Hello".to_string(), "World".to_string())
    );

    // Empty and whitespace-only
    assert_eq!(
        normalize_media_key("   ", ""),
        ("".to_string(), "".to_string())
    );

    // Unicode & Emoji
    let unicode_title = "🎵 Bohemian Rhapsody 🎵";
    let unicode_artist = "👑 Queen 👑";
    assert_eq!(
        normalize_media_key(unicode_title, unicode_artist),
        (unicode_title.to_string(), unicode_artist.to_string())
    );

    // Multi-byte characters (Japanese, Hebrew RTL)
    let jp_title = "夜に駆ける";
    let hebrew_artist = "שלום עולם";
    assert_eq!(
        normalize_media_key(jp_title, hebrew_artist),
        (jp_title.to_string(), hebrew_artist.to_string())
    );

    // Huge string test
    let huge_str = "x".repeat(20_000);
    let (t, a) = normalize_media_key(&huge_str, "artist");
    assert_eq!(t.len(), 20_000);
    assert_eq!(a, "artist");
}

#[test]
fn empirical_test_media_art_lru_cache_zero_capacity_and_operations() {
    // Clamps capacity 0 to at least 1
    let mut cache = MediaArtLruCache::new(0);
    assert_eq!(cache.len(), 0);
    assert!(cache.is_empty());

    let k1 = ("Song 1".to_string(), "Artist 1".to_string());
    let k2 = ("Song 2".to_string(), "Artist 2".to_string());

    cache.insert(k1.clone(), make_entry(1, 1, 1, None));
    assert_eq!(cache.len(), 1);
    assert!(!cache.is_empty());

    // Inserting k2 evicts k1
    cache.insert(k2.clone(), make_entry(2, 2, 2, None));
    assert_eq!(cache.len(), 1);
    assert_eq!(cache.get(&k1), None);
    assert_eq!(cache.get(&k2), Some(make_entry(2, 2, 2, None)));

    // Test clear()
    cache.clear();
    assert_eq!(cache.len(), 0);
    assert!(cache.is_empty());
    assert_eq!(cache.get(&k2), None);
}

#[test]
fn empirical_test_media_art_lru_peek_vs_get_eviction_discipline() {
    // Capacity 3
    let mut cache = MediaArtLruCache::new(3);
    let k1 = ("A".to_string(), "Artist".to_string());
    let k2 = ("B".to_string(), "Artist".to_string());
    let k3 = ("C".to_string(), "Artist".to_string());
    let k4 = ("D".to_string(), "Artist".to_string());

    cache.insert(k1.clone(), make_entry(1, 0, 0, None));
    cache.insert(k2.clone(), make_entry(2, 0, 0, None));
    cache.insert(k3.clone(), make_entry(3, 0, 0, None));
    assert_eq!(cache.len(), 3);

    // peek() on k1 must NOT refresh its LRU position!
    assert!(cache.peek(&k1).is_some());

    // Inserting k4 must evict the actual oldest, which is k1
    cache.insert(k4.clone(), make_entry(4, 0, 0, None));
    assert_eq!(cache.len(), 3);
    assert_eq!(
        cache.peek(&k1),
        None,
        "k1 should have been evicted because peek() does not refresh LRU position"
    );
    assert!(cache.peek(&k2).is_some());
    assert!(cache.peek(&k3).is_some());
    assert!(cache.peek(&k4).is_some());

    // Now call get() on k2 -> refreshes k2 to MRU. Oldest is now k3!
    let _ = cache.get(&k2);

    let k5 = ("E".to_string(), "Artist".to_string());
    cache.insert(k5.clone(), make_entry(5, 0, 0, None));
    assert_eq!(cache.peek(&k3), None, "k3 must be evicted, not k2");
    assert!(cache.peek(&k2).is_some());
    assert!(cache.peek(&k4).is_some());
    assert!(cache.peek(&k5).is_some());
}

#[test]
fn empirical_test_media_art_global_cache_concurrent_stress_and_empty_filtering() {
    // 1. Empty and whitespace-only title/artist must NOT be cached
    put_cached_media_art("", "", make_entry(99, 99, 99, None));
    assert_eq!(get_cached_media_art("", ""), None);

    put_cached_media_art("   ", "\t\n", make_entry(99, 99, 99, None));
    assert_eq!(get_cached_media_art("   ", "\t\n"), None);

    // 2. High-concurrency multithreaded hammer test on global cache
    let num_threads = 48;
    let barrier = Arc::new(Barrier::new(num_threads));
    let stop_flag = Arc::new(AtomicBool::new(false));
    let mut handles = Vec::new();

    for t in 0..num_threads {
        let b = Arc::clone(&barrier);
        let stop = Arc::clone(&stop_flag);
        handles.push(thread::spawn(move || {
            b.wait();
            for i in 0..300 {
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                // Pool of 20 distinct keys <= DEFAULT_MEDIA_CACHE_CAPACITY (50)
                let title = format!("Track_{}", i % 20);
                let artist = "Artist_Shared".to_string();

                let entry = make_entry(
                    (t % 255) as u8,
                    (i % 255) as u8,
                    ((t + i) % 255) as u8,
                    Some("thumb"),
                );
                put_cached_media_art(&title, &artist, entry);

                let read_back = get_cached_media_art(&title, &artist);
                assert!(
                    read_back.is_some(),
                    "Immediate get after put must find cached entry for key within capacity"
                );
            }
        }));
    }

    for h in handles {
        h.join()
            .expect("thread panicked in global media cache test");
    }
}
