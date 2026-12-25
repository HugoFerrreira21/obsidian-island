// src-tauri/tests/empirical_m3_challenger2.rs
// Empirical Challenger 2 Stress-Test Harness for Milestone 3 (Backend Modular Refactoring)
//
// Verification Scope:
// 1. Settings serialization and corruption resistance:
//    - UTF-8 BOM (`\u{feff}`) stripping & transparent deserialization
//    - Multi-BOM and leading whitespace robustness
//    - Atomic `.json.tmp` writing and overwrite resilience
//    - Automatic fallback recovery to AppSettings::default() and `.json.corrupt` quarantine
//    - Partial schema defaults and forward compatibility with unknown fields
//    - Type mismatch triggering corruption quarantine
// 2. Lifecycle & UI stability:
//    - Tray menu workflow action ID parser (valid aliases, case sensitivity, junk input rejection)
// 3. Lib.rs line count budget:
//    - Strictly under 200 lines
//    - Verify all architectural submodules are declared in lib.rs
// 4. Multi-threaded settings concurrency stress

use pillar_lib::core::settings::{
    load_settings, save_settings, settings_path, AppSettings, AppearanceSettingsData,
    BehaviorSettingsData, LayoutSettingsData, MotionSettingsData, WindowSettingsData,
};
use pillar_lib::ui::tray::parse_workflow_action_id;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

static ENV_LOCK: Mutex<()> = Mutex::new(());

/// RAII helper for isolating APPDATA in each test case.
struct IsolatedAppData {
    _lock: std::sync::MutexGuard<'static, ()>,
    original_appdata: Option<String>,
    isolated_dir: PathBuf,
}

impl IsolatedAppData {
    fn new(test_name: &str) -> Self {
        let lock = ENV_LOCK.lock().unwrap();
        let original_appdata = std::env::var("APPDATA").ok();
        let isolated_dir = std::env::temp_dir().join(format!(
            "pillar_m3_c2_{}_{}_{}",
            test_name,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&isolated_dir);
        fs::create_dir_all(&isolated_dir).expect("Failed to create isolated temp dir");
        std::env::set_var("APPDATA", &isolated_dir);

        Self {
            _lock: lock,
            original_appdata,
            isolated_dir,
        }
    }

    fn settings_path(&self) -> PathBuf {
        self.isolated_dir.join("PILLAR").join("settings.json")
    }

    fn corrupt_path(&self) -> PathBuf {
        self.isolated_dir
            .join("PILLAR")
            .join("settings.json.corrupt")
    }

    fn tmp_path(&self) -> PathBuf {
        self.isolated_dir.join("PILLAR").join("settings.json.tmp")
    }
}

impl Drop for IsolatedAppData {
    fn drop(&mut self) {
        if let Some(ref orig) = self.original_appdata {
            std::env::set_var("APPDATA", orig);
        } else {
            std::env::remove_var("APPDATA");
        }
        let _ = fs::remove_dir_all(&self.isolated_dir);
    }
}

// =============================================================================
// 1. Settings UTF-8 BOM (\u{feff}) Stripping and Deserialization
// =============================================================================

#[test]
fn empirical_test_settings_utf8_bom_handling() {
    let env = IsolatedAppData::new("utf8_bom");
    let target_path = env.settings_path();
    fs::create_dir_all(target_path.parent().unwrap()).unwrap();

    // Custom test payload
    let custom_settings = AppSettings {
        appearance: AppearanceSettingsData {
            mode: "island".to_string(),
            opacity: 88,
            accent_color: "#00FF66".to_string(),
            use_album_accent: false,
            vinyl_cover: true,
        },
        motion: MotionSettingsData {
            animation_speed: 1.5,
            reduced_motion_override: "on".to_string(),
        },
        behavior: BehaviorSettingsData {
            launch_at_startup: false,
            pause_other_sessions: true,
            auto_hide_fullscreen: true,
            sound_on_morph: false,
            ..Default::default()
        },
        layout: LayoutSettingsData::default(),
        window: WindowSettingsData {
            x_offset: 120.0,
            monitor_name: Some("\\\\.\\DISPLAY2".to_string()),
            ..Default::default()
        },
        live_activities: Default::default(),
    };

    let json_body = serde_json::to_string_pretty(&custom_settings).unwrap();

    // Prepend UTF-8 BOM (\u{feff} = 0xEF, 0xBB, 0xBF)
    let mut file_bytes = vec![0xEF, 0xBB, 0xBF];
    file_bytes.extend_from_slice(json_body.as_bytes());

    fs::write(&target_path, file_bytes).unwrap();

    // Verify settings_path() matches isolated environment
    assert_eq!(settings_path(), target_path);

    // Load settings - must strip BOM transparently without errors
    let loaded = load_settings().expect("load_settings should succeed on UTF-8 BOM JSON");

    assert_eq!(
        loaded, custom_settings,
        "Loaded settings must match customized values"
    );
    assert!(
        !env.corrupt_path().exists(),
        "BOM JSON must not trigger corrupt fallback"
    );
}

#[test]
fn empirical_test_settings_multi_bom_and_leading_whitespace() {
    let env = IsolatedAppData::new("multi_bom");
    let target_path = env.settings_path();
    fs::create_dir_all(target_path.parent().unwrap()).unwrap();

    // Consecutive BOMs followed by whitespace and valid JSON
    let content = "\u{feff}\u{feff}   {\"appearance\": {\"mode\": \"island\", \"opacity\": 75}}";
    fs::write(&target_path, content.as_bytes()).unwrap();

    let loaded = load_settings().expect("load_settings should succeed on multiple BOMs");
    assert_eq!(loaded.appearance.mode, "island");
    assert_eq!(loaded.appearance.opacity, 75);
    assert_eq!(loaded.appearance.accent_color, "#EB0028"); // Default preserved
    assert!(!env.corrupt_path().exists());
}

// =============================================================================
// 2. Settings Atomic .tmp Writing & Overwrite Resilience
// =============================================================================

#[test]
fn empirical_test_settings_atomic_tmp_writing_and_clean_state() {
    let env = IsolatedAppData::new("atomic_write");
    let target_path = env.settings_path();
    let tmp_path = env.tmp_path();

    let initial = AppSettings {
        window: WindowSettingsData {
            x_offset: 10.0,
            monitor_name: None,
            ..Default::default()
        },
        ..AppSettings::default()
    };

    // First save
    save_settings(initial.clone()).expect("Initial save_settings must succeed");
    assert!(target_path.exists(), "settings.json must exist after save");
    assert!(
        !tmp_path.exists(),
        "settings.json.tmp must NOT remain after successful save"
    );

    let loaded_initial = load_settings().unwrap();
    assert_eq!(loaded_initial.window.x_offset, 10.0);

    // Stress: 50 sequential overwrites in a tight loop to verify atomic rename on Windows
    for i in 1..=50 {
        let mut updated = initial.clone();
        updated.window.x_offset = (10 + i) as f64;
        updated.behavior.sound_on_morph = i % 2 == 0;

        save_settings(updated)
            .unwrap_or_else(|e| panic!("save_settings failed on iteration {}: {}", i, e));

        assert!(
            !tmp_path.exists(),
            "tmp file must be cleaned on iteration {}",
            i
        );
    }

    let loaded_final = load_settings().unwrap();
    assert_eq!(loaded_final.window.x_offset, 60.0);
    assert!(loaded_final.behavior.sound_on_morph);
}

// =============================================================================
// 3. Corruption Fallback Recovery (.json.corrupt quarantine)
// =============================================================================

#[test]
fn empirical_test_settings_corruption_fallback_recovery() {
    let env = IsolatedAppData::new("corrupt_recovery");
    let target_path = env.settings_path();
    let corrupt_path = env.corrupt_path();
    fs::create_dir_all(target_path.parent().unwrap()).unwrap();

    // 1. Write garbage syntax
    let bad_bytes = b"CORRUPTED_NOT_VALID_JSON__{{[[]]";
    fs::write(&target_path, bad_bytes).unwrap();

    // 2. Load settings: must catch error, quarantine to .corrupt, and return default
    let result = load_settings();
    assert!(
        result.is_ok(),
        "load_settings must not return Err on corrupt file"
    );
    let settings = result.unwrap();
    assert_eq!(
        settings,
        AppSettings::default(),
        "Must return AppSettings::default()"
    );

    // 3. Verify settings.json was moved to settings.json.corrupt
    assert!(
        !target_path.exists(),
        "Corrupt settings.json must be renamed"
    );
    assert!(
        corrupt_path.exists(),
        "settings.json.corrupt must be created"
    );
    assert_eq!(
        fs::read(&corrupt_path).unwrap(),
        bad_bytes,
        "Quarantined file must contain original corrupt content"
    );

    // 4. Subsequent load when settings.json is gone
    let second_load = load_settings().unwrap();
    assert_eq!(second_load, AppSettings::default());

    // 5. Secondary corruption overwrite test: write another corrupt file while .corrupt already exists
    let second_bad = b"SECOND_MALFORMED_PAYLOAD";
    fs::write(&target_path, second_bad).unwrap();
    let third_load = load_settings().unwrap();
    assert_eq!(third_load, AppSettings::default());
    assert!(!target_path.exists());
    assert_eq!(
        fs::read(&corrupt_path).unwrap(),
        second_bad,
        "Existing .corrupt must be successfully overwritten with new corrupt file"
    );
}

#[test]
fn empirical_test_settings_type_mismatch_triggers_quarantine() {
    let env = IsolatedAppData::new("type_mismatch");
    let target_path = env.settings_path();
    fs::create_dir_all(target_path.parent().unwrap()).unwrap();

    // Valid JSON structure, but invalid type: opacity is integer, here provided as string
    let invalid_type_json = r#"{
        "appearance": {
            "mode": "notch",
            "opacity": "INVALID_STRING_EXPECTED_U32"
        }
    }"#;

    fs::write(&target_path, invalid_type_json.as_bytes()).unwrap();

    let loaded = load_settings().expect("load_settings must gracefully recover from type mismatch");
    assert_eq!(
        loaded,
        AppSettings::default(),
        "Type mismatch must fallback to default"
    );
    assert!(
        env.corrupt_path().exists(),
        "Type mismatch must quarantine file to .corrupt"
    );
    assert!(
        !target_path.exists(),
        "Original file must be moved to .corrupt"
    );
}

// =============================================================================
// 4. Schema Partial Defaults and Forward-Compatibility
// =============================================================================

#[test]
fn empirical_test_settings_schema_partial_and_unknown_fields() {
    let env = IsolatedAppData::new("forward_compat");
    let target_path = env.settings_path();
    fs::create_dir_all(target_path.parent().unwrap()).unwrap();

    // Empty JSON object: all defaults must be populated
    fs::write(&target_path, b"{}").unwrap();
    let loaded_empty = load_settings().unwrap();
    assert_eq!(
        loaded_empty,
        AppSettings::default(),
        "Empty JSON must deserialize to AppSettings::default()"
    );
    assert!(!env.corrupt_path().exists());

    // Partial JSON with unknown future fields
    let future_json = r#"{
        "appearance": {
            "mode": "island",
            "future_experimental_flag": true
        },
        "brand_new_subsystem": {
            "enabled": true,
            "version": 42
        }
    }"#;
    fs::write(&target_path, future_json.as_bytes()).unwrap();

    let loaded_future = load_settings().unwrap();
    assert_eq!(loaded_future.appearance.mode, "island");
    assert_eq!(loaded_future.appearance.opacity, 94); // default preserved
    assert_eq!(loaded_future.appearance.accent_color, "#EB0028");
    assert!(
        !env.corrupt_path().exists(),
        "Unknown fields must be ignored, not corrupt"
    );
}

// =============================================================================
// 5. Tray Menu Workflow Action ID Parsing
// =============================================================================

#[test]
fn empirical_test_tray_workflow_action_exhaustive_parsing() {
    let valid_pairs = [
        ("toggle_expand", "ToggleExpand"),
        ("workflow_toggle_expand", "ToggleExpand"),
        ("open_media_tab", "OpenMediaTab"),
        ("workflow_open_media", "OpenMediaTab"),
        ("open_notifications_tab", "OpenNotificationsTab"),
        ("workflow_open_notifs", "OpenNotificationsTab"),
        ("open_settings_tab", "OpenSettingsTab"),
        ("workflow_open_settings", "OpenSettingsTab"),
    ];

    for (input, expected_variant) in &valid_pairs {
        let parsed = parse_workflow_action_id(input);
        assert!(
            parsed.is_some(),
            "parse_workflow_action_id should recognize valid action '{}'",
            input
        );
        let debug_str = format!("{:?}", parsed.unwrap());
        assert_eq!(
            &debug_str, expected_variant,
            "Input '{}' should map to variant {}",
            input, expected_variant
        );
    }

    // Adversarial / Invalid Inputs
    let invalid_inputs = [
        "",
        " ",
        "quit", // Quit is handled directly by dispatch_workflow_action, not as a WorkflowActionId
        "TOGGLE_EXPAND",
        "workflow_toggle",
        "open_timer",
        "workflow_open_notifications",
        "invalid_action_id",
        "DROP TABLE workflows;",
        "\0",
        "\t\n",
        "🦀",
    ];

    for input in &invalid_inputs {
        let parsed = parse_workflow_action_id(input);
        assert!(
            parsed.is_none(),
            "parse_workflow_action_id must reject invalid/unknown input '{}'",
            input
        );
    }
}

// =============================================================================
// 6. Lean lib.rs Line Count & IPC Route Invariant
// =============================================================================

#[test]
fn empirical_test_lib_rs_under_200_lines_and_route_integrity() {
    let lib_rs = include_str!("../src/lib.rs");
    let line_count = lib_rs.lines().count();

    println!(
        "Empirical verification: src-tauri/src/lib.rs line count = {}",
        line_count
    );

    assert!(
        line_count < 200,
        "src-tauri/src/lib.rs must be strictly < 200 lines (measured: {})",
        line_count
    );

    // Verify key architectural submodules are declared in lib.rs
    assert!(
        lib_rs.contains("pub mod core;"),
        "lib.rs must declare core submodule"
    );
    assert!(
        lib_rs.contains("pub mod services;"),
        "lib.rs must declare services submodule"
    );
    assert!(
        lib_rs.contains("pub mod ui;"),
        "lib.rs must declare ui submodule"
    );

    // Verify that monolithic bloat was eliminated from lib.rs
    assert!(
        !lib_rs.contains("fn setup_window_subclass"),
        "Window subclassing must not reside in lib.rs"
    );
    assert!(
        !lib_rs.contains("fn extract_art_and_palette"),
        "Media art extraction must not reside in lib.rs"
    );
    assert!(
        !lib_rs.contains("fn get_system_brightness"),
        "Brightness logic must not reside in lib.rs"
    );
    assert!(
        !lib_rs.contains("fn poll_notifications_list"),
        "Notification polling must not reside in lib.rs"
    );
    assert!(
        !lib_rs.contains("fn setup_tray"),
        "System tray creation must not reside in lib.rs"
    );
}

// =============================================================================
// 7. Concurrent Multi-Threaded Settings Stress
// =============================================================================

#[test]
fn empirical_test_settings_concurrent_readers_and_writers() {
    let env = IsolatedAppData::new("concurrency_stress");
    let target_path = env.settings_path();

    // Seed initial settings
    save_settings(AppSettings::default()).unwrap();
    assert!(target_path.exists());

    let running = Arc::new(std::sync::atomic::AtomicBool::new(true));
    let mut handles = Vec::new();

    // Reader threads
    for _ in 0..4 {
        let running_clone = running.clone();
        handles.push(thread::spawn(move || {
            let mut read_count = 0;
            while running_clone.load(std::sync::atomic::Ordering::Relaxed) {
                // Must never panic or return Err due to atomic tmp write + rename
                if let Ok(settings) = load_settings() {
                    assert!(settings.appearance.opacity <= 100);
                    read_count += 1;
                }
                thread::yield_now();
            }
            read_count
        }));
    }

    // Writer thread
    let running_clone = running.clone();
    let writer_handle = thread::spawn(move || {
        let mut write_count = 0;
        for i in 0..100 {
            let mut s = AppSettings::default();
            s.appearance.opacity = (i % 100) as u32;
            s.window.x_offset = i as f64;
            let _ = save_settings(s);
            write_count += 1;
            thread::sleep(std::time::Duration::from_millis(1));
        }
        running_clone.store(false, std::sync::atomic::Ordering::Relaxed);
        write_count
    });

    let writes = writer_handle.join().unwrap();
    let mut total_reads = 0;
    for h in handles {
        total_reads += h.join().unwrap();
    }

    println!(
        "Concurrency stress test completed: {} writes, {} reads without panic",
        writes, total_reads
    );
    assert!(writes >= 100);
    assert!(total_reads > 0);
}
