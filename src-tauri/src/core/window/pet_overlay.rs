//! Dedicated transparent, always-on-top, multi-monitor click-through overlay
//! window (`pet_overlay`) for Sakura Island's roaming desktop companion.
//!
//! Uses a dedicated Win32 `WM_NCHITTEST` subclass evaluating dynamic logical
//! hit-test rectangles (`OverlayHitRect`) so every pixel outside the companion,
//! thrown toy, or open right-click menu remains 100% click-through.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;

#[cfg(desktop)]
use tauri::Manager;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct OverlayHitRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

static PET_OVERLAY_HIT_RECTS: RwLock<Vec<OverlayHitRect>> = RwLock::new(Vec::new());
static PET_OVERLAY_SCALE_FACTOR: AtomicU64 = AtomicU64::new(0);

fn get_pet_overlay_scale_factor() -> f64 {
    let bits = PET_OVERLAY_SCALE_FACTOR.load(Ordering::Relaxed);
    if bits == 0 {
        1.0
    } else {
        f64::from_bits(bits)
    }
}

fn set_pet_overlay_scale_factor(scale: f64) {
    let safe = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    PET_OVERLAY_SCALE_FACTOR.store(safe.to_bits(), Ordering::Relaxed);
}

/// Evaluates whether a client-space logical point hits any active interactive
/// rectangle in `pet_overlay`. Returns `1` (HTCLIENT) on hit, `-1`
/// (HTTRANSPARENT) otherwise.
pub fn evaluate_overlay_hit_point(cx: f64, cy: f64, rects: &[OverlayHitRect]) -> i32 {
    if !cx.is_finite() || !cy.is_finite() {
        return -1;
    }
    for rect in rects {
        if !rect.x.is_finite()
            || !rect.y.is_finite()
            || !rect.width.is_finite()
            || !rect.height.is_finite()
            || rect.width <= 0.0
            || rect.height <= 0.0
        {
            continue;
        }
        if cx >= rect.x && cx <= rect.x + rect.width && cy >= rect.y && cy <= rect.y + rect.height {
            return 1;
        }
    }
    -1
}

#[tauri::command]
pub fn set_pet_overlay_hit_rects(rects: Vec<OverlayHitRect>) -> Result<(), String> {
    let bounded: Vec<OverlayHitRect> = rects.into_iter().take(16).collect();
    if let Ok(mut lock) = PET_OVERLAY_HIT_RECTS.write() {
        *lock = bounded;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
const SAKURA_PET_SUBCLASS_ID: usize = 0x5341_4B50; // ASCII 'SAKP'

#[cfg(target_os = "windows")]
unsafe extern "system" fn pet_overlay_subclass_proc(
    hwnd: windows::Win32::Foundation::HWND,
    umsg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
    uidsubclass: usize,
    _dwrefdata: usize,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::Foundation::{LRESULT, POINT};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        HTCLIENT, HTTRANSPARENT, WM_DESTROY, WM_DPICHANGED, WM_NCHITTEST,
    };

    match umsg {
        WM_NCHITTEST => {
            let (screen_x, screen_y) = super::hit_test::unpack_nchittest_lparam(lparam.0);
            let mut pt = POINT {
                x: screen_x,
                y: screen_y,
            };
            if !ScreenToClient(hwnd, &mut pt).as_bool() {
                return DefSubclassProc(hwnd, umsg, wparam, lparam);
            }
            let scale = get_pet_overlay_scale_factor();
            let cx = pt.x as f64 / scale;
            let cy = pt.y as f64 / scale;
            let hit = PET_OVERLAY_HIT_RECTS
                .read()
                .map(|rects| evaluate_overlay_hit_point(cx, cy, &rects))
                .unwrap_or(-1);
            if hit == 1 {
                LRESULT(HTCLIENT as isize)
            } else {
                LRESULT(HTTRANSPARENT as isize)
            }
        }
        WM_DPICHANGED => {
            let new_dpi = (wparam.0 as u32 & 0xFFFF) as f64;
            if new_dpi > 0.0 {
                set_pet_overlay_scale_factor(new_dpi / 96.0);
            }
            DefSubclassProc(hwnd, umsg, wparam, lparam)
        }
        WM_DESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(pet_overlay_subclass_proc), uidsubclass);
            DefSubclassProc(hwnd, umsg, wparam, lparam)
        }
        _ => DefSubclassProc(hwnd, umsg, wparam, lparam),
    }
}

#[cfg(desktop)]
fn position_pet_overlay_on_monitor(
    win: &tauri::WebviewWindow,
    monitor_index: Option<usize>,
) -> Result<(), String> {
    let raw_win: tauri::Window = win.as_ref().window();
    let monitors = crate::services::pet::enumerate_desktop_monitors(&raw_win);
    let target = monitor_index
        .and_then(|idx| monitors.get(idx))
        .or_else(|| monitors.iter().find(|m| m.is_primary))
        .or_else(|| monitors.first());

    let Some(mon) = target else {
        return Err("No desktop monitor available".to_string());
    };

    let phys_w = (mon.work_right - mon.work_left).max(320) as u32;
    let phys_h = (mon.work_bottom - mon.work_top).max(240) as u32;
    set_pet_overlay_scale_factor(mon.scale_factor);

    let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
        x: mon.work_left,
        y: mon.work_top,
    }));
    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: phys_w,
        height: phys_h,
    }));
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn open_pet_overlay(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("pet_overlay") {
        let _ = position_pet_overlay_on_monitor(&existing, None);
        let _ = existing.show();
        let _ = existing.set_always_on_top(true);
        return Ok(());
    }

    let handle = app.clone();
    std::thread::Builder::new()
        .name("sakura-pet-overlay".to_string())
        .spawn(move || {
            if let Some(existing) = handle.get_webview_window("pet_overlay") {
                let _ = position_pet_overlay_on_monitor(&existing, None);
                let _ = existing.show();
                let _ = existing.set_always_on_top(true);
                return;
            }

            let build_res = tauri::WebviewWindowBuilder::new(
                &handle,
                "pet_overlay",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .initialization_script("window.__SAKURA_ISLAND_WINDOW__ = 'pet_overlay';")
            .title("Sakura Island — Compagnon Bureau")
            .inner_size(1280.0, 720.0)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .visible(false)
            .on_page_load(move |window, payload| {
                if payload.event() == tauri::webview::PageLoadEvent::Finished {
                    let _ = position_pet_overlay_on_monitor(&window, None);
                    let _ = window.show();
                    let _ = window.set_always_on_top(true);
                }
            })
            .build();

            match build_res {
                Ok(w) => {
                    let _ = position_pet_overlay_on_monitor(&w, None);
                    #[cfg(target_os = "windows")]
                    if let Ok(raw_hwnd) = w.hwnd() {
                        let hwnd = windows::Win32::Foundation::HWND(raw_hwnd.0 as _);
                        unsafe {
                            let _ = windows::Win32::UI::Shell::SetWindowSubclass(
                                hwnd,
                                Some(pet_overlay_subclass_proc),
                                SAKURA_PET_SUBCLASS_ID,
                                0,
                            );
                        }
                    }

                    let w_for_close = w.clone();
                    w.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = w_for_close.hide();
                        }
                    });
                }
                Err(error) => {
                    log::error!("Failed to create pet_overlay window: {error}");
                }
            }
        })
        .map_err(|e| format!("Failed to spawn pet overlay thread: {e}"))?;

    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn open_pet_overlay(_app: tauri::AppHandle) -> Result<(), String> {
    Err("Desktop pet overlay is not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn close_pet_overlay(app: tauri::AppHandle) -> Result<(), String> {
    if let Ok(mut lock) = PET_OVERLAY_HIT_RECTS.write() {
        lock.clear();
    }
    if let Some(w) = app.get_webview_window("pet_overlay") {
        let _ = w.hide();
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn close_pet_overlay(_app: tauri::AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn move_pet_overlay_to_monitor(
    app: tauri::AppHandle,
    monitor_index: usize,
) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("pet_overlay") {
        position_pet_overlay_on_monitor(&w, Some(monitor_index))?;
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn move_pet_overlay_to_monitor(
    _app: tauri::AppHandle,
    _monitor_index: usize,
) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_overlay_hit_rects_click_through() {
        let rects = vec![
            OverlayHitRect {
                x: 100.0,
                y: 200.0,
                width: 96.0,
                height: 96.0,
            },
            OverlayHitRect {
                x: 400.0,
                y: 500.0,
                width: 40.0,
                height: 40.0,
            },
        ];

        assert_eq!(evaluate_overlay_hit_point(150.0, 250.0, &rects), 1);
        assert_eq!(evaluate_overlay_hit_point(420.0, 520.0, &rects), 1);
        assert_eq!(evaluate_overlay_hit_point(50.0, 50.0, &rects), -1);
        assert_eq!(evaluate_overlay_hit_point(300.0, 300.0, &rects), -1);
        assert_eq!(evaluate_overlay_hit_point(f64::NAN, 250.0, &rects), -1);
        assert_eq!(evaluate_overlay_hit_point(150.0, 250.0, &[]), -1);
    }
}
