//! Géométrie de positionnement de la pilule : recentrage sur le moniteur
//! cible et métriques de drag partagées.
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.

use super::monitor::{get_target_monitor, sync_monitor_rect};
use super::state::{get_current_x_offset, set_current_scale_factor};

/// Computes the pill's top-left position in PHYSICAL pixels on the target
/// monitor, mirroring the raw `SetWindowPos` math of the Win32 subclass
/// `WM_DPICHANGED` handler.
///
/// - `monitor_rect` is `(left, top, right, bottom)` in physical pixels.
/// - `logical_width` is the pill width in logical (DPI-independent) pixels.
/// - `x_offset` is the logical horizontal offset from center.
/// - `scale_factor` is the TARGET monitor's scale factor.
///
/// The result MUST be passed to Tauri as `Position::Physical`. Passing
/// `Position::Logical` makes Tauri rescale by the WINDOW's current scale
/// factor, yielding `physical_actual = intended * (sf_window / sf_target)`
/// during cross-DPI moves, or at startup when the window was created on a
/// different-DPI monitor than the target. When `sf_window == sf_target`
/// (uniform DPI) this matches the legacy logical computation up to
/// sub-pixel rounding, with identical clamping bounds.
pub fn compute_physical_pill_position(
    monitor_rect: (i32, i32, i32, i32),
    logical_width: f64,
    x_offset: f64,
    scale_factor: f64,
) -> (i32, i32) {
    let (left, top, right, _bottom) = monitor_rect;
    let sf = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let width = if logical_width.is_finite() {
        logical_width.max(0.0)
    } else {
        0.0
    };
    let offset = if x_offset.is_finite() { x_offset } else { 0.0 };

    let mon_w = right - left;
    let window_w_phys = (width * sf).round() as i32;
    let offset_px = (offset * sf).round() as i32;
    let center_x = left + (mon_w - window_w_phys) / 2 + offset_px;
    let min_x = left;
    let max_x = (right - window_w_phys).max(min_x);
    let x = center_x.clamp(min_x, max_x);
    (x, top)
}

pub fn recenter_pill(window: &tauri::Window, width: f64) -> Result<(), String> {
    let monitor = get_target_monitor(window)?;
    sync_monitor_rect(&monitor);

    let monitor_size = monitor.size();
    let monitor_pos = monitor.position();
    let sf = monitor.scale_factor();
    let scale_factor = if sf <= 0.0 { 1.0 } else { sf };
    set_current_scale_factor(scale_factor);

    let x_offset = get_current_x_offset();
    // Compute the position directly in physical pixels from the physical
    // monitor rect (offset * target scale included): see
    // compute_physical_pill_position for why Position::Logical is unsafe
    // here during cross-DPI moves.
    let (x, y) = compute_physical_pill_position(
        (
            monitor_pos.x,
            monitor_pos.y,
            monitor_pos.x + monitor_size.width as i32,
            monitor_pos.y + monitor_size.height as i32,
        ),
        width,
        x_offset,
        scale_factor,
    );

    window
        .set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }))
        .map_err(|e| format!("Failed to center: {}", e))?;
    Ok(())
}

#[cfg(desktop)]
pub(crate) fn resolve_drag_metrics(
    window: &tauri::Window,
    width: Option<f64>,
) -> Result<(f64, f64, f64), String> {
    let monitor = get_target_monitor(window)?;
    let monitor_size = monitor.size();
    let sf = monitor.scale_factor();
    let scale_factor = if sf <= 0.0 { 1.0 } else { sf };
    set_current_scale_factor(scale_factor);
    let mw = monitor_size.width as f64 / scale_factor;
    let logical_width = match width {
        Some(w) if w.is_finite() && w > 0.0 => w,
        _ => {
            let size = window
                .outer_size()
                .map_err(|e| format!("Failed to get window size: {}", e))?;
            size.width as f64 / scale_factor
        }
    };
    let max_abs_offset = ((mw - logical_width) / 2.0 - 12.0).max(0.0);
    Ok((scale_factor, logical_width, max_abs_offset))
}
