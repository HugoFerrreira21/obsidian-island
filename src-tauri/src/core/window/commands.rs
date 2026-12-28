//! Commandes IPC transversales de `core::window` : fenêtre de réglages,
//! mode de blur, offset X, resize/center, click-through et positionnement.
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.

#[cfg(desktop)]
use tauri::{Emitter, Manager};

#[cfg(target_os = "windows")]
use windows::Win32::Foundation::HWND;
#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    DWM_WINDOW_CORNER_PREFERENCE,
};

#[cfg(desktop)]
use super::drag::DRAG_ANCHOR;
#[cfg(desktop)]
use super::geometry::recenter_pill;
#[cfg(desktop)]
use super::monitor::get_target_monitor;
#[cfg(target_os = "windows")]
use super::state::apply_hardware_blur;
#[cfg(desktop)]
use super::state::{
    emit_global_event, get_current_x_offset, resolve_pill_window, set_current_scale_factor,
    set_current_x_offset_live,
};
use super::state::{sanitize_blur_mode, CURRENT_BLUR_MODE};
#[cfg(desktop)]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(desktop)]
static SETTINGS_WINDOW_SPAWNING: AtomicBool = AtomicBool::new(false);

pub fn sanitize_settings_category(category: Option<&str>) -> Option<String> {
    let raw = category?;
    let sanitized: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if sanitized.is_empty() {
        None
    } else {
        Some(sanitized)
    }
}

pub fn build_settings_init_script(category: Option<&str>) -> String {
    match sanitize_settings_category(category) {
        Some(cat) => format!(
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings'; window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ = '{}';",
            cat
        ),
        None => "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings';".to_string(),
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn open_settings_window(app: tauri::AppHandle, category: Option<String>) -> Result<(), String> {
    let clean_category = sanitize_settings_category(category.as_deref());

    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(ref cat) = clean_category {
            let _ = app.emit("obsidian://open_settings_category", cat);
        }
        return Ok(());
    }

    if SETTINGS_WINDOW_SPAWNING.swap(true, Ordering::AcqRel) {
        return Ok(());
    }

    let handle = app.clone();
    // WebviewWindowBuilder::build dispatches to the event loop and waits for
    // completion. Calling it on the event-loop thread can deadlock WebView2
    // initialization, so the builder must run on a worker thread.
    let spawn_res = std::thread::Builder::new()
        .name("settings-window".to_string())
        .spawn(move || {
            struct SpawnReset;
            impl Drop for SpawnReset {
                fn drop(&mut self) {
                    SETTINGS_WINDOW_SPAWNING.store(false, Ordering::Release);
                }
            }
            let _reset = SpawnReset;

            if let Some(w) = handle.get_webview_window("settings") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
                if let Some(ref cat) = clean_category {
                    let _ = handle.emit("obsidian://open_settings_category", cat);
                }
                return;
            }

            let init_script = build_settings_init_script(clean_category.as_deref());
            let page_handle = handle.clone();
            let page_category = clean_category.clone();

            let build_res = tauri::WebviewWindowBuilder::new(
                &handle,
                "settings",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .initialization_script(init_script)
            .title("Obsidian Island — Réglages")
            .inner_size(780.0, 560.0)
            .min_inner_size(680.0, 480.0)
            .decorations(false)
            .transparent(false)
            .background_color(tauri::window::Color(8, 8, 13, 255))
            .resizable(true)
            .skip_taskbar(false)
            .always_on_top(false)
            .center()
            // Building a second WebView2 window while it is already visible can
            // leave its Chrome host at 0x0 on Windows. Create it hidden and only
            // show it once the renderer has finished loading and laid out the page.
            .visible(false)
            .on_page_load(move |window, payload| {
                if payload.event() == tauri::webview::PageLoadEvent::Finished {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                    if let Some(ref cat) = page_category {
                        let _ = page_handle.emit("obsidian://open_settings_category", cat);
                    }
                }
            })
            .build();

            match build_res {
                Ok(w) => {
                    // Force an initial layout pass before the page becomes visible.
                    let _ = w.set_size(tauri::Size::Logical(tauri::LogicalSize {
                        width: 780.0,
                        height: 560.0,
                    }));

                    let w_for_close = w.clone();
                    w.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = w_for_close.hide();
                        }
                    });

                    #[cfg(target_os = "windows")]
                    if let Ok(raw_hwnd) = w.hwnd() {
                        let hwnd = HWND(raw_hwnd.0 as _);
                        unsafe {
                            let corner_pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND;
                            let _ = DwmSetWindowAttribute(
                                hwnd,
                                DWMWA_WINDOW_CORNER_PREFERENCE,
                                &corner_pref as *const _ as *const _,
                                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
                            );
                        }
                    }
                }
                Err(error) => {
                    log::error!("Failed to create the settings webview window: {error}");
                }
            }
        });

    if let Err(e) = spawn_res {
        SETTINGS_WINDOW_SPAWNING.store(false, Ordering::Release);
        return Err(format!("Failed to spawn settings window thread: {}", e));
    }

    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn open_settings_window(
    _app: tauri::AppHandle,
    _category: Option<String>,
) -> Result<(), String> {
    Err("Settings window not supported on mobile".to_string())
}

pub fn open_or_focus_settings_window(app: &tauri::AppHandle) -> Result<(), String> {
    open_settings_window(app.clone(), None)
}

#[tauri::command]
pub fn set_window_blur_mode(window: tauri::WebviewWindow, mode: String) -> Result<String, String> {
    let safe_mode = sanitize_blur_mode(&mode);
    #[cfg(target_os = "windows")]
    apply_hardware_blur(&window, safe_mode)?;
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(mut lock) = CURRENT_BLUR_MODE.lock() {
            *lock = safe_mode.to_string();
        }
    }
    Ok(safe_mode.to_string())
}

#[tauri::command]
pub fn get_window_blur_mode() -> Result<String, String> {
    let mode = CURRENT_BLUR_MODE
        .lock()
        .map(|m| m.clone())
        .unwrap_or_else(|_| "None".to_string());
    Ok(mode)
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn set_x_offset(
    window: tauri::Window,
    x_offset: f64,
    persist: Option<bool>,
    width: Option<f64>,
) -> Result<(), String> {
    let pill_window = resolve_pill_window(&window);
    let monitor = get_target_monitor(&pill_window)?;
    let sf = monitor.scale_factor();
    let scale_factor = if !sf.is_finite() || sf <= 0.0 {
        1.0
    } else {
        sf
    };
    set_current_scale_factor(scale_factor);
    let logical_width = match width {
        Some(w) if w.is_finite() && w > 0.0 => w,
        _ => {
            let size = pill_window
                .outer_size()
                .map_err(|e| format!("Failed to get window size: {}", e))?;
            size.width as f64 / scale_factor
        }
    };
    let monitor_logical_w = monitor.size().width as f64 / scale_factor;
    let max_abs_offset = ((monitor_logical_w - logical_width) / 2.0 - 12.0).max(0.0);
    let safe_offset = if x_offset.is_finite() {
        x_offset.clamp(-max_abs_offset, max_abs_offset)
    } else {
        0.0
    };
    set_current_x_offset_live(safe_offset, persist.unwrap_or(false));
    emit_global_event("obsidian://x_offset_updated", get_current_x_offset());
    recenter_pill(&pill_window, logical_width)
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn set_x_offset(
    _window: tauri::Window,
    _x_offset: f64,
    _persist: Option<bool>,
    _width: Option<f64>,
) -> Result<(), String> {
    Err("Window positioning not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn resize_and_center(
    window: tauri::Window,
    width: f64,
    height: f64,
    x_offset: Option<f64>,
) -> Result<(), String> {
    if !width.is_finite() || !height.is_finite() || width <= 0.0 || height <= 0.0 {
        return Err("Invalid dimensions".to_string());
    }
    if let Some(offset) = x_offset {
        set_current_x_offset_live(offset, false);
    }
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize { width, height }))
        .map_err(|e| format!("Failed to resize: {}", e))?;

    let _ = recenter_pill(&window, width);
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn notify_window_width(width: f64) -> Result<(), String> {
    if !width.is_finite() || width <= 0.0 {
        return Err("Invalid width".to_string());
    }
    emit_global_event("obsidian://window_width_updated", width.clamp(1.0, 8192.0));
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn notify_window_width(_width: f64) -> Result<(), String> {
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn resize_and_center(
    _window: tauri::Window,
    _width: f64,
    _height: f64,
    _x_offset: Option<f64>,
) -> Result<(), String> {
    Err("Resize/center not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn set_click_through(window: tauri::Window, ignore: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| format!("Failed to set click-through: {}", e))
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn set_click_through(_window: tauri::Window, _ignore: bool) -> Result<(), String> {
    Err("Click-through not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn resize_window(window: tauri::Window, width: f64, height: f64) -> Result<(), String> {
    if !width.is_finite() || !height.is_finite() || width <= 0.0 || height <= 0.0 {
        return Err("Invalid dimensions".to_string());
    }
    window
        .set_size(tauri::Size::Logical(tauri::LogicalSize { width, height }))
        .map_err(|e| format!("Failed to resize: {}", e))
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn resize_window(_window: tauri::Window, _width: f64, _height: f64) -> Result<(), String> {
    Err("Window resize not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn position_window(window: tauri::Window) -> Result<(), String> {
    if DRAG_ANCHOR
        .lock()
        .map(|guard| guard.is_some())
        .unwrap_or(false)
    {
        return Ok(());
    }
    let monitor = get_target_monitor(&window)?;
    let sf = monitor.scale_factor();
    let scale_factor = if !sf.is_finite() || sf <= 0.0 {
        1.0
    } else {
        sf
    };
    set_current_scale_factor(scale_factor);
    let window_size = window
        .outer_size()
        .map_err(|e| format!("Failed to get window size: {}", e))?;
    let w = window_size.width as f64 / scale_factor;
    recenter_pill(&window, w)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn position_window(_window: tauri::Window) -> Result<(), String> {
    Err("Window positioning not supported on mobile".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_settings_init_script_and_category_sanitization() {
        assert_eq!(
            build_settings_init_script(None),
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings';"
        );
        assert_eq!(
            build_settings_init_script(Some("")),
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings';"
        );
        assert_eq!(
            build_settings_init_script(Some("media")),
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings'; window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ = 'media';"
        );
        assert_eq!(
            build_settings_init_script(Some("media'; alert(1);//")),
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings'; window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ = 'mediaalert1';"
        );
        assert_eq!(
            build_settings_init_script(Some("';--")),
            "window.__OBSIDIAN_ISLAND_WINDOW__ = 'settings';"
        );
    }
}
