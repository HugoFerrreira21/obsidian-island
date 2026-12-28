//! Regression coverage for the settings/drag audit fixes.
//!
//! - `patch_settings` must merge incremental updates atomically so two
//!   windows (pill + settings) patching different keys never lose each
//!   other's changes (lost-update fix).
//! - No-op or rejected patches must leave settings.json byte-identical.
//! - The drag-cancel persistence contract: live offset updates with
//!   `persist = false` (mid-drag steps and the cancelled-drag restore in
//!   `end_x_drag`) must never write settings.json, while the committed-drag
//!   path (`persist = true`) must — including when the live offset already
//!   equals the final offset (the normal case after a `step_x_drag`).
//! - `set_current_x_offset_live(value, true)` must persist even when the
//!   live offset already equals `value` but the file differs, and a repeated
//!   identical persist must be a no-op at the file level (root fix in
//!   `state.rs`; also covers `set_x_offset` sliders and monitor changes).
//! - `resolve_offset_for_profile` must fall back to the global offset for
//!   unknown/new monitor-DPI profile keys instead of snapping to 0.0.
//! - Atomic saves must use process-unique temp file names and leave no
//!   temp files behind.
//!
//! The drag cancel decision itself (restore anchor offset, persist=false) is
//! covered by the unit tests in `src/core/window/drag.rs`; these integration
//! tests pin the persistence primitives that decision relies on.

use obsidian_island_lib::core::settings::{
    load_settings, patch_settings, resolve_offset_for_profile, save_settings, settings_path,
    temp_settings_path, AppSettings,
};
use obsidian_island_lib::core::window::{
    apply_end_drag_offset, get_current_x_offset, set_current_x_offset_live,
};
use serde_json::json;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

static ENV_LOCK: Mutex<()> = Mutex::new(());

/// Isolates settings.json by pointing APPDATA at a temporary directory,
/// mirroring the IsolatedAppData pattern used by the settings unit tests.
struct IsolatedAppData {
    _guard: MutexGuard<'static, ()>,
    orig_appdata: Option<String>,
    orig_xdg: Option<String>,
    dir: PathBuf,
}

impl IsolatedAppData {
    fn new(suffix: &str) -> Self {
        let guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let orig_appdata = std::env::var("APPDATA").ok();
        let orig_xdg = std::env::var("XDG_DATA_HOME").ok();
        let dir = std::env::temp_dir().join(format!(
            "obsidian_settings_audit_{}_{}_{}",
            suffix,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        std::env::set_var("APPDATA", &dir);
        std::env::set_var("XDG_DATA_HOME", &dir);
        Self {
            _guard: guard,
            orig_appdata,
            orig_xdg,
            dir,
        }
    }

    fn settings_file(&self) -> PathBuf {
        self.dir.join("ObsidianIsland").join("settings.json")
    }

    fn read_settings_bytes(&self) -> Vec<u8> {
        fs::read(self.settings_file()).expect("settings.json must exist")
    }
}

impl Drop for IsolatedAppData {
    fn drop(&mut self) {
        if let Some(ref orig) = self.orig_appdata {
            std::env::set_var("APPDATA", orig);
        } else {
            std::env::remove_var("APPDATA");
        }
        if let Some(ref orig) = self.orig_xdg {
            std::env::set_var("XDG_DATA_HOME", orig);
        } else {
            std::env::remove_var("XDG_DATA_HOME");
        }
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// Extracts the counter component from a `temp_settings_path` file name
/// (`settings.json.<pid>.<counter>.tmp`). Every save attempt consumes exactly
/// one counter tick, so comparing counters around an operation proves whether
/// a save was attempted — deterministically, without relying on file mtimes.
fn temp_file_counter(path: &std::path::Path) -> u64 {
    path.file_name()
        .and_then(|name| name.to_str())
        .and_then(|name| name.trim_end_matches(".tmp").rsplit('.').next())
        .and_then(|counter| counter.parse().ok())
        .expect("temp file name must end with a numeric counter")
}

#[test]
fn patch_settings_preserves_unrelated_keys_across_incremental_updates() {
    let _env = IsolatedAppData::new("incremental");

    let mut initial = AppSettings::default();
    initial.appearance.mode = "island".to_string();
    initial.appearance.opacity = 80;
    save_settings(initial).expect("initial save must succeed");

    // Window A patches appearance only.
    let after_a =
        patch_settings(json!({ "appearance": { "opacity": 55 } })).expect("patch A must succeed");
    assert_eq!(after_a.appearance.opacity, 55);
    assert_eq!(
        after_a.appearance.mode, "island",
        "patching one key must not reset unrelated keys"
    );

    // Window B patches behavior only; neither update may clobber the other.
    let after_b = patch_settings(json!({ "behavior": { "sound_on_morph": false } }))
        .expect("patch B must succeed");
    assert!(!after_b.behavior.sound_on_morph);
    assert_eq!(after_b.appearance.opacity, 55);
    assert_eq!(after_b.appearance.mode, "island");

    let persisted = load_settings().expect("reload must succeed");
    assert_eq!(
        persisted, after_b,
        "settings.json must contain the merged result of both patches"
    );
}

#[test]
fn patch_settings_concurrent_writers_keep_both_updates() {
    let _env = IsolatedAppData::new("concurrent");
    save_settings(AppSettings::default()).expect("initial save must succeed");

    let barrier = std::sync::Arc::new(std::sync::Barrier::new(3));
    let handles: Vec<_> = [
        json!({ "appearance": { "accent_color": "#123456" } }),
        json!({ "behavior": { "auto_peek": true } }),
    ]
    .into_iter()
    .map(|patch| {
        let barrier = barrier.clone();
        std::thread::spawn(move || {
            barrier.wait();
            for _ in 0..8 {
                patch_settings(patch.clone()).expect("concurrent patch must succeed");
            }
        })
    })
    .collect();
    barrier.wait();
    for handle in handles {
        handle.join().expect("patch thread must not panic");
    }

    let persisted = load_settings().expect("reload must succeed");
    assert_eq!(
        persisted.appearance.accent_color, "#123456",
        "concurrent appearance patch was lost"
    );
    assert!(
        persisted.behavior.auto_peek,
        "concurrent behavior patch was lost"
    );
}

#[test]
fn patch_settings_noop_does_not_rewrite_the_file() {
    let env = IsolatedAppData::new("noop");
    let mut initial = AppSettings::default();
    initial.appearance.opacity = 77;
    save_settings(initial).expect("initial save must succeed");
    let before = env.read_settings_bytes();

    let same = patch_settings(json!({})).expect("empty patch must succeed");
    assert_eq!(same.appearance.opacity, 77);
    let same = patch_settings(json!({ "appearance": { "opacity": 77 } }))
        .expect("identical patch must succeed");
    assert_eq!(same.appearance.opacity, 77);

    assert_eq!(
        env.read_settings_bytes(),
        before,
        "no-op patches must not rewrite settings.json"
    );
}

#[test]
fn patch_settings_rejects_invalid_values_without_corrupting_the_file() {
    let env = IsolatedAppData::new("invalid");
    let mut initial = AppSettings::default();
    initial.appearance.opacity = 66;
    save_settings(initial).expect("initial save must succeed");
    let before = env.read_settings_bytes();

    let err = patch_settings(json!({ "appearance": { "opacity": "not-a-number" } }))
        .expect_err("invalid patch must be rejected");
    assert!(
        err.contains("Invalid settings patch"),
        "unexpected error message: {err}"
    );

    assert_eq!(
        env.read_settings_bytes(),
        before,
        "a rejected patch must not touch settings.json"
    );
    let persisted = load_settings().expect("reload must succeed");
    assert_eq!(persisted.appearance.opacity, 66);
}

#[test]
fn live_offset_update_without_persist_leaves_settings_untouched() {
    let env = IsolatedAppData::new("drag_persist");
    let mut initial = AppSettings::default();
    initial.window.x_offset = 100.0;
    save_settings(initial).expect("initial save must succeed");
    let before = env.read_settings_bytes();

    // Mid-drag steps (step_x_drag persist=false) and the cancelled-drag
    // restore in end_x_drag both use persist=false: the file must not change.
    set_current_x_offset_live(240.0, false);
    set_current_x_offset_live(100.0, false);
    assert_eq!(
        env.read_settings_bytes(),
        before,
        "persist=false must never write settings.json (drag cancel contract)"
    );

    // A committed drag end (end_x_drag cancel=false) goes through
    // apply_end_drag_offset, which forces the profile-aware save.
    apply_end_drag_offset(240.0, true);
    let persisted = load_settings().expect("reload must succeed");
    assert_eq!(persisted.window.x_offset, 240.0);
}

#[test]
fn end_drag_commit_persists_even_when_live_offset_already_equals_final() {
    let env = IsolatedAppData::new("drag_commit_live_eq_final");
    let mut initial = AppSettings::default();
    initial.window.x_offset = 100.0;
    save_settings(initial).expect("initial save must succeed");

    // Mid-drag steps move the live offset with persist=false; the file still
    // holds the pre-drag offset.
    set_current_x_offset_live(240.0, false);
    assert_eq!(
        load_settings()
            .expect("reload must succeed")
            .window
            .x_offset,
        100.0
    );
    assert_eq!(
        get_current_x_offset(),
        240.0,
        "precondition: the last step already set live == final"
    );

    // Regression: the commit used to rely on set_current_x_offset_live's
    // conditional save, which skips writing when live == final — the normal
    // case after a step — so a typical release persisted nothing once the
    // duplicate frontend updateSettings was removed. The commit must force
    // the profile-aware save regardless of the live offset.
    apply_end_drag_offset(240.0, true);
    assert_eq!(
        load_settings()
            .expect("reload must succeed")
            .window
            .x_offset,
        240.0,
        "commit must persist even when the live offset already equals the final offset"
    );

    // Cancel path: restore the live offset and never save.
    set_current_x_offset_live(300.0, false);
    let before = env.read_settings_bytes();
    apply_end_drag_offset(240.0, false);
    assert_eq!(
        get_current_x_offset(),
        240.0,
        "cancel must restore the live offset"
    );
    assert_eq!(env.read_settings_bytes(), before, "cancel must not save");
}

#[test]
fn set_current_x_offset_live_persist_saves_when_live_matches_and_dedupes_repeats() {
    let env = IsolatedAppData::new("live_persist_root");
    let mut initial = AppSettings::default();
    initial.window.x_offset = 100.0;
    save_settings(initial).expect("initial save must succeed");

    // The live offset already equals the value being persisted (set by a drag
    // step or slider onChange with persist=false) while the file is older.
    set_current_x_offset_live(240.0, false);
    assert_eq!(get_current_x_offset(), 240.0, "precondition: live == value");
    assert_eq!(
        load_settings()
            .expect("reload must succeed")
            .window
            .x_offset,
        100.0
    );

    // Regression: persist=true used to be gated on |live_prev - value| >
    // 0.001, so this wrote nothing. It must now attempt the save
    // unconditionally.
    set_current_x_offset_live(240.0, true);
    assert_eq!(
        load_settings()
            .expect("reload must succeed")
            .window
            .x_offset,
        240.0,
        "persist=true must save even when the live offset already equals the value"
    );

    // A repeated identical persist is a no-op at the file level: the settings
    // layer dedupes against the persisted value, so no save is attempted.
    // Proven deterministically via the temp-file counter (a save would
    // consume exactly one extra tick between the two probes) plus byte
    // equality of settings.json.
    let bytes_before = env.read_settings_bytes();
    let probe_before = temp_settings_path(&settings_path());
    set_current_x_offset_live(240.0, true);
    let probe_after = temp_settings_path(&settings_path());
    assert_eq!(
        temp_file_counter(&probe_after),
        temp_file_counter(&probe_before) + 1,
        "a repeated identical persist must not attempt a save (no temp file write)"
    );
    assert_eq!(
        env.read_settings_bytes(),
        bytes_before,
        "a repeated identical persist must leave settings.json byte-identical"
    );
}

#[test]
fn resolve_offset_for_profile_falls_back_to_global_offset_for_unknown_profiles() {
    let mut settings = AppSettings::default();
    settings.window.x_offset = 185.0;
    settings
        .window
        .x_offsets_by_monitor
        .insert("DISPLAY1|3440x1440".to_string(), 160.0);

    // Known profile keeps its own offset.
    assert_eq!(
        resolve_offset_for_profile(&settings, Some("DISPLAY1|3440x1440")),
        160.0
    );

    // Regression: an unknown profile key used to return 0.0 whenever the map
    // was non-empty, snapping the pill to the center on new monitor/DPI
    // profiles instead of falling back to the global/last offset.
    assert_eq!(
        resolve_offset_for_profile(&settings, Some("DISPLAY2|1920x1080")),
        185.0,
        "unknown profile must fall back to settings.window.x_offset"
    );
    assert_eq!(
        resolve_offset_for_profile(&settings, Some("DISPLAY1|3440x1440@200pct")),
        185.0,
        "new DPI profile must fall back to the global offset"
    );

    // No profile key, blank keys and empty maps also resolve to the global offset.
    assert_eq!(resolve_offset_for_profile(&settings, None), 185.0);
    assert_eq!(resolve_offset_for_profile(&settings, Some("   ")), 185.0);
    let no_profiles = AppSettings {
        window: obsidian_island_lib::core::settings::WindowSettingsData {
            x_offset: 42.0,
            ..Default::default()
        },
        ..Default::default()
    };
    assert_eq!(
        resolve_offset_for_profile(&no_profiles, Some("DISPLAY9|1|1")),
        42.0
    );

    // A non-finite global offset still sanitizes to 0.0.
    let mut invalid = AppSettings::default();
    invalid.window.x_offset = f64::NAN;
    assert_eq!(resolve_offset_for_profile(&invalid, Some("nope")), 0.0);
}

#[test]
fn settings_temp_file_path_is_process_unique_and_stays_sibling() {
    // Serialize with the env-isolated tests: they assert on the temp-file
    // counter, which this test also advances.
    let _guard = ENV_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let target = std::env::temp_dir()
        .join("ObsidianIsland")
        .join("settings.json");
    let first = temp_settings_path(&target);
    let second = temp_settings_path(&target);

    assert_ne!(
        first, second,
        "the counter must make temp names unique within a process"
    );
    let pid = std::process::id().to_string();
    for path in [&first, &second] {
        let name = path.file_name().unwrap().to_str().unwrap();
        assert!(
            name.contains(&pid),
            "temp name must include the process id so concurrent processes cannot collide: {name}"
        );
        assert!(
            name.starts_with("settings.json."),
            "temp name must derive from the settings file name: {name}"
        );
        assert!(
            name.ends_with(".tmp"),
            "temp name must end with .tmp: {name}"
        );
        assert_eq!(
            path.parent(),
            target.parent(),
            "temp file must stay in the same directory for the atomic rename"
        );
    }
}

#[test]
fn save_settings_leaves_no_temp_files_behind() {
    let env = IsolatedAppData::new("tmp_cleanup");
    save_settings(AppSettings::default()).expect("save must succeed");

    let dir = env.settings_file().parent().unwrap().to_path_buf();
    let mut entries: Vec<String> = fs::read_dir(&dir)
        .expect("settings dir must exist")
        .map(|entry| {
            entry
                .expect("dir entry must be readable")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    entries.sort();
    assert_eq!(
        entries,
        vec!["settings.json".to_string()],
        "no temp files may remain after a successful atomic save: {entries:?}"
    );

    // The atomically renamed file is valid and loadable.
    let persisted = load_settings().expect("reload must succeed");
    assert_eq!(persisted, AppSettings::default());
}
