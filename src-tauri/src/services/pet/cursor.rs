//! Lightweight global Win32 cursor tracker for Sakura Island animal eyes.
//!
//! Polls `GetCursorPos` at ~30 Hz only when eye tracking is explicitly enabled,
//! computes a normalized glance vector relative to the left-eye anchor of the
//! `main` pill window, and emits `sakura://cursor-glance` only on visible delta.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};

static EYE_TRACKING_ENABLED: AtomicBool = AtomicBool::new(false);
static EYE_TRACKER_STARTED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct CursorGlancePayload {
    pub x: f64,
    pub y: f64,
}

/// Computes a smooth normalized glance offset in `[-1.0, 1.0]` from cursor
/// coordinates relative to the eyes' screen anchor.
pub fn compute_normalized_glance(
    cursor_x: f64,
    cursor_y: f64,
    anchor_x: f64,
    anchor_y: f64,
    radius_px: f64,
) -> (f64, f64) {
    if !cursor_x.is_finite()
        || !cursor_y.is_finite()
        || !anchor_x.is_finite()
        || !anchor_y.is_finite()
    {
        return (0.0, 0.0);
    }
    let radius = if radius_px.is_finite() && radius_px > 1.0 {
        radius_px
    } else {
        260.0
    };
    let dx = cursor_x - anchor_x;
    let dy = cursor_y - anchor_y;
    let dist = (dx * dx + dy * dy).sqrt();
    if dist < 1.0 {
        return (0.0, 0.0);
    }
    // Smooth saturation curve so nearby movement feels responsive while far
    // corners stay cleanly inside the ocular boundary.
    let norm_mag = (dist / radius).min(1.0);
    let ux = (dx / dist) * norm_mag;
    let uy = (dy / dist) * norm_mag;
    (ux.clamp(-1.0, 1.0), uy.clamp(-1.0, 1.0))
}

#[tauri::command]
pub fn set_eye_tracking_enabled(enabled: bool) -> Result<(), String> {
    EYE_TRACKING_ENABLED.store(enabled, Ordering::Relaxed);
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn start_cursor_eye_tracker(app_handle: tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    if EYE_TRACKER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    let _ = std::thread::Builder::new()
        .name("sakura-cursor-eyes".to_string())
        .spawn(move || {
            let mut last_sent: (f64, f64) = (0.0, 0.0);
            loop {
                if !EYE_TRACKING_ENABLED.load(Ordering::Relaxed) {
                    std::thread::sleep(std::time::Duration::from_millis(120));
                    continue;
                }

                let mut pt = POINT::default();
                let ok = unsafe { GetCursorPos(&mut pt).is_ok() };
                if ok {
                    let (anchor_x, anchor_y) = app_handle
                        .get_webview_window("main")
                        .and_then(|win| {
                            let pos = win.outer_position().ok()?;
                            let size = win.outer_size().ok()?;
                            // Eyes sit on the left slot of the top pill.
                            let eye_x = pos.x as f64 + (size.width as f64 * 0.16).min(38.0);
                            let eye_y = pos.y as f64 + (size.height as f64 * 0.5).min(24.0);
                            Some((eye_x, eye_y))
                        })
                        .unwrap_or((960.0, 20.0));

                    let (gx, gy) = compute_normalized_glance(
                        pt.x as f64,
                        pt.y as f64,
                        anchor_x,
                        anchor_y,
                        320.0,
                    );

                    if (gx - last_sent.0).abs() >= 0.025 || (gy - last_sent.1).abs() >= 0.025 {
                        last_sent = (gx, gy);
                        let _ = app_handle.emit(
                            "sakura://cursor-glance",
                            CursorGlancePayload { x: gx, y: gy },
                        );
                    }
                }

                std::thread::sleep(std::time::Duration::from_millis(33));
            }
        });
}

#[cfg(not(target_os = "windows"))]
pub fn start_cursor_eye_tracker(_app_handle: tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_normalized_glance_bounds_and_directions() {
        let (cx, cy) = compute_normalized_glance(100.0, 20.0, 100.0, 20.0, 300.0);
        assert_eq!((cx, cy), (0.0, 0.0));

        let (rx, ry) = compute_normalized_glance(700.0, 20.0, 100.0, 20.0, 300.0);
        assert!((rx - 1.0).abs() < 1e-6);
        assert!(ry.abs() < 1e-6);

        let (lx, dy) = compute_normalized_glance(-500.0, 620.0, 100.0, 20.0, 300.0);
        assert!((-1.0..0.0).contains(&lx));
        assert!((0.0..=1.0).contains(&dy));
        assert!((lx * lx + dy * dy).sqrt() <= 1.0001);

        let (nx, ny) = compute_normalized_glance(f64::NAN, 0.0, 10.0, 10.0, 300.0);
        assert_eq!((nx, ny), (0.0, 0.0));
    }
}
