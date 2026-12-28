//! État global partagé de `core::window` : singletons (scale factor, offset X,
//! profil moniteur courant, mode de blur), handle d'application et bus d'événements.
//!
//! Extrait de `core/window.rs` lors de la décomposition en modules feuilles ;
//! réexporté par le barrel `core/window.rs`.

use once_cell::sync::{Lazy, OnceCell};
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMSBT_MAINWINDOW, DWMSBT_NONE, DWMSBT_TRANSIENTWINDOW,
    DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWMWCP_ROUND,
    DWM_SYSTEMBACKDROP_TYPE, DWM_WINDOW_CORNER_PREFERENCE,
};

static CURRENT_SCALE_FACTOR: AtomicU64 = AtomicU64::new(0);

static CURRENT_X_OFFSET: AtomicU64 = AtomicU64::new(0);

pub(crate) static CURRENT_BLUR_MODE: Lazy<Mutex<String>> =
    Lazy::new(|| Mutex::new("None".to_string()));

static CURRENT_MONITOR_PROFILE_KEY: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));

pub(crate) static WINDOW_APP_HANDLE: OnceCell<tauri::AppHandle> = OnceCell::new();

pub fn register_window_app_handle(app_handle: tauri::AppHandle) {
    let _ = WINDOW_APP_HANDLE.set(app_handle);
}

pub fn emit_global_event<S: Serialize + Clone>(event: &str, payload: S) {
    if let Some(app_handle) = WINDOW_APP_HANDLE.get() {
        let _ = app_handle.emit(event, payload);
    }
}

pub fn resolve_pill_window(window: &tauri::Window) -> tauri::Window {
    if window.label() == "main" {
        return window.clone();
    }
    window
        .app_handle()
        .get_webview_window("main")
        .map(|wv| wv.as_ref().window())
        .unwrap_or_else(|| window.clone())
}

pub fn get_current_monitor_profile_key() -> Option<String> {
    CURRENT_MONITOR_PROFILE_KEY
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

pub fn set_current_monitor_profile_key(key: Option<String>) {
    if let Ok(mut guard) = CURRENT_MONITOR_PROFILE_KEY.lock() {
        *guard = key;
    }
}

pub fn get_current_x_offset() -> f64 {
    let bits = CURRENT_X_OFFSET.load(Ordering::Relaxed);
    f64::from_bits(bits)
}

pub fn set_current_x_offset_live(offset: f64, persist: bool) {
    let safe = if offset.is_finite() { offset } else { 0.0 };
    CURRENT_X_OFFSET.store(safe.to_bits(), Ordering::Relaxed);
    if persist {
        // Always attempt the save when persistence is requested. The live
        // offset may already equal `safe` (a drag step or a slider onChange
        // moved it here with persist=false) while settings.json still holds
        // an older value, so gating on the live delta would silently drop
        // the save. update_window_x_offset_for_profile dedupes against the
        // *persisted* global/profile values, which makes a repeated
        // identical persist a no-op at the file level (no write, no event).
        save_position_offset(safe);
    }
}

pub fn set_current_x_offset(offset: f64) {
    set_current_x_offset_live(offset, true);
}

pub fn load_position_offset() -> f64 {
    crate::core::settings::load_settings()
        .map(|s| {
            if s.window.x_offset.is_finite() {
                s.window.x_offset
            } else {
                0.0
            }
        })
        .unwrap_or(0.0)
}

pub fn save_position_offset(offset: f64) {
    let safe = if offset.is_finite() { offset } else { 0.0 };
    let profile = get_current_monitor_profile_key();
    let _ = crate::core::settings::update_window_x_offset_for_profile(safe, profile.as_deref());
}

pub fn get_current_scale_factor() -> f64 {
    let bits = CURRENT_SCALE_FACTOR.load(Ordering::Relaxed);
    if bits == 0 {
        1.0
    } else {
        f64::from_bits(bits)
    }
}

pub fn set_current_scale_factor(scale: f64) {
    let safe_scale = if !scale.is_finite() || scale <= 0.0 {
        1.0
    } else {
        scale
    };
    CURRENT_SCALE_FACTOR.store(safe_scale.to_bits(), Ordering::Relaxed);
}

pub fn sanitize_blur_mode(mode: &str) -> &'static str {
    match mode {
        "Acrylic" => "Acrylic",
        "Mica" => "Mica",
        "None" => "None",
        _ => "Acrylic",
    }
}

#[cfg(target_os = "windows")]
pub fn apply_hardware_blur(window: &tauri::WebviewWindow, mode: &str) -> Result<(), String> {
    apply_hardware_blur_inner(window, mode, true)
}

#[cfg(target_os = "windows")]
pub fn apply_hardware_blur_if_changed(
    window: &tauri::WebviewWindow,
    mode: &str,
) -> Result<(), String> {
    apply_hardware_blur_inner(window, mode, false)
}

#[cfg(target_os = "windows")]
fn apply_hardware_blur_inner(
    window: &tauri::WebviewWindow,
    mode: &str,
    force: bool,
) -> Result<(), String> {
    let mode = sanitize_blur_mode(mode);
    if !force {
        if let Ok(current) = CURRENT_BLUR_MODE.lock() {
            if current.as_str() == mode {
                return Ok(());
            }
        }
    }
    if let Ok(size) = window.inner_size() {
        if size.width == 0 || size.height == 0 {
            if let Ok(mut lock) = CURRENT_BLUR_MODE.lock() {
                *lock = mode.to_string();
            }
            return Ok(());
        }
    }

    let vibrancy_res = match mode {
        "Mica" => {
            let _ = window_vibrancy::clear_acrylic(window);
            window_vibrancy::apply_mica(window, Some(true))
        }
        "None" => {
            let _ = window_vibrancy::clear_acrylic(window);
            let _ = window_vibrancy::clear_mica(window);
            let _ = window_vibrancy::clear_blur(window);
            Ok(())
        }
        // "Acrylic" is the only remaining sanitized mode here.
        _ => {
            let _ = window_vibrancy::clear_mica(window);
            window_vibrancy::apply_acrylic(window, Some((10, 10, 16, 125)))
        }
    };

    if let Ok(raw_hwnd) = window.hwnd() {
        let hwnd = windows::Win32::Foundation::HWND(raw_hwnd.0 as _);
        let corner_pref = if mode == "None" {
            DWMWCP_DONOTROUND
        } else {
            DWMWCP_ROUND
        };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const _ as *const std::ffi::c_void,
                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
            );
        }

        if mode == "None" || vibrancy_res.is_err() {
            let backdrop_type = match mode {
                "Mica" => DWMSBT_MAINWINDOW,
                "None" => DWMSBT_NONE,
                _ => DWMSBT_TRANSIENTWINDOW,
            };
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_SYSTEMBACKDROP_TYPE,
                    &backdrop_type as *const _ as *const std::ffi::c_void,
                    std::mem::size_of::<DWM_SYSTEMBACKDROP_TYPE>() as u32,
                );
            }
        }
    }

    if let Ok(mut lock) = CURRENT_BLUR_MODE.lock() {
        *lock = mode.to_string();
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn apply_hardware_blur(_window: &tauri::WebviewWindow, mode: &str) -> Result<(), String> {
    let mode = sanitize_blur_mode(mode);
    if let Ok(mut lock) = CURRENT_BLUR_MODE.lock() {
        *lock = mode.to_string();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_blur_mode() {
        assert_eq!(sanitize_blur_mode("Acrylic"), "Acrylic");
        assert_eq!(sanitize_blur_mode("Mica"), "Mica");
        assert_eq!(sanitize_blur_mode("None"), "None");
        assert_eq!(sanitize_blur_mode("UnknownBlur"), "Acrylic");
    }

    #[test]
    fn test_horizontal_offset_state_and_clamping() {
        set_current_x_offset_live(0.0, false);
        assert_eq!(get_current_x_offset(), 0.0);

        set_current_x_offset_live(150.5, false);
        assert_eq!(get_current_x_offset(), 150.5);

        set_current_x_offset_live(-220.25, false);
        assert_eq!(get_current_x_offset(), -220.25);

        // NaN or Infinite should be sanitized to 0.0
        set_current_x_offset_live(f64::NAN, false);
        assert_eq!(get_current_x_offset(), 0.0);

        set_current_x_offset_live(f64::INFINITY, false);
        assert_eq!(get_current_x_offset(), 0.0);

        // Reset to center
        set_current_x_offset_live(0.0, false);
        assert_eq!(get_current_x_offset(), 0.0);
    }
}
