use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static SETTINGS_IO_LOCK: Mutex<()> = Mutex::new(());

fn default_mode() -> String {
    "notch".to_string()
}
fn default_opacity() -> u32 {
    94
}
fn default_accent_color() -> String {
    "#EB0028".to_string()
}
fn default_animation_speed() -> f64 {
    1.0
}
fn default_reduced_motion() -> String {
    "system".to_string()
}
fn default_media_source_mode() -> String {
    "music_spotify".to_string()
}
fn default_clock_format() -> String {
    "24h".to_string()
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AppearanceSettingsData {
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_opacity")]
    pub opacity: u32,
    #[serde(default = "default_accent_color")]
    pub accent_color: String,
    #[serde(default = "default_true")]
    pub use_album_accent: bool,
    #[serde(default = "default_true")]
    pub vinyl_cover: bool,
}

impl Default for AppearanceSettingsData {
    fn default() -> Self {
        Self {
            mode: default_mode(),
            opacity: default_opacity(),
            accent_color: default_accent_color(),
            use_album_accent: true,
            vinyl_cover: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MotionSettingsData {
    #[serde(default = "default_animation_speed")]
    pub animation_speed: f64,
    #[serde(default = "default_reduced_motion")]
    pub reduced_motion_override: String,
}

impl Default for MotionSettingsData {
    fn default() -> Self {
        Self {
            animation_speed: default_animation_speed(),
            reduced_motion_override: default_reduced_motion(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BehaviorSettingsData {
    #[serde(default = "default_true")]
    pub launch_at_startup: bool,
    #[serde(default)]
    pub pause_other_sessions: bool,
    #[serde(default = "default_true")]
    pub auto_hide_fullscreen: bool,
    #[serde(default = "default_true")]
    pub sound_on_morph: bool,
    #[serde(default)]
    pub auto_peek: bool,
    #[serde(default)]
    pub fullscreen_always_hide_apps: Vec<String>,
    #[serde(default)]
    pub fullscreen_never_hide_apps: Vec<String>,
    #[serde(default = "default_media_source_mode")]
    pub media_source_mode: String,
    /// When true, incoming Windows toast notifications are automatically
    /// removed from the Windows Action Center after being intercepted.
    #[serde(default)]
    pub remove_notifications_from_windows: bool,
}

impl Default for BehaviorSettingsData {
    fn default() -> Self {
        Self {
            launch_at_startup: true,
            pause_other_sessions: false,
            auto_hide_fullscreen: true,
            sound_on_morph: true,
            auto_peek: false,
            fullscreen_always_hide_apps: Vec::new(),
            fullscreen_never_hide_apps: Vec::new(),
            media_source_mode: default_media_source_mode(),
            remove_notifications_from_windows: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LayoutVisibleTabsData {
    #[serde(default = "default_true")]
    pub media: bool,
    #[serde(default = "default_true")]
    pub notifications: bool,
    #[serde(default = "default_true")]
    pub settings: bool,
}

impl Default for LayoutVisibleTabsData {
    fn default() -> Self {
        Self {
            media: true,
            notifications: true,
            settings: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LayoutIdleIndicatorsData {
    #[serde(default = "default_true")]
    pub media: bool,
    #[serde(default = "default_true")]
    pub notifications: bool,
    #[serde(default = "default_true")]
    pub clock: bool,
    #[serde(default = "default_clock_format")]
    pub clock_format: String,
    #[serde(default)]
    pub clock_date: bool,
}

impl Default for LayoutIdleIndicatorsData {
    fn default() -> Self {
        Self {
            media: true,
            notifications: true,
            clock: true,
            clock_format: default_clock_format(),
            clock_date: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct LayoutSettingsData {
    #[serde(default)]
    pub visible_tabs: LayoutVisibleTabsData,
    #[serde(default)]
    pub idle_indicators: LayoutIdleIndicatorsData,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct WindowSettingsData {
    #[serde(default)]
    pub x_offset: f64,
    #[serde(default)]
    pub y_offset: f64,
    #[serde(default)]
    pub monitor_name: Option<String>,
    #[serde(default)]
    pub x_offsets_by_monitor: BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LiveActivitiesSettingsData {
    #[serde(default = "default_true")]
    pub volume_hud: bool,
    #[serde(default = "default_true")]
    pub bluetooth_toast: bool,
    #[serde(default = "default_true")]
    pub mic_cam_indicator: bool,
    #[serde(default = "default_true")]
    pub downloads_progress: bool,
}

impl Default for LiveActivitiesSettingsData {
    fn default() -> Self {
        Self {
            volume_hud: true,
            bluetooth_toast: true,
            mic_cam_indicator: true,
            downloads_progress: true,
        }
    }
}

fn default_schema_version() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AppSettings {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub appearance: AppearanceSettingsData,
    #[serde(default)]
    pub motion: MotionSettingsData,
    #[serde(default)]
    pub behavior: BehaviorSettingsData,
    #[serde(default)]
    pub layout: LayoutSettingsData,
    #[serde(default)]
    pub window: WindowSettingsData,
    #[serde(default)]
    pub live_activities: LiveActivitiesSettingsData,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            schema_version: default_schema_version(),
            appearance: AppearanceSettingsData::default(),
            motion: MotionSettingsData::default(),
            behavior: BehaviorSettingsData::default(),
            layout: LayoutSettingsData::default(),
            window: WindowSettingsData::default(),
            live_activities: LiveActivitiesSettingsData::default(),
        }
    }
}

fn sanitize_hex_color(raw: &str) -> String {
    let trimmed = raw.trim();
    let candidate = if trimmed.starts_with('#') {
        trimmed.to_string()
    } else {
        format!("#{trimmed}")
    };
    if candidate.len() == 7 && candidate.chars().skip(1).all(|c| c.is_ascii_hexdigit()) {
        candidate.to_ascii_uppercase()
    } else {
        default_accent_color()
    }
}

fn sanitize_app_list(list: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut cleaned = Vec::new();
    for entry in list {
        let trimmed = entry.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_ascii_lowercase();
        if seen.insert(key) {
            cleaned.push(trimmed.to_string());
        }
    }
    cleaned
}

impl AppSettings {
    pub fn sanitized(mut self) -> Self {
        self.schema_version = default_schema_version();
        self.appearance.mode = match self.appearance.mode.as_str() {
            "notch" | "island" | "pill" => self.appearance.mode,
            _ => default_mode(),
        };
        self.appearance.opacity = self.appearance.opacity.clamp(20, 100);
        self.appearance.accent_color = sanitize_hex_color(&self.appearance.accent_color);
        if !self.motion.animation_speed.is_finite() {
            self.motion.animation_speed = default_animation_speed();
        } else {
            self.motion.animation_speed = self.motion.animation_speed.clamp(0.5, 2.0);
        }
        self.motion.reduced_motion_override = match self.motion.reduced_motion_override.as_str() {
            "system" | "on" | "off" => self.motion.reduced_motion_override,
            "reduce" => "on".to_string(),
            _ => default_reduced_motion(),
        };
        if !self.window.x_offset.is_finite() {
            self.window.x_offset = 0.0;
        }
        if !self.window.y_offset.is_finite() {
            self.window.y_offset = 0.0;
        } else {
            self.window.y_offset = self.window.y_offset.clamp(0.0, 40.0);
        }
        self.window
            .x_offsets_by_monitor
            .retain(|k, v| !k.trim().is_empty() && v.is_finite());
        if let Some(ref name) = self.window.monitor_name {
            if name.trim().is_empty() {
                self.window.monitor_name = None;
            }
        }
        self.behavior.fullscreen_always_hide_apps =
            sanitize_app_list(self.behavior.fullscreen_always_hide_apps);
        self.behavior.fullscreen_never_hide_apps =
            sanitize_app_list(self.behavior.fullscreen_never_hide_apps);
        self.behavior.media_source_mode =
            crate::services::media::sanitize_media_source_mode(&self.behavior.media_source_mode)
                .to_string();
        if self.layout.idle_indicators.clock_format != "12h" {
            self.layout.idle_indicators.clock_format = default_clock_format();
        }
        self
    }
}

fn sync_behavior_runtime(behavior: &BehaviorSettingsData) {
    crate::core::fullscreen::sync_fullscreen_rules(
        &behavior.fullscreen_always_hide_apps,
        &behavior.fullscreen_never_hide_apps,
    );
    crate::services::media::sync_media_source_mode(&behavior.media_source_mode);
    crate::services::notifications::sync_remove_notifications_from_windows(
        behavior.remove_notifications_from_windows,
    );
}

fn sync_all_runtime(settings: &AppSettings) {
    sync_behavior_runtime(&settings.behavior);
    crate::services::global_supervisor().sync_live_activity_flags(
        settings.live_activities.volume_hud,
        settings.live_activities.bluetooth_toast,
        settings.live_activities.mic_cam_indicator,
        settings.live_activities.downloads_progress,
    );
}

pub fn settings_path() -> PathBuf {
    crate::core::paths::settings_file_path()
}

pub fn legacy_position_path() -> PathBuf {
    crate::core::paths::position_file_path()
}

fn read_legacy_position_offset() -> Option<f64> {
    let path = legacy_position_path();
    let content = std::fs::read_to_string(&path).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&content).ok()?;
    val.get("x_offset")
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite())
}

fn recover_corrupt_settings(path: &Path, error: impl std::fmt::Display) -> AppSettings {
    let backup = path.with_extension("json.corrupt");
    log::warn!(
        "settings.json is corrupt ({error}); preserved as {} and loading defaults",
        backup.display()
    );
    let _ = std::fs::rename(path, &backup);
    let clean = AppSettings::default();
    sync_all_runtime(&clean);
    clean
}

fn load_settings_unlocked() -> Result<AppSettings, String> {
    let path = settings_path();
    if !path.exists() {
        let mut defaults = AppSettings::default();
        if let Some(legacy_offset) = read_legacy_position_offset() {
            defaults.window.x_offset = legacy_offset;
        }
        let clean = defaults.sanitized();
        sync_all_runtime(&clean);
        return Ok(clean);
    }

    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let content_clean = content.trim_start_matches('\u{feff}');
    match serde_json::from_str::<serde_json::Value>(content_clean) {
        Ok(raw_val) => {
            let has_window_section = raw_val.get("window").is_some();
            match serde_json::from_value::<AppSettings>(raw_val) {
                Ok(mut settings) => {
                    if !has_window_section {
                        if let Some(legacy_offset) = read_legacy_position_offset() {
                            settings.window.x_offset = legacy_offset;
                        }
                    }
                    let clean = settings.sanitized();
                    sync_all_runtime(&clean);
                    Ok(clean)
                }
                Err(e) => Ok(recover_corrupt_settings(&path, e)),
            }
        }
        Err(e) => Ok(recover_corrupt_settings(&path, e)),
    }
}

/// Counter keeping temp file names unique within a process; combined with
/// the process id it keeps them unique across processes as well.
static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Unique sibling temp file for an atomic settings write.
pub fn temp_settings_path(path: &Path) -> PathBuf {
    let counter = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("settings.json");
    path.with_file_name(format!(
        "{}.{}.{}.tmp",
        file_name,
        std::process::id(),
        counter
    ))
}

fn save_settings_unlocked(settings: &AppSettings) -> Result<(), String> {
    let clean = settings.clone().sanitized();
    let path = settings_path();
    let json = serde_json::to_string_pretty(&clean).map_err(|e| e.to_string())?;
    let tmp = temp_settings_path(&path);
    crate::core::paths::write_atomic_to_temp_and_replace(&path, &tmp, json.as_bytes())
        .map_err(|e| e.to_string())?;
    sync_all_runtime(&clean);
    crate::core::window::emit_global_event("obsidian://settings_updated", clean);
    Ok(())
}

#[tauri::command]
pub fn load_settings() -> Result<AppSettings, String> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    load_settings_unlocked()
}

#[tauri::command]
pub fn save_settings(settings: AppSettings) -> Result<(), String> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    save_settings_unlocked(&settings)
}

const MAX_MERGE_DEPTH: usize = 16;

fn deep_merge_json(base: &mut serde_json::Value, patch: &serde_json::Value, depth: usize) {
    if depth >= MAX_MERGE_DEPTH || !base.is_object() || !patch.is_object() {
        *base = patch.clone();
        return;
    }
    if let (Some(base_map), Some(patch_map)) = (base.as_object_mut(), patch.as_object()) {
        for (key, patch_value) in patch_map {
            match base_map.get_mut(key) {
                Some(base_value) => deep_merge_json(base_value, patch_value, depth + 1),
                None => {
                    base_map.insert(key.clone(), patch_value.clone());
                }
            }
        }
    }
}

fn patch_settings_unlocked(patch: &serde_json::Value) -> Result<AppSettings, String> {
    let current = load_settings_unlocked()?;
    let mut merged_value = serde_json::to_value(&current).map_err(|e| e.to_string())?;
    deep_merge_json(&mut merged_value, patch, 0);
    let merged: AppSettings =
        serde_json::from_value(merged_value).map_err(|e| format!("Invalid settings patch: {e}"))?;
    let clean = merged.sanitized();
    if clean == current {
        return Ok(clean);
    }
    save_settings_unlocked(&clean)?;
    Ok(clean)
}

#[tauri::command]
pub fn patch_settings(patch: serde_json::Value) -> Result<AppSettings, String> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    patch_settings_unlocked(&patch)
}

pub fn update_window_x_offset_in_settings(x_offset: f64) -> Result<(), String> {
    update_window_x_offset_for_profile(x_offset, None)
}

pub fn update_window_x_offset_for_profile(
    x_offset: f64,
    profile_key: Option<&str>,
) -> Result<(), String> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // Propagate transient read errors instead of wiping settings.json with defaults.
    let mut current = load_settings_unlocked()?;
    let safe = if x_offset.is_finite() { x_offset } else { 0.0 };
    let normalized_profile = profile_key.map(|s| s.trim()).filter(|s| !s.is_empty());
    let profile_unchanged = match normalized_profile {
        Some(key) => current
            .window
            .x_offsets_by_monitor
            .get(key)
            .map(|v| (*v - safe).abs() <= 0.001)
            .unwrap_or(false),
        None => true,
    };
    if (current.window.x_offset - safe).abs() <= 0.001 && profile_unchanged {
        return Ok(());
    }
    current.window.x_offset = safe;
    if let Some(key) = normalized_profile {
        current
            .window
            .x_offsets_by_monitor
            .insert(key.to_string(), safe);
    }
    save_settings_unlocked(&current)
}

pub fn resolve_offset_for_profile(settings: &AppSettings, profile_key: Option<&str>) -> f64 {
    if let Some(key) = profile_key.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if let Some(v) = settings.window.x_offsets_by_monitor.get(key) {
            if v.is_finite() {
                return *v;
            }
        }
    }
    if settings.window.x_offset.is_finite() {
        settings.window.x_offset
    } else {
        0.0
    }
}

pub fn get_window_x_offset_for_profile(profile_key: Option<&str>) -> Option<f64> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let current = load_settings_unlocked().ok()?;
    Some(resolve_offset_for_profile(&current, profile_key))
}

pub fn update_window_monitor_in_settings(monitor_name: Option<String>) -> Result<(), String> {
    let _guard = SETTINGS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // Propagate transient read errors instead of wiping settings.json with defaults.
    let mut current = load_settings_unlocked()?;
    let normalized = monitor_name.filter(|s| !s.trim().is_empty());
    if current.window.monitor_name == normalized {
        return Ok(());
    }
    current.window.monitor_name = normalized;
    save_settings_unlocked(&current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    static SETTINGS_TEST_MUTEX: Mutex<()> = Mutex::new(());

    struct TempAppData {
        _guard: std::sync::MutexGuard<'static, ()>,
        orig_appdata: Option<String>,
        orig_xdg: Option<String>,
        dir: PathBuf,
    }

    impl TempAppData {
        fn new(suffix: &str) -> Self {
            let guard = SETTINGS_TEST_MUTEX.lock().unwrap();
            let orig_appdata = std::env::var("APPDATA").ok();
            let orig_xdg = std::env::var("XDG_DATA_HOME").ok();
            let dir = std::env::temp_dir().join(format!(
                "obsidian_settings_unit_{}_{}_{}",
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

        fn settings_path(&self) -> PathBuf {
            self.dir.join("ObsidianIsland").join("settings.json")
        }

        fn corrupt_path(&self) -> PathBuf {
            self.dir
                .join("ObsidianIsland")
                .join("settings.json.corrupt")
        }

        fn has_any_tmp_file(&self) -> bool {
            let dir = self.dir.join("ObsidianIsland");
            fs::read_dir(dir)
                .map(|entries| {
                    entries
                        .flatten()
                        .any(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
                })
                .unwrap_or(false)
        }
    }

    impl Drop for TempAppData {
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

    #[test]
    fn test_settings_serde_defaults_empty_and_partial_json() {
        let defaults: AppSettings =
            serde_json::from_str("{}").expect("Failed to deserialize empty JSON");
        assert_eq!(defaults, AppSettings::default());
        assert!(defaults.behavior.auto_hide_fullscreen);
        assert!(defaults.behavior.launch_at_startup);
        assert!(!defaults.behavior.pause_other_sessions);
        assert!(defaults.behavior.sound_on_morph);
        assert!(!defaults.behavior.auto_peek);
        assert!(!defaults.behavior.remove_notifications_from_windows);
        assert!(defaults.behavior.fullscreen_always_hide_apps.is_empty());
        assert!(defaults.behavior.fullscreen_never_hide_apps.is_empty());
        assert_eq!(defaults.appearance.mode, "notch");
        assert_eq!(defaults.appearance.opacity, 94);
        assert_eq!(defaults.appearance.accent_color, "#EB0028");
        assert!(defaults.appearance.use_album_accent);
        assert!(defaults.appearance.vinyl_cover);
        assert_eq!(defaults.motion.animation_speed, 1.0);
        assert_eq!(defaults.motion.reduced_motion_override, "system");
        assert!(defaults.layout.visible_tabs.media);
        assert!(defaults.layout.visible_tabs.notifications);
        assert!(defaults.layout.visible_tabs.settings);
        assert!(defaults.layout.idle_indicators.media);
        assert!(defaults.layout.idle_indicators.notifications);
        assert!(defaults.layout.idle_indicators.clock);
        assert_eq!(defaults.layout.idle_indicators.clock_format, "24h");
        assert!(!defaults.layout.idle_indicators.clock_date);
        assert_eq!(defaults.window.x_offset, 0.0);
        assert_eq!(defaults.window.y_offset, 0.0);
        assert_eq!(defaults.window.monitor_name, None);
        assert!(defaults.window.x_offsets_by_monitor.is_empty());
        assert!(defaults.live_activities.volume_hud);
        assert!(defaults.live_activities.bluetooth_toast);
        assert!(defaults.live_activities.mic_cam_indicator);
        assert!(defaults.live_activities.downloads_progress);

        let partial_live: AppSettings =
            serde_json::from_str(r#"{"live_activities": {"bluetooth_toast": false}}"#)
                .expect("Failed to deserialize partial live_activities JSON");
        assert!(partial_live.live_activities.volume_hud);
        assert!(!partial_live.live_activities.bluetooth_toast);
        assert!(partial_live.live_activities.mic_cam_indicator);
        assert!(partial_live.live_activities.downloads_progress);

        let partial_behavior: AppSettings = serde_json::from_str(
            r#"{"behavior": {"pause_other_sessions": true, "sound_on_morph": false}}"#,
        )
        .expect("Failed to deserialize partial behavior JSON");
        assert!(partial_behavior.behavior.auto_hide_fullscreen);
        assert!(partial_behavior.behavior.launch_at_startup);
        assert!(partial_behavior.behavior.pause_other_sessions);
        assert!(!partial_behavior.behavior.sound_on_morph);

        let partial_appearance: AppSettings =
            serde_json::from_str(r#"{"appearance": {"opacity": 80}}"#)
                .expect("Failed to deserialize partial appearance JSON");
        assert_eq!(partial_appearance.appearance.opacity, 80);
        assert_eq!(partial_appearance.appearance.mode, "notch");
        assert_eq!(partial_appearance.appearance.accent_color, "#EB0028");
        assert!(partial_appearance.appearance.use_album_accent);
    }

    #[test]
    fn test_clock_preferences_deserialize_and_sanitize() {
        let custom: AppSettings = serde_json::from_str(
            r#"{"layout":{"idle_indicators":{"clock":false,"clock_format":"12h","clock_date":true}}}"#,
        )
        .expect("clock preferences must deserialize");
        assert!(!custom.layout.idle_indicators.clock);
        assert_eq!(custom.layout.idle_indicators.clock_format, "12h");
        assert!(custom.layout.idle_indicators.clock_date);

        let sanitized = AppSettings {
            layout: LayoutSettingsData {
                idle_indicators: LayoutIdleIndicatorsData {
                    clock_format: "invalid".to_string(),
                    ..LayoutIdleIndicatorsData::default()
                },
                ..LayoutSettingsData::default()
            },
            ..AppSettings::default()
        }
        .sanitized();
        assert_eq!(sanitized.layout.idle_indicators.clock_format, "24h");
    }

    #[test]
    fn test_settings_ignores_legacy_removed_fields() {
        let legacy_json = r#"{
            "appearance": { "mode": "island", "opacity": 85 },
            "behavior": { "sound_on_morph": false },
            "timer": { "last_custom_label": "Focus", "last_custom_minutes": 45 },
            "layout": {
                "visible_tabs": { "timer": false, "prism": false, "productivity": false, "media": true },
                "idle_indicators": { "battery": false, "media": true }
            }
        }"#;
        let parsed: AppSettings =
            serde_json::from_str(legacy_json).expect("Legacy JSON fields must be ignored cleanly");
        assert_eq!(parsed.appearance.mode, "island");
        assert_eq!(parsed.appearance.opacity, 85);
        assert!(!parsed.behavior.sound_on_morph);
        assert!(parsed.layout.visible_tabs.media);
    }

    #[test]
    fn test_settings_migrates_legacy_position_json() {
        let _env = TempAppData::new("legacy_pos");
        let pos_path = legacy_position_path();
        fs::create_dir_all(pos_path.parent().unwrap()).unwrap();
        fs::write(&pos_path, r#"{"x_offset": 185.0}"#).unwrap();

        let loaded = load_settings().expect("load_settings should migrate legacy position.json");
        assert_eq!(loaded.window.x_offset, 185.0);
    }

    #[test]
    fn test_settings_utf8_bom_stripping() {
        let env = TempAppData::new("bom");
        let target = env.settings_path();
        fs::create_dir_all(target.parent().unwrap()).unwrap();

        let mut custom = AppSettings::default();
        custom.appearance.mode = "island".to_string();
        custom.appearance.opacity = 77;
        custom.behavior.sound_on_morph = false;
        let json_body = serde_json::to_string(&custom).unwrap();

        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(json_body.as_bytes());
        fs::write(&target, bytes).unwrap();

        let loaded = load_settings().expect("load_settings must strip UTF-8 BOM");
        assert_eq!(loaded.appearance.mode, "island");
        assert_eq!(loaded.appearance.opacity, 77);
        assert!(!loaded.behavior.sound_on_morph);
        assert!(!env.corrupt_path().exists());
    }

    #[test]
    fn test_settings_corrupted_json_recovery() {
        let env = TempAppData::new("corrupt");
        let target = env.settings_path();
        fs::create_dir_all(target.parent().unwrap()).unwrap();

        let malformed = b"{ \"appearance\": INVALID_JSON_SYNTAX }}}";
        fs::write(&target, malformed).unwrap();

        let loaded =
            load_settings().expect("load_settings should succeed and recover on corrupt file");
        assert_eq!(loaded, AppSettings::default());
        assert!(!target.exists());
        assert!(env.corrupt_path().exists());
        assert_eq!(fs::read(env.corrupt_path()).unwrap(), malformed);

        let second = load_settings().expect("second load_settings should return default");
        assert_eq!(second, AppSettings::default());
    }

    #[test]
    fn test_settings_atomic_save_and_tmp_cleanup() {
        let env = TempAppData::new("atomic");
        let target = env.settings_path();

        let mut settings = AppSettings::default();
        settings.behavior.sound_on_morph = false;
        settings.window.x_offset = -120.0;
        settings.window.monitor_name = Some("\\\\.\\DISPLAY2".to_string());

        save_settings(settings.clone()).expect("save_settings must succeed");

        assert!(target.exists());
        assert!(
            !env.has_any_tmp_file(),
            "no temporary settings files must remain"
        );

        let loaded = load_settings().expect("load_settings must load saved settings");
        assert!(!loaded.behavior.sound_on_morph);
        assert_eq!(loaded.window.x_offset, -120.0);
        assert_eq!(
            loaded.window.monitor_name,
            Some("\\\\.\\DISPLAY2".to_string())
        );
    }

    #[test]
    fn test_settings_path_resolution() {
        let env = TempAppData::new("path");
        let expected = env.dir.join("ObsidianIsland").join("settings.json");
        assert_eq!(settings_path(), expected);
    }

    #[test]
    fn test_settings_polish_fields_sanitized_and_per_monitor_profiles() {
        let _env = TempAppData::new("polish_profiles");

        let mut custom = AppSettings::default();
        custom.appearance.vinyl_cover = false;
        custom.behavior.auto_peek = true;
        custom.behavior.fullscreen_always_hide_apps = vec![
            "  VALORANT.exe ".to_string(),
            "valorant.exe".to_string(),
            "".to_string(),
            "eldenring.exe".to_string(),
        ];
        custom.behavior.fullscreen_never_hide_apps =
            vec!["code.exe".to_string(), "Code.exe".to_string()];
        custom.window.y_offset = 95.0; // Should clamp to 40.0
        save_settings(custom).expect("save_settings must succeed");

        let loaded = load_settings().expect("load_settings must succeed");
        assert!(!loaded.appearance.vinyl_cover);
        assert!(loaded.behavior.auto_peek);
        assert_eq!(loaded.window.y_offset, 40.0);
        assert_eq!(
            loaded.behavior.fullscreen_always_hide_apps,
            vec!["VALORANT.exe".to_string(), "eldenring.exe".to_string()]
        );
        assert_eq!(
            loaded.behavior.fullscreen_never_hide_apps,
            vec!["code.exe".to_string()]
        );

        update_window_x_offset_for_profile(160.0, Some("DISPLAY1|3440x1440"))
            .expect("profile offset save must succeed");
        update_window_x_offset_for_profile(-40.0, Some("DISPLAY1|1920x1080"))
            .expect("laptop profile offset save must succeed");

        assert_eq!(
            get_window_x_offset_for_profile(Some("DISPLAY1|3440x1440")),
            Some(160.0)
        );
        assert_eq!(
            get_window_x_offset_for_profile(Some("DISPLAY1|1920x1080")),
            Some(-40.0)
        );
    }

    #[test]
    fn test_motion_settings_sanitization() {
        let mut slow = AppSettings::default();
        slow.motion.animation_speed = 0.1;
        slow.motion.reduced_motion_override = "reduce".to_string();
        let sanitized_slow = slow.sanitized();
        assert_eq!(sanitized_slow.motion.animation_speed, 0.5);
        assert_eq!(sanitized_slow.motion.reduced_motion_override, "on");

        let mut fast = AppSettings::default();
        fast.motion.animation_speed = 5.0;
        fast.motion.reduced_motion_override = "invalid".to_string();
        let sanitized_fast = fast.sanitized();
        assert_eq!(sanitized_fast.motion.animation_speed, 2.0);
        assert_eq!(sanitized_fast.motion.reduced_motion_override, "system");
    }
}
