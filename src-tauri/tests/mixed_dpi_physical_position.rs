//! Regression coverage for the mixed-DPI positioning fix.
//!
//! `compute_physical_pill_position` must produce physical pixels directly
//! from the physical monitor rect (including `offset * target scale`),
//! instead of logical coordinates that Tauri would rescale by the WINDOW's
//! current scale factor — the confirmed bug produced
//! `physical_actual = intended * (sf_window / sf_target)` during cross-DPI
//! moves and at startup.
//!
//! All tests are platform-independent (pure integer/float math).

use obsidian_island_lib::core::window::compute_physical_pill_position;

type MonitorRect = (i32, i32, i32, i32);
type UniformDpiCase = (MonitorRect, f64, f64, f64);

/// Reference implementation of the PRE-fix computation: logical position in
/// target-monitor space, then Tauri's Logical -> Physical conversion using
/// the WINDOW's current scale factor.
fn legacy_logical_then_scaled(
    monitor_rect: (i32, i32, i32, i32),
    logical_width: f64,
    x_offset: f64,
    sf_target: f64,
    sf_window: f64,
) -> (i32, i32) {
    let (left, top, right, _bottom) = monitor_rect;
    let mx = left as f64 / sf_target;
    let my = top as f64 / sf_target;
    let mw = (right - left) as f64 / sf_target;
    let center_x = mx + mw / 2.0 - logical_width / 2.0;
    let min_x = mx;
    let max_x = (mx + mw - logical_width).max(min_x);
    let x = (center_x + x_offset).clamp(min_x, max_x);
    (
        (x * sf_window).round() as i32,
        (my * sf_window).round() as i32,
    )
}

#[test]
fn uniform_dpi_matches_legacy_up_to_subpixel_rounding() {
    // When sf_window == sf_target the fix must preserve the legacy behavior
    // (identical clamping bounds, at most 1px of rounding drift).
    let cases: [UniformDpiCase; 6] = [
        ((0, 0, 1920, 1080), 140.0, 0.0, 1.0),
        ((0, 0, 3840, 2160), 140.0, 0.0, 2.0),
        ((1920, 0, 5760, 1080), 140.0, 75.0, 1.0),
        ((-1920, 0, 0, 1080), 200.0, -50.0, 1.5),
        ((0, -1080, 2560, 0), 140.0, 300.0, 1.25),
        ((0, 0, 3440, 1440), 320.5, -120.25, 1.5),
    ];
    for (rect, width, offset, sf) in cases {
        let new_pos = compute_physical_pill_position(rect, width, offset, sf);
        let legacy = legacy_logical_then_scaled(rect, width, offset, sf, sf);
        assert!(
            (new_pos.0 - legacy.0).abs() <= 1 && (new_pos.1 - legacy.1).abs() <= 1,
            "uniform-DPI mismatch for rect={rect:?} width={width} offset={offset} sf={sf}: new={new_pos:?} legacy={legacy:?}"
        );
    }
}

#[test]
fn cross_dpi_position_uses_target_scale_not_window_scale() {
    // Target monitor: 3840x1080 physical at 200% (1920x540 logical), right of
    // the primary. The window currently sits on a 100% monitor (sf_window=1).
    let rect = (1920, 0, 5760, 1080);
    let (x, y) = compute_physical_pill_position(rect, 140.0, 0.0, 2.0);
    // Intended physical center: 1920 + (3840 - 140*2) / 2 = 3700.
    assert_eq!((x, y), (3700, 0));

    // The legacy computation produced 1850 physical — off by exactly
    // sf_target / sf_window = 2 — which is the confirmed bug.
    let legacy = legacy_logical_then_scaled(rect, 140.0, 0.0, 2.0, 1.0);
    assert_eq!(legacy.0, 1850);
    assert_eq!(x, legacy.0 * 2);
}

#[test]
fn cross_dpi_offset_is_scaled_by_target_scale() {
    // A logical offset of 100 must become 200 physical pixels at 200% target
    // scale (mirroring the WM_DPICHANGED `offset * scale` math).
    let rect = (1920, 0, 5760, 1080);
    let (centered, _) = compute_physical_pill_position(rect, 140.0, 0.0, 2.0);
    let (shifted, _) = compute_physical_pill_position(rect, 140.0, 100.0, 2.0);
    assert_eq!(shifted - centered, 200);
}

#[test]
fn physical_clamping_bounds_are_preserved() {
    // Uniform DPI: clamp to the monitor's physical bounds.
    let rect = (0, 0, 1920, 1080);
    assert_eq!(
        compute_physical_pill_position(rect, 140.0, 10_000.0, 1.0).0,
        1920 - 140
    );
    assert_eq!(
        compute_physical_pill_position(rect, 140.0, -10_000.0, 1.0).0,
        0
    );

    // Cross-DPI: bounds use the physical window width (logical * sf_target).
    let rect2 = (1920, 0, 5760, 1080);
    assert_eq!(
        compute_physical_pill_position(rect2, 140.0, 10_000.0, 2.0).0,
        5760 - 280
    );
    assert_eq!(
        compute_physical_pill_position(rect2, 140.0, -10_000.0, 2.0).0,
        1920
    );

    // Degenerate case: pill wider than the monitor clamps to the left edge,
    // exactly like the legacy `(max_x).max(min_x)` guard.
    assert_eq!(
        compute_physical_pill_position(rect, 5000.0, 0.0, 1.0),
        legacy_logical_then_scaled(rect, 5000.0, 0.0, 1.0, 1.0)
    );
}

#[test]
fn negative_monitor_origins_and_y_are_physical() {
    // Monitor to the left of the primary.
    assert_eq!(
        compute_physical_pill_position((-1920, 0, 0, 1080), 140.0, 0.0, 1.0),
        (-1030, 0)
    );
    // Monitor above the primary: y is the physical top, never rescaled.
    assert_eq!(
        compute_physical_pill_position((0, -1080, 1920, 0), 140.0, 0.0, 2.0),
        (820, -1080)
    );
}

#[test]
fn invalid_scale_factor_falls_back_to_one() {
    let rect = (0, 0, 1920, 1080);
    let expected = compute_physical_pill_position(rect, 140.0, 0.0, 1.0);
    assert_eq!(
        compute_physical_pill_position(rect, 140.0, 0.0, 0.0),
        expected
    );
    assert_eq!(
        compute_physical_pill_position(rect, 140.0, 0.0, -2.0),
        expected
    );
    assert_eq!(
        compute_physical_pill_position(rect, 140.0, 0.0, f64::NAN),
        expected
    );
}

#[test]
fn startup_on_different_dpi_monitor_positions_in_physical_pixels() {
    // Mirrors core::setup_window: the window is created on the 100% primary
    // while the target monitor is a 200% secondary (3840x2160 physical);
    // pill width 140 logical, saved profile offset 25 logical.
    let secondary = (1920, 0, 5760, 2160);
    let (x, y) = compute_physical_pill_position(secondary, 140.0, 25.0, 2.0);
    // window physical width = 280; center = 1920 + (3840-280)/2 + 50 = 3750.
    assert_eq!((x, y), (3750, 0));

    // Legacy code would have placed the pill at 1875 physical (half the
    // intended x) because Tauri scaled by the window's 100% factor.
    let legacy = legacy_logical_then_scaled(secondary, 140.0, 25.0, 2.0, 1.0);
    assert_eq!(legacy.0, 1875);
}

#[test]
fn physical_rounding_matches_setwindowpos_style_math() {
    // `offset * target scale` is rounded to whole physical pixels, mirroring
    // the WM_DPICHANGED handler (f64::round: half away from zero).
    let rect = (0, 0, 3840, 2160);
    let (centered, _) = compute_physical_pill_position(rect, 140.0, 0.0, 2.0);
    let (half_px, _) = compute_physical_pill_position(rect, 140.0, 0.25, 2.0);
    assert_eq!(half_px, centered + 1); // 0.25 * 2.0 = 0.5 -> 1
    let (below_half, _) = compute_physical_pill_position(rect, 140.0, 0.24, 2.0);
    assert_eq!(below_half, centered); // 0.24 * 2.0 = 0.48 -> 0
}
