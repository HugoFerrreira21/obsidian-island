// src-tauri/tests/empirical_m2_challenge.rs
// Empirical Challenger stress-test harness for Milestone 2 (DWM Acrylic Blur & Win32 Hit-Testing)

use pillar_lib::{
    evaluate_client_point, get_current_scale_factor, sanitize_blur_mode, set_current_scale_factor,
    update_hit_test_shape, HitTestShape,
};
use std::sync::{Arc, Barrier};
use std::thread;

// =============================================================================
// 1. WM_NCHITTEST Coordinate Unpacking Oracle & Multi-Monitor Negative Coords
// =============================================================================

/// Independent bit-level unpacker reproducing Win32 GET_X_LPARAM / GET_Y_LPARAM
fn unpack_nchittest_lparam(lparam: isize) -> (i32, i32) {
    let screen_x = (lparam as i16) as i32;
    let screen_y = ((lparam >> 16) as i16) as i32;
    (screen_x, screen_y)
}

fn pack_coords_to_lparam(x: i16, y: i16, high_noise: u32) -> isize {
    let low_dword = ((y as u16 as u32) << 16) | (x as u16 as u32);
    let full_64 = ((high_noise as u64) << 32) | (low_dword as u64);
    full_64 as isize
}

#[test]
fn empirical_test_nchittest_unpack_negative_secondary_monitor() {
    // Test negative coordinates representing a secondary monitor situated to the left or above
    let test_cases: Vec<(i16, i16)> = vec![
        (-1920, 0),       // 1080p monitor directly to left
        (-3840, -2160),   // 4k monitor top-left
        (-1, -1),         // Boundary just left/above origin
        (0, 0),           // Origin
        (1920, 1080),     // Primary 1080p bottom-right
        (3840, 2160),     // Primary 4k bottom-right
        (-32768, -32768), // Extreme minimum signed 16-bit
        (32767, 32767),   // Extreme maximum signed 16-bit
        (-1440, 900),     // Mixed negative X, positive Y
        (1920, -1080),    // Mixed positive X, negative Y
    ];

    let noise_patterns: Vec<u32> = vec![0x0000_0000, 0xFFFF_FFFF, 0xDEAD_BEEF, 0x1234_5678];

    for &(x, y) in &test_cases {
        for &noise in &noise_patterns {
            let lparam = pack_coords_to_lparam(x, y, noise);
            let (unpacked_x, unpacked_y) = unpack_nchittest_lparam(lparam);

            assert_eq!(
                unpacked_x, x as i32,
                "Failed to unpack X coordinate {} with high noise 0x{:08X}",
                x, noise
            );
            assert_eq!(
                unpacked_y, y as i32,
                "Failed to unpack Y coordinate {} with high noise 0x{:08X}",
                y, noise
            );
        }
    }
}

// =============================================================================
// 2. Euclidean Corner Arc Mathematical Oracle & Quadrant Verification
// =============================================================================

#[test]
fn empirical_test_euclidean_corner_arcs_exact_capsule() {
    // Standard idle capsule: width=140, height=34, radius=17, top_offset=0
    let capsule = HitTestShape {
        width: 140.0,
        height: 34.0,
        border_radius: 17.0,
        top_offset: 0.0,
        x_offset: None,
    };

    // 1. Center of island body -> must be HTCLIENT (1)
    assert_eq!(evaluate_client_point(70.0, 17.0, &capsule), 1);

    // 2. Corner tips (outside the arc) -> must be HTTRANSPARENT (-1)
    // Top-left corner box (0,0): dx=-17, dy=-17 -> 289+289 = 578 > 289
    assert_eq!(evaluate_client_point(0.0, 0.0, &capsule), -1);
    // Top-right corner box (140,0): dx=17, dy=-17 -> 578 > 289
    assert_eq!(evaluate_client_point(140.0, 0.0, &capsule), -1);
    // Bottom-left corner box (0,34): dx=-17, dy=17 -> 578 > 289
    assert_eq!(evaluate_client_point(0.0, 34.0, &capsule), -1);
    // Bottom-right corner box (140,34): dx=17, dy=17 -> 578 > 289
    assert_eq!(evaluate_client_point(140.0, 34.0, &capsule), -1);

    // 3. Equator points on the apex of semicircles:
    // Left equator: cx=0, cy=17. dx=-17, dy=0 -> dx^2+dy^2 = 289 <= 289 -> HTCLIENT
    assert_eq!(evaluate_client_point(0.0, 17.0, &capsule), 1);
    // Right equator: cx=140, cy=17. dx=17, dy=0 -> dx^2+dy^2 = 289 <= 289 -> HTCLIENT
    assert_eq!(evaluate_client_point(140.0, 17.0, &capsule), 1);

    // 4. Mathematical perimeter sweep along 45 degree diagonals
    // For top-left corner: center is at (17, 17).
    // Vector at 45 deg: dx = -17 / sqrt(2), dy = -17 / sqrt(2) ~= -12.0208
    let r = 17.0;
    let offset_45 = r / std::f64::consts::SQRT_2;
    let cx_on_arc = r - offset_45;
    let cy_on_arc = r - offset_45;

    // Inside the arc by epsilon -> HTCLIENT
    assert_eq!(
        evaluate_client_point(cx_on_arc + 0.01, cy_on_arc + 0.01, &capsule),
        1,
        "Point slightly inside 45-deg arc must return HTCLIENT"
    );
    // Outside the arc by epsilon -> HTTRANSPARENT
    assert_eq!(
        evaluate_client_point(cx_on_arc - 0.01, cy_on_arc - 0.01, &capsule),
        -1,
        "Point slightly outside 45-deg arc must return HTTRANSPARENT"
    );

    // Top-right corner 45 degree diagonal:
    let tr_cx_arc = (140.0 - r) + offset_45;
    let tr_cy_arc = r - offset_45;
    assert_eq!(
        evaluate_client_point(tr_cx_arc - 0.01, tr_cy_arc + 0.01, &capsule),
        1,
        "Point slightly inside top-right 45-deg arc must return HTCLIENT"
    );
    assert_eq!(
        evaluate_client_point(tr_cx_arc + 0.01, tr_cy_arc - 0.01, &capsule),
        -1,
        "Point slightly outside top-right 45-deg arc must return HTTRANSPARENT"
    );

    // Bottom-left corner 45 degree diagonal:
    let bl_cx_arc = r - offset_45;
    let bl_cy_arc = (34.0 - r) + offset_45;
    assert_eq!(
        evaluate_client_point(bl_cx_arc + 0.01, bl_cy_arc - 0.01, &capsule),
        1,
        "Point slightly inside bottom-left 45-deg arc must return HTCLIENT"
    );
    assert_eq!(
        evaluate_client_point(bl_cx_arc - 0.01, bl_cy_arc + 0.01, &capsule),
        -1,
        "Point slightly outside bottom-left 45-deg arc must return HTTRANSPARENT"
    );

    // Bottom-right corner 45 degree diagonal:
    let br_cx_arc = (140.0 - r) + offset_45;
    let br_cy_arc = (34.0 - r) + offset_45;
    assert_eq!(
        evaluate_client_point(br_cx_arc - 0.01, br_cy_arc - 0.01, &capsule),
        1,
        "Point slightly inside bottom-right 45-deg arc must return HTCLIENT"
    );
    assert_eq!(
        evaluate_client_point(br_cx_arc + 0.01, br_cy_arc + 0.01, &capsule),
        -1,
        "Point slightly outside bottom-right 45-deg arc must return HTTRANSPARENT"
    );
}

// =============================================================================
// 3. Expanded Island Rounded Rectangle & Top Offset Stress
// =============================================================================

#[test]
fn empirical_test_expanded_island_with_top_offset() {
    // Expanded island: 388x236, border_radius 28, top_offset 12
    let expanded = HitTestShape {
        width: 388.0,
        height: 236.0,
        border_radius: 28.0,
        top_offset: 12.0,
        x_offset: None,
    };

    // Buffer zone above island (cy < 12.0) must be HTTRANSPARENT
    for cy in [0.0, 5.0, 11.99] {
        assert_eq!(
            evaluate_client_point(194.0, cy, &expanded),
            -1,
            "Top buffer zone cy={} must return HTTRANSPARENT",
            cy
        );
    }

    // Inside top edge at center (cy = 12.0) -> HTCLIENT
    assert_eq!(evaluate_client_point(194.0, 12.0, &expanded), 1);

    // Inside bottom edge at center (cy = 12.0 + 236.0 = 248.0) -> HTCLIENT
    assert_eq!(evaluate_client_point(194.0, 248.0, &expanded), 1);

    // Below bottom edge (cy = 248.01) -> HTTRANSPARENT
    assert_eq!(evaluate_client_point(194.0, 248.01, &expanded), -1);

    // Center of expanded window -> HTCLIENT
    assert_eq!(evaluate_client_point(194.0, 130.0, &expanded), 1);

    // Far outside coordinates -> HTTRANSPARENT
    assert_eq!(evaluate_client_point(-500.0, 130.0, &expanded), -1);
    assert_eq!(evaluate_client_point(1000.0, 130.0, &expanded), -1);
    assert_eq!(evaluate_client_point(194.0, -200.0, &expanded), -1);
    assert_eq!(evaluate_client_point(194.0, 800.0, &expanded), -1);
}

// =============================================================================
// 4. Extreme, Degenerate & Adversarial Dimensions
// =============================================================================

#[test]
fn empirical_test_degenerate_shapes_and_adversarial_inputs() {
    // 1. Zero dimensions
    let zero = HitTestShape {
        width: 0.0,
        height: 0.0,
        border_radius: 0.0,
        top_offset: 0.0,
        x_offset: None,
    };
    assert_eq!(evaluate_client_point(0.0, 0.0, &zero), -1);
    assert_eq!(evaluate_client_point(10.0, 10.0, &zero), -1);

    // 2. Negative dimensions
    let neg = HitTestShape {
        width: -100.0,
        height: -50.0,
        border_radius: -10.0,
        top_offset: -20.0,
        x_offset: None,
    };
    assert_eq!(evaluate_client_point(0.0, 0.0, &neg), -1);
    assert_eq!(evaluate_client_point(-10.0, -10.0, &neg), -1);

    // 3. Huge dimensions (e.g. 100,000 x 50,000)
    let huge = HitTestShape {
        width: 100_000.0,
        height: 50_000.0,
        border_radius: 1_000.0,
        top_offset: 500.0,
        x_offset: None,
    };
    assert_eq!(evaluate_client_point(50_000.0, 25_000.0, &huge), 1);
    assert_eq!(evaluate_client_point(100_001.0, 25_000.0, &huge), -1);

    // 4. Tiny sub-pixel shape
    let tiny = HitTestShape {
        width: 1.0,
        height: 1.0,
        border_radius: 0.5,
        top_offset: 0.0,
        x_offset: None,
    };
    assert_eq!(evaluate_client_point(0.5, 0.5, &tiny), 1);
    assert_eq!(evaluate_client_point(1.5, 0.5, &tiny), -1);

    // 5. Border radius exceeding half of smallest dimension must be capped
    let over_radius = HitTestShape {
        width: 100.0,
        height: 40.0,
        border_radius: 999.0,
        top_offset: 0.0,
        x_offset: None,
    };
    let norm = over_radius.normalized();
    assert_eq!(norm.border_radius, 20.0);
    // Center is inside
    assert_eq!(evaluate_client_point(50.0, 20.0, &over_radius), 1);
}

// =============================================================================
// 5. Blur Mode Sanitization Exhaustive Permutations
// =============================================================================

#[test]
fn empirical_test_sanitize_blur_mode_exhaustive() {
    // Valid standard modes
    assert_eq!(sanitize_blur_mode("Acrylic"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Mica"), "Mica");
    assert_eq!(sanitize_blur_mode("None"), "None");

    // Case sensitivity checks -> must fallback to Acrylic
    assert_eq!(sanitize_blur_mode("acrylic"), "Acrylic");
    assert_eq!(sanitize_blur_mode("ACRYLIC"), "Acrylic");
    assert_eq!(sanitize_blur_mode("mica"), "Acrylic");
    assert_eq!(sanitize_blur_mode("none"), "Acrylic");

    // Empty and malformed inputs -> must fallback to Acrylic
    assert_eq!(sanitize_blur_mode(""), "Acrylic");
    assert_eq!(sanitize_blur_mode("   "), "Acrylic");
    assert_eq!(sanitize_blur_mode("null"), "Acrylic");
    assert_eq!(sanitize_blur_mode("undefined"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Vibrancy"), "Acrylic");
    assert_eq!(sanitize_blur_mode("BlurBehind"), "Acrylic");
    assert_eq!(sanitize_blur_mode("Transparent"), "Acrylic");
    assert_eq!(sanitize_blur_mode("\0"), "Acrylic");

    // Extremely long string
    let long_str = "A".repeat(100_000);
    assert_eq!(sanitize_blur_mode(&long_str), "Acrylic");
}

// =============================================================================
// 6. Scale Factor & Atomic Thread Safety Stress
// =============================================================================

#[test]
fn empirical_test_scale_factor_atomic_and_multi_threaded_stress() {
    // Safe fallback on zero or negative scale factors
    set_current_scale_factor(0.0);
    assert_eq!(get_current_scale_factor(), 1.0);

    set_current_scale_factor(-1.5);
    assert_eq!(get_current_scale_factor(), 1.0);

    // Standard scale factors
    set_current_scale_factor(1.25);
    assert_eq!(get_current_scale_factor(), 1.25);

    set_current_scale_factor(1.50);
    assert_eq!(get_current_scale_factor(), 1.50);

    set_current_scale_factor(2.00);
    assert_eq!(get_current_scale_factor(), 2.00);

    // Multi-threaded concurrent reads & updates
    const THREAD_COUNT: usize = 8;
    const ITER_COUNT: usize = 500;
    let barrier = Arc::new(Barrier::new(THREAD_COUNT));
    let mut handles = Vec::new();

    for t in 0..THREAD_COUNT {
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            b.wait();
            for i in 0..ITER_COUNT {
                let factor = 1.0 + ((t * 10 + i) % 4) as f64 * 0.25;
                set_current_scale_factor(factor);
                let current = get_current_scale_factor();
                assert!((1.0..=2.5).contains(&current));

                // Concurrently update hit test shape
                let shape = HitTestShape {
                    width: 140.0 + (i as f64),
                    height: 34.0,
                    border_radius: 17.0,
                    top_offset: 0.0,
                    x_offset: None,
                };
                update_hit_test_shape(shape);
                let hit = evaluate_client_point(70.0, 17.0, &shape);
                assert_eq!(hit, 1);
            }
        }));
    }

    for h in handles {
        h.join().expect("Concurrent stress thread panicked");
    }

    // Reset to 1.0 for cleanly finished test run
    set_current_scale_factor(1.0);
}

// =============================================================================
// 7. Dynamic Shape Centering Arithmetic (x_offset simulation)
// =============================================================================

#[test]
fn empirical_test_dynamic_shape_centering_math() {
    // Simulate window_subclass_proc centering math:
    // client_logical_w = client_pixel_w / scale
    // x_offset = shape.x_offset.unwrap_or((client_logical_w - shape.width) / 2.0)
    // cx = (screen_pt_x / scale) - x_offset

    let scale = 1.5;
    let client_pixel_w = 675.0; // 450 logical px
    let client_logical_w = client_pixel_w / scale; // 450.0
    let shape_w = 388.0;

    let auto_x_offset = (client_logical_w - shape_w) / 2.0; // (450 - 388) / 2 = 31.0
    assert_eq!(auto_x_offset, 31.0);

    // Cursor at center of client window: 450.0 / 2 = 225.0 logical
    let logical_cursor_x = 225.0;
    let cx = logical_cursor_x - auto_x_offset;
    assert_eq!(cx, 194.0); // Exactly at center of shape (388 / 2 = 194.0)

    let shape = HitTestShape {
        width: 388.0,
        height: 236.0,
        border_radius: 28.0,
        top_offset: 12.0,
        x_offset: Some(auto_x_offset),
    };

    // Center click evaluates to HTCLIENT
    assert_eq!(evaluate_client_point(cx, 130.0, &shape), 1);

    // Margin click in the left padding (logical_cursor_x = 10.0 -> cx = -21.0)
    let left_pad_cx = 10.0 - auto_x_offset;
    assert_eq!(evaluate_client_point(left_pad_cx, 130.0, &shape), -1);

    // Margin click in the right padding (logical_cursor_x = 440.0 -> cx = 409.0 > 388.0)
    let right_pad_cx = 440.0 - auto_x_offset;
    assert_eq!(evaluate_client_point(right_pad_cx, 130.0, &shape), -1);
}
