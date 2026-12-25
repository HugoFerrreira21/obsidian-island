//! Sous-classe Win32 de la fenêtre principale : `WM_NCHITTEST` (hit-test
//! transparent), `WM_DPICHANGED`, `WM_DISPLAYCHANGE` et `WM_DESTROY`.
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.
//! Module compilé uniquement sur Windows.

use tauri::{Emitter, Manager};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromRect, ScreenToClient, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClientRect, SetWindowPos, HTCLIENT, HTTRANSPARENT, SWP_NOACTIVATE, SWP_NOZORDER, WM_DESTROY,
    WM_DISPLAYCHANGE, WM_DPICHANGED, WM_NCHITTEST,
};

use super::hit_test::{evaluate_client_point, unpack_nchittest_lparam, HIT_TEST_SHAPE};
use super::monitor::{
    apply_monitor_profile_to_window, sync_monitor_profile_from_raw, MonitorProfileChangedPayload,
};
use super::state::{
    get_current_scale_factor, get_current_x_offset, set_current_scale_factor,
    set_current_x_offset_live, WINDOW_APP_HANDLE,
};

#[cfg(target_os = "windows")]
pub const OBSIDIAN_SUBCLASS_ID: usize = 0x4F42_5349; // ASCII 'OBSI'

#[cfg(target_os = "windows")]
unsafe extern "system" fn window_subclass_proc(
    hwnd: HWND,
    umsg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    uidsubclass: usize,
    _dwrefdata: usize,
) -> LRESULT {
    match umsg {
        WM_NCHITTEST => {
            let (screen_x, screen_y) = unpack_nchittest_lparam(lparam.0);
            let mut pt = POINT {
                x: screen_x,
                y: screen_y,
            };
            if !ScreenToClient(hwnd, &mut pt).as_bool() {
                return DefSubclassProc(hwnd, umsg, wparam, lparam);
            }
            let scale = get_current_scale_factor();
            let shape = HIT_TEST_SHAPE.read().map(|s| *s).unwrap_or_default();
            let mut rect = RECT::default();
            let _ = GetClientRect(hwnd, &mut rect);
            let client_logical_w = (rect.right - rect.left) as f64 / scale;
            let x_offset = shape.x_offset.unwrap_or_else(|| {
                if client_logical_w > shape.width {
                    (client_logical_w - shape.width) / 2.0
                } else {
                    0.0
                }
            });
            let cx = (pt.x as f64 / scale) - x_offset;
            let cy = pt.y as f64 / scale;
            let hit = evaluate_client_point(cx, cy, &shape);
            if hit == 1 {
                LRESULT(HTCLIENT as isize)
            } else {
                LRESULT(HTTRANSPARENT as isize)
            }
        }
        WM_DPICHANGED => {
            let new_dpi = (wparam.0 as u32 & 0xFFFF) as f64;
            let scale_factor = if new_dpi > 0.0 { new_dpi / 96.0 } else { 1.0 };
            set_current_scale_factor(scale_factor);

            let suggested_rect = *(lparam.0 as *const RECT);
            let suggested_w = suggested_rect.right - suggested_rect.left;
            let suggested_h = suggested_rect.bottom - suggested_rect.top;

            let hmonitor = MonitorFromRect(&suggested_rect, MONITOR_DEFAULTTONEAREST);
            // MONITORINFOEXW (not MONITORINFO) so `szDevice` is filled: the
            // device name is required to rebuild the same profile key that
            // the `tauri::Monitor`-based paths produce. Without it, a
            // mixed-DPI move would keep the previous monitor's profile key
            // and later offset persistence would corrupt that profile.
            let mut mi = MONITORINFOEXW::default();
            mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;

            let (target_x, target_y, profile_event) =
                if GetMonitorInfoW(hmonitor, &mut mi.monitorInfo).as_bool() {
                    let rc = &mi.monitorInfo.rcMonitor;
                    let dev_len = mi
                        .szDevice
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(mi.szDevice.len());
                    let device_name = String::from_utf16_lossy(&mi.szDevice[..dev_len]);

                    // Sync rect + profile key + monitor name BEFORE any offset
                    // is read or persisted, so offset writes land in the new
                    // monitor's profile bucket.
                    let profile_key = sync_monitor_profile_from_raw(
                        &device_name,
                        rc.left,
                        rc.top,
                        rc.right,
                        rc.bottom,
                        scale_factor,
                    );

                    let mon_w = rc.right - rc.left;
                    // Load the offset saved for the NEW profile (falling back
                    // to the current live offset) instead of reusing the
                    // previous profile's offset.
                    let saved_offset = crate::core::settings::get_window_x_offset_for_profile(
                        Some(profile_key.as_str()),
                    )
                    .unwrap_or_else(get_current_x_offset);
                    let monitor_logical_w = mon_w as f64 / scale_factor;
                    let pill_logical_w = suggested_w as f64 / scale_factor;
                    let max_abs_offset =
                        ((monitor_logical_w - pill_logical_w) / 2.0 - 12.0).max(0.0);
                    let clamped_offset = saved_offset.clamp(-max_abs_offset, max_abs_offset);
                    // Live-update only: persisting here would rewrite settings
                    // in the middle of a DPI transition; the profile key is
                    // now correct for any future drag persistence.
                    set_current_x_offset_live(clamped_offset, false);

                    let offset_px = (clamped_offset * scale_factor).round() as i32;
                    let center_x = rc.left + (mon_w - suggested_w) / 2 + offset_px;
                    let min_x = rc.left;
                    let max_x = (rc.right - suggested_w).max(min_x);
                    let clamped_x = center_x.clamp(min_x, max_x);
                    let top_y = rc.top;
                    let payload = MonitorProfileChangedPayload {
                        profile_key,
                        x_offset: clamped_offset,
                        monitor_name: if device_name.trim().is_empty() {
                            None
                        } else {
                            Some(device_name.clone())
                        },
                    };
                    (clamped_x, top_y, Some(payload))
                } else {
                    (suggested_rect.left, suggested_rect.top, None)
                };

            let _ = SetWindowPos(
                hwnd,
                HWND(std::ptr::null_mut()),
                target_x,
                target_y,
                suggested_w,
                suggested_h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );

            // The live offset changed to the new profile's saved value: notify
            // the frontend through the same event contract that
            // `apply_monitor_profile_to_window` uses, so its horizontal-offset
            // state does not go stale after a mixed-DPI move.
            if let Some(payload) = profile_event {
                if let Some(app_handle) = WINDOW_APP_HANDLE.get() {
                    let _ = app_handle.emit("monitor-profile-changed", payload);
                }
            }
            LRESULT(0)
        }
        WM_DISPLAYCHANGE => {
            schedule_display_change_refresh();
            DefSubclassProc(hwnd, umsg, wparam, lparam)
        }
        WM_DESTROY => {
            let _ = RemoveWindowSubclass(hwnd, Some(window_subclass_proc), uidsubclass);
            DefSubclassProc(hwnd, umsg, wparam, lparam)
        }
        _ => DefSubclassProc(hwnd, umsg, wparam, lparam),
    }
}

#[cfg(target_os = "windows")]
fn schedule_display_change_refresh() {
    if let Some(app_handle) = WINDOW_APP_HANDLE.get() {
        let handle = app_handle.clone();
        let _ = app_handle.run_on_main_thread(move || {
            let main_window = handle
                .get_webview_window("main")
                .or_else(|| handle.webview_windows().values().next().cloned());
            if let Some(wv) = main_window {
                let win: tauri::Window = wv.as_ref().window();
                let _ = apply_monitor_profile_to_window(&win, None);
            }
        });
    }
}

#[cfg(target_os = "windows")]
pub fn setup_window_subclass(hwnd: HWND) {
    unsafe {
        let success = SetWindowSubclass(hwnd, Some(window_subclass_proc), OBSIDIAN_SUBCLASS_ID, 0);
        if success.as_bool() {
            log::info!("Win32 WM_NCHITTEST subclass attached successfully");
        } else {
            log::warn!("SetWindowSubclass failed to attach");
        }
    }
}
