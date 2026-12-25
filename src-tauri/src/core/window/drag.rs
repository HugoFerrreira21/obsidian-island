//! Drag horizontal de la pilule : ancre de drag et commandes IPC
//! (`begin_x_drag`, `step_x_drag`, `end_x_drag`).
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.

use std::sync::Mutex;

#[cfg(target_os = "windows")]
use windows::Win32::Foundation::POINT;
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

#[cfg(desktop)]
use super::geometry::{recenter_pill, resolve_drag_metrics};
#[cfg(desktop)]
use super::state::get_current_x_offset;
use super::state::set_current_x_offset_live;

#[derive(Debug, Clone, Copy)]
pub(crate) struct DragAnchor {
    start_cursor_x: i32,
    start_offset: f64,
    scale_factor: f64,
    width: f64,
    max_abs_offset: f64,
}

pub(crate) static DRAG_ANCHOR: Mutex<Option<DragAnchor>> = Mutex::new(None);

/// Offset produced by the drag anchor for a given cursor position: the
/// logical cursor delta is added to the offset captured at drag start, then
/// clamped to the monitor bounds and rounded to whole logical pixels.
#[cfg(desktop)]
pub(crate) fn drag_offset_for_cursor(anchor: &DragAnchor, cursor_x: i32) -> f64 {
    let delta_logical = (cursor_x - anchor.start_cursor_x) as f64 / anchor.scale_factor;
    (anchor.start_offset + delta_logical)
        .clamp(-anchor.max_abs_offset, anchor.max_abs_offset)
        .round()
}

/// Resolves the final offset of a drag session and whether it may be
/// persisted. A cancelled drag (e.g. `pointercancel`) restores the offset
/// captured when the drag began and must never be persisted: intermediate
/// `step_x_drag` calls run with `persist = false`, so settings.json still
/// holds the pre-drag offset and no save may happen here.
#[cfg(desktop)]
pub(crate) fn resolve_end_drag(
    anchor: &DragAnchor,
    cancel: bool,
    cursor_x: Option<i32>,
    current_offset: f64,
) -> (f64, bool) {
    if cancel {
        return (anchor.start_offset, false);
    }
    let offset = match cursor_x {
        Some(cursor_x) => drag_offset_for_cursor(anchor, cursor_x),
        None => current_offset,
    };
    (offset, true)
}

/// Applies the resolved end-of-drag offset to the live state and, for
/// committed drags, to settings.json.
///
/// Delegates to `set_current_x_offset_live`, which always attempts the
/// profile-aware save when `persist` is true (the settings layer dedupes
/// against the persisted values). That unconditional save is required
/// because the last `step_x_drag` normally already moved the live offset to
/// the final cursor position with `persist = false`: gating the save on the
/// live delta would silently drop a typical drag release. Cancelled drags
/// (`persist = false`) only restore the live offset and never save.
pub fn apply_end_drag_offset(final_offset: f64, persist: bool) {
    set_current_x_offset_live(final_offset, persist);
}

#[cfg(target_os = "windows")]
fn get_os_cursor_x() -> Option<i32> {
    let mut pt = POINT::default();
    let ok = unsafe { GetCursorPos(&mut pt) };
    if ok.is_ok() {
        Some(pt.x)
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn get_os_cursor_x() -> Option<i32> {
    None
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn begin_x_drag(window: tauri::Window, width: Option<f64>) -> Result<f64, String> {
    let (scale_factor, logical_width, max_abs_offset) = resolve_drag_metrics(&window, width)?;
    let cursor_x = get_os_cursor_x().ok_or_else(|| "GetCursorPos unavailable".to_string())?;
    let start_offset = get_current_x_offset().clamp(-max_abs_offset, max_abs_offset);
    if let Ok(mut guard) = DRAG_ANCHOR.lock() {
        *guard = Some(DragAnchor {
            start_cursor_x: cursor_x,
            start_offset,
            scale_factor,
            width: logical_width,
            max_abs_offset,
        });
    }
    Ok(start_offset)
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn begin_x_drag(_window: tauri::Window, _width: Option<f64>) -> Result<f64, String> {
    Err("Window drag not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn step_x_drag(window: tauri::Window, persist: Option<bool>) -> Result<Option<f64>, String> {
    let anchor = match DRAG_ANCHOR.lock() {
        Ok(guard) => *guard,
        Err(_) => None,
    };
    let Some(anchor) = anchor else {
        return Ok(None);
    };
    let Some(cursor_x) = get_os_cursor_x() else {
        return Ok(None);
    };
    let next_offset = drag_offset_for_cursor(&anchor, cursor_x);
    set_current_x_offset_live(next_offset, persist.unwrap_or(false));
    recenter_pill(&window, anchor.width)?;
    Ok(Some(next_offset))
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn step_x_drag(_window: tauri::Window, _persist: Option<bool>) -> Result<Option<f64>, String> {
    Err("Window drag not supported on mobile".to_string())
}

#[cfg(desktop)]
#[tauri::command(rename_all = "snake_case")]
pub fn end_x_drag(window: tauri::Window, cancel: Option<bool>) -> Result<f64, String> {
    let anchor = DRAG_ANCHOR.lock().ok().and_then(|mut guard| guard.take());
    let Some(anchor) = anchor else {
        return Ok(get_current_x_offset());
    };
    let (final_offset, persist) = resolve_end_drag(
        &anchor,
        cancel.unwrap_or(false),
        get_os_cursor_x(),
        get_current_x_offset(),
    );
    // `persist` is false for a cancelled drag: the restored anchor offset is
    // applied live and the pill is recentered, but settings.json is left
    // untouched. Committed drags force the profile-aware save even when the
    // live offset already equals the final one (see apply_end_drag_offset).
    apply_end_drag_offset(final_offset, persist);
    recenter_pill(&window, anchor.width)?;
    Ok(final_offset)
}

#[cfg(not(desktop))]
#[tauri::command(rename_all = "snake_case")]
pub fn end_x_drag(_window: tauri::Window, _cancel: Option<bool>) -> Result<f64, String> {
    Err("Window drag not supported on mobile".to_string())
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    fn anchor(start_cursor_x: i32, start_offset: f64) -> DragAnchor {
        DragAnchor {
            start_cursor_x,
            start_offset,
            scale_factor: 1.0,
            width: 140.0,
            max_abs_offset: 500.0,
        }
    }

    #[test]
    fn test_cancelled_drag_restores_anchor_offset_and_never_persists() {
        // Regression: end_x_drag(cancel=true) used to keep the current
        // (dragged) offset and persist it. A cancelled drag must restore the
        // offset captured at drag start and report persist=false so
        // settings.json is left untouched.
        let anchor = anchor(1000, 120.0);
        // The pill was dragged far away from the anchor before cancellation.
        let dragged_offset = 420.0;

        let (offset, persist) = resolve_end_drag(&anchor, true, Some(1500), dragged_offset);
        assert_eq!(offset, 120.0, "cancel must restore the anchor start offset");
        assert!(!persist, "a cancelled drag must never be persisted");

        // Cursor position is irrelevant when cancelling, even if unavailable.
        let (offset, persist) = resolve_end_drag(&anchor, true, None, dragged_offset);
        assert_eq!(offset, 120.0);
        assert!(!persist);

        // Cancelling with no net movement is still a no-op restore.
        let (offset, persist) = resolve_end_drag(&anchor, true, Some(1000), 120.0);
        assert_eq!(offset, 120.0);
        assert!(!persist);
    }

    #[test]
    fn test_committed_drag_uses_cursor_delta_and_persists() {
        let anchor = anchor(1000, 120.0);

        let (offset, persist) = resolve_end_drag(&anchor, false, Some(1150), 120.0);
        assert!(persist, "a committed drag must be persisted");
        assert_eq!(offset, 270.0);

        // Without a cursor reading the live offset is kept and persisted.
        let (offset, persist) = resolve_end_drag(&anchor, false, None, 333.0);
        assert!(persist);
        assert_eq!(offset, 333.0);
    }

    #[test]
    fn test_drag_offset_for_cursor_clamps_rounds_and_scales() {
        let mut scaled = anchor(0, 0.0);
        scaled.scale_factor = 2.0;
        // 101 physical px at 200% => 50.5 logical px => rounds to 51 (round
        // half away from zero).
        assert_eq!(drag_offset_for_cursor(&scaled, 101), 51.0);
        assert_eq!(drag_offset_for_cursor(&scaled, -101), -51.0);

        let anchor = anchor(0, 100.0);
        // Clamped to +/- max_abs_offset.
        assert_eq!(drag_offset_for_cursor(&anchor, 10_000), 500.0);
        assert_eq!(drag_offset_for_cursor(&anchor, -10_000), -500.0);
        // Rounded to whole logical pixels.
        assert_eq!(drag_offset_for_cursor(&anchor, 25), 125.0);
    }
}
