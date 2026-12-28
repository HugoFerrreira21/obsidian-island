//! Moniteurs : identité, ciblage, profils et commandes IPC associées
//! (`list_monitors`, `set_target_monitor`, `get_scale_factor`).
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[cfg(desktop)]
use super::geometry::recenter_pill;
#[cfg(desktop)]
use super::state::{
    get_current_x_offset, resolve_pill_window, set_current_x_offset_live, WINDOW_APP_HANDLE,
};
use super::state::{set_current_monitor_profile_key, set_current_scale_factor};
#[cfg(desktop)]
use tauri::Emitter;

static TARGET_MONITOR_NAME: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));

/// (x, y, width, height) of the target monitor, in physical pixels.
type MonitorRect = (i32, i32, i32, i32);

static TARGET_MONITOR_RECT: Lazy<Mutex<Option<MonitorRect>>> = Lazy::new(|| Mutex::new(None));

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MonitorProfileChangedPayload {
    pub profile_key: String,
    pub x_offset: f64,
    pub monitor_name: Option<String>,
}

pub fn build_monitor_profile_key(
    monitor_name: &str,
    phys_w: u32,
    phys_h: u32,
    scale_factor: f64,
) -> String {
    let clean_name = monitor_name
        .trim()
        .trim_start_matches("\\\\.\\")
        .trim_start_matches('\\');
    let name_part = if clean_name.is_empty() {
        "PRIMARY"
    } else {
        clean_name
    };
    let sf = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let logical_w = (phys_w as f64 / sf).round().max(1.0) as u32;
    let logical_h = (phys_h as f64 / sf).round().max(1.0) as u32;
    format!("{}|{}x{}", name_part, logical_w, logical_h)
}

pub fn monitor_profile_key_from_monitor(monitor: &tauri::Monitor) -> String {
    let name = monitor.name().map(|s| s.as_str()).unwrap_or("PRIMARY");
    let size = monitor.size();
    build_monitor_profile_key(name, size.width, size.height, monitor.scale_factor())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub name: String,
    pub label: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

pub fn get_target_monitor_name() -> Option<String> {
    TARGET_MONITOR_NAME
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

pub fn store_target_monitor_name(name: Option<String>) {
    let normalized = name.filter(|s| !s.trim().is_empty());
    if let Ok(mut guard) = TARGET_MONITOR_NAME.lock() {
        *guard = normalized;
    }
}

pub fn get_target_monitor_rect() -> Option<(i32, i32, i32, i32)> {
    TARGET_MONITOR_RECT.lock().ok().and_then(|guard| *guard)
}

pub fn set_target_monitor_rect(rect: Option<(i32, i32, i32, i32)>) {
    if let Ok(mut guard) = TARGET_MONITOR_RECT.lock() {
        *guard = rect;
    }
}

pub fn get_target_monitor(window: &tauri::Window) -> Result<tauri::Monitor, String> {
    if let Some(target_name) = get_target_monitor_name() {
        if let Ok(monitors) = window.available_monitors() {
            if let Some(matched) = monitors
                .into_iter()
                .find(|m| m.name().map(|n| n == &target_name).unwrap_or(false))
            {
                return Ok(matched);
            }
        }
    }
    window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
        .ok_or_else(|| "No monitor found".to_string())
}

pub fn sync_monitor_rect(monitor: &tauri::Monitor) {
    let pos = monitor.position();
    let size = monitor.size();
    set_target_monitor_rect(Some((
        pos.x,
        pos.y,
        pos.x + size.width as i32,
        pos.y + size.height as i32,
    )));
    set_current_monitor_profile_key(Some(monitor_profile_key_from_monitor(monitor)));
}

/// Syncs the target monitor rect, profile key and monitor name from raw
/// monitor data (physical pixels), for call sites where no `tauri::Monitor`
/// is at hand — notably the Win32 subclass `WM_DPICHANGED` handler.
///
/// Must run BEFORE any offset persistence: per-monitor offsets are stored
/// under the profile key, so a stale key after a mixed-DPI move would write
/// the offset into the previous monitor's profile bucket.
///
/// `device_name` must be the raw OS device name (e.g. `\\.\DISPLAY1`), the
/// same form `tauri::Monitor::name()` returns and `set_target_monitor`
/// persists, so `get_target_monitor` keeps matching. The profile key applies
/// its own normalization via [`build_monitor_profile_key`].
///
/// Returns the freshly computed profile key.
pub fn sync_monitor_profile_from_raw(
    device_name: &str,
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    scale_factor: f64,
) -> String {
    let phys_w = (right - left).max(0) as u32;
    let phys_h = (bottom - top).max(0) as u32;
    let profile_key = build_monitor_profile_key(device_name, phys_w, phys_h, scale_factor);
    set_target_monitor_rect(Some((left, top, right, bottom)));
    set_current_monitor_profile_key(Some(profile_key.clone()));
    store_target_monitor_name(Some(device_name.trim().to_string()));
    profile_key
}

#[cfg(desktop)]
#[tauri::command]
pub fn list_monitors(window: tauri::Window) -> Result<Vec<MonitorInfo>, String> {
    let primary_name = window
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    let monitors = window
        .available_monitors()
        .map_err(|e| format!("Failed to list monitors: {}", e))?;

    let mut result = Vec::with_capacity(monitors.len());
    for (idx, m) in monitors.into_iter().enumerate() {
        let name = m
            .name()
            .cloned()
            .unwrap_or_else(|| format!("DISPLAY_{}", idx + 1));
        let is_primary = primary_name
            .as_ref()
            .map(|p| p == &name)
            .unwrap_or(idx == 0);
        let size = m.size();
        let pos = m.position();
        let sf = m.scale_factor();
        let sf = if !sf.is_finite() || sf <= 0.0 {
            1.0
        } else {
            sf
        };
        let label = if is_primary {
            format!(
                "Écran {} ({}×{} · Principal)",
                idx + 1,
                size.width,
                size.height
            )
        } else {
            format!("Écran {} ({}×{})", idx + 1, size.width, size.height)
        };
        result.push(MonitorInfo {
            name,
            label,
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
            scale_factor: sf,
            is_primary,
        });
    }
    Ok(result)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn list_monitors(_window: tauri::Window) -> Result<Vec<MonitorInfo>, String> {
    Ok(Vec::new())
}

#[cfg(desktop)]
pub fn apply_monitor_profile_to_window_with_persist(
    window: &tauri::Window,
    width: Option<f64>,
    persist_clamped: bool,
) -> Result<f64, String> {
    let monitor = get_target_monitor(window)?;
    sync_monitor_rect(&monitor);
    let monitor_size = monitor.size();
    let raw_sf = monitor.scale_factor();
    let sf = if !raw_sf.is_finite() || raw_sf <= 0.0 {
        1.0
    } else {
        raw_sf
    };
    set_current_scale_factor(sf);
    let mw = monitor_size.width as f64 / sf;
    let logical_width = match width {
        Some(w) if w.is_finite() && w > 0.0 => w,
        _ => window
            .outer_size()
            .map(|s| s.width as f64 / sf)
            .unwrap_or(140.0),
    };
    let profile_key = monitor_profile_key_from_monitor(&monitor);
    let saved_offset = crate::core::settings::get_window_x_offset_for_profile(Some(&profile_key))
        .unwrap_or_else(get_current_x_offset);
    let max_abs_offset = ((mw - logical_width) / 2.0 - 12.0).max(0.0);
    let clamped_offset = saved_offset.clamp(-max_abs_offset, max_abs_offset);
    set_current_x_offset_live(clamped_offset, persist_clamped);
    recenter_pill(window, logical_width)?;

    if let Some(app_handle) = WINDOW_APP_HANDLE.get() {
        let _ = app_handle.emit(
            "monitor-profile-changed",
            MonitorProfileChangedPayload {
                profile_key,
                x_offset: clamped_offset,
                monitor_name: monitor.name().cloned(),
            },
        );
    }

    Ok(clamped_offset)
}

#[cfg(desktop)]
pub fn apply_monitor_profile_to_window(
    window: &tauri::Window,
    width: Option<f64>,
) -> Result<f64, String> {
    apply_monitor_profile_to_window_with_persist(window, width, true)
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn set_target_monitor(
    window: tauri::Window,
    monitor_name: Option<String>,
    width: Option<f64>,
) -> Result<f64, String> {
    let pill_window = resolve_pill_window(&window);
    let normalized = monitor_name.filter(|s| !s.trim().is_empty());
    store_target_monitor_name(normalized.clone());
    let _ = crate::core::settings::update_window_monitor_in_settings(normalized);
    apply_monitor_profile_to_window_with_persist(&pill_window, width, true)
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn set_target_monitor(
    _window: tauri::Window,
    _monitor_name: Option<String>,
    _width: Option<f64>,
) -> Result<f64, String> {
    Err("Monitor selection not supported on mobile".to_string())
}

#[tauri::command]
pub fn get_scale_factor(window: tauri::Window) -> Result<f64, String> {
    let monitor = get_target_monitor(&window)?;
    let sf = monitor.scale_factor();
    let scale_factor = if !sf.is_finite() || sf <= 0.0 {
        1.0
    } else {
        sf
    };
    set_current_scale_factor(scale_factor);
    Ok(scale_factor)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_monitor_profile_key_normalization() {
        assert_eq!(
            build_monitor_profile_key("\\\\.\\DISPLAY1", 3440, 1440, 1.0),
            "DISPLAY1|3440x1440"
        );
        assert_eq!(
            build_monitor_profile_key("DISPLAY2", 3840, 2160, 2.0),
            "DISPLAY2|1920x1080"
        );
        assert_eq!(
            build_monitor_profile_key("", 1920, 1080, 1.25),
            "PRIMARY|1536x864"
        );
    }
}
