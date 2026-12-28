//! Hit-testing de la pilule : forme (`HitTestShape`), évaluation de points
//! clients (`WM_NCHITTEST`) et commande IPC associée.
//!
//! Extrait de `core/window.rs` ; réexporté par le barrel `core/window.rs`.

use serde::{Deserialize, Serialize};
use std::sync::RwLock;

pub(crate) static HIT_TEST_SHAPE: RwLock<HitTestShape> = RwLock::new(HitTestShape {
    width: 140.0,
    height: 34.0,
    border_radius: 17.0,
    top_offset: 0.0,
    x_offset: None,
});

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct HitTestShape {
    pub width: f64,
    pub height: f64,
    #[serde(default, alias = "borderRadius")]
    pub border_radius: f64,
    #[serde(default, alias = "topOffset")]
    pub top_offset: f64,
    #[serde(default, alias = "xOffset")]
    pub x_offset: Option<f64>,
}

impl Default for HitTestShape {
    fn default() -> Self {
        Self {
            width: 140.0,
            height: 34.0,
            border_radius: 17.0,
            top_offset: 0.0,
            x_offset: None,
        }
    }
}

impl HitTestShape {
    pub fn normalized(&self) -> Self {
        let width = if self.width.is_finite() {
            self.width.max(0.0)
        } else {
            0.0
        };
        let height = if self.height.is_finite() {
            self.height.max(0.0)
        } else {
            0.0
        };
        let max_radius = (width.min(height)) / 2.0;
        let raw_radius = if self.border_radius.is_finite() {
            self.border_radius
        } else {
            0.0
        };
        let border_radius = raw_radius.max(0.0).min(max_radius);
        let top_offset = if self.top_offset.is_finite() {
            self.top_offset.max(0.0)
        } else {
            0.0
        };
        let x_offset = self.x_offset.filter(|v| v.is_finite());
        Self {
            width,
            height,
            border_radius,
            top_offset,
            x_offset,
        }
    }
}

pub fn evaluate_client_point(cx: f64, cy: f64, shape: &HitTestShape) -> i32 {
    let s = shape.normalized();
    if s.width <= 0.0 || s.height <= 0.0 {
        return -1; // HTTRANSPARENT
    }
    if cy < s.top_offset || cy > s.top_offset + s.height {
        return -1;
    }
    let rel_y = cy - s.top_offset;
    if cx < 0.0 || cx > s.width {
        return -1;
    }
    let r = s.border_radius;
    if r <= 0.0 {
        return 1; // HTCLIENT
    }
    let r_sq = r * r;
    if cx < r && rel_y < r {
        let dx = cx - r;
        let dy = rel_y - r;
        return if dx * dx + dy * dy <= r_sq { 1 } else { -1 };
    }
    if cx > s.width - r && rel_y < r {
        let dx = cx - (s.width - r);
        let dy = rel_y - r;
        return if dx * dx + dy * dy <= r_sq { 1 } else { -1 };
    }
    if cx < r && rel_y > s.height - r {
        let dx = cx - r;
        let dy = rel_y - (s.height - r);
        return if dx * dx + dy * dy <= r_sq { 1 } else { -1 };
    }
    if cx > s.width - r && rel_y > s.height - r {
        let dx = cx - (s.width - r);
        let dy = rel_y - (s.height - r);
        return if dx * dx + dy * dy <= r_sq { 1 } else { -1 };
    }
    1
}

pub fn unpack_nchittest_lparam(lparam: isize) -> (i32, i32) {
    let screen_x = (lparam as i16) as i32;
    let screen_y = ((lparam >> 16) as i16) as i32;
    (screen_x, screen_y)
}

pub fn update_hit_test_shape(shape: HitTestShape) {
    if let Ok(mut lock) = HIT_TEST_SHAPE.write() {
        *lock = shape.normalized();
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn set_hit_test_shape(
    shape: Option<HitTestShape>,
    width: Option<f64>,
    height: Option<f64>,
    border_radius: Option<f64>,
    top_offset: Option<f64>,
) -> Result<(), String> {
    let final_shape = if let Some(s) = shape {
        s
    } else {
        HitTestShape {
            width: width.unwrap_or(140.0),
            height: height.unwrap_or(34.0),
            border_radius: border_radius.unwrap_or(17.0),
            top_offset: top_offset.unwrap_or(0.0),
            x_offset: None,
        }
    };
    update_hit_test_shape(final_shape);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hit_test_shape_normalization() {
        let raw = HitTestShape {
            width: -50.0,
            height: -20.0,
            border_radius: 999.0,
            top_offset: -10.0,
            x_offset: None,
        };
        let norm = raw.normalized();
        assert_eq!(norm.width, 0.0);
        assert_eq!(norm.height, 0.0);
        assert_eq!(norm.border_radius, 0.0);
        assert_eq!(norm.top_offset, 0.0);

        let capped = HitTestShape {
            width: 100.0,
            height: 40.0,
            border_radius: 99.0,
            top_offset: 5.0,
            x_offset: None,
        }
        .normalized();
        assert_eq!(capped.border_radius, 20.0); // 40 / 2
    }

    #[test]
    fn test_hit_test_evaluator_idle_capsule() {
        let shape = HitTestShape {
            width: 140.0,
            height: 34.0,
            border_radius: 17.0,
            top_offset: 10.0,
            x_offset: None,
        };

        // Inside center
        assert_eq!(evaluate_client_point(70.0, 27.0, &shape), 1);
        // Above
        assert_eq!(evaluate_client_point(70.0, 5.0, &shape), -1);
        // Below
        assert_eq!(evaluate_client_point(70.0, 55.0, &shape), -1);
        // Left
        assert_eq!(evaluate_client_point(-10.0, 27.0, &shape), -1);
        // Right
        assert_eq!(evaluate_client_point(200.0, 27.0, &shape), -1);

        // Inside corner curvature
        assert_eq!(evaluate_client_point(10.0, 27.0, &shape), 1);
        // Outside corner curvature
        assert_eq!(evaluate_client_point(2.0, 12.0, &shape), -1);
    }

    #[test]
    fn test_hit_test_zero_dimension_shape() {
        let shape = HitTestShape {
            width: 0.0,
            height: 0.0,
            border_radius: 0.0,
            top_offset: 0.0,
            x_offset: None,
        };
        assert_eq!(evaluate_client_point(0.0, 0.0, &shape), -1);
        assert_eq!(evaluate_client_point(1.0, 1.0, &shape), -1);
    }

    #[test]
    fn test_hit_test_euclidean_4_quadrant_corner_arcs() {
        // Standard idle capsule: width=140.0, height=34.0, radius=17.0, top_offset=0.0
        let capsule = HitTestShape {
            width: 140.0,
            height: 34.0,
            border_radius: 17.0,
            top_offset: 0.0,
            x_offset: None,
        };

        // Center must be HTCLIENT (1)
        assert_eq!(evaluate_client_point(70.0, 17.0, &capsule), 1);

        // 4 corner outer tips must be HTTRANSPARENT (-1)
        assert_eq!(
            evaluate_client_point(0.0, 0.0, &capsule),
            -1,
            "Top-left outer tip"
        );
        assert_eq!(
            evaluate_client_point(140.0, 0.0, &capsule),
            -1,
            "Top-right outer tip"
        );
        assert_eq!(
            evaluate_client_point(0.0, 34.0, &capsule),
            -1,
            "Bottom-left outer tip"
        );
        assert_eq!(
            evaluate_client_point(140.0, 34.0, &capsule),
            -1,
            "Bottom-right outer tip"
        );

        // Equator cardinal points on arc perimeter (dx^2 + dy^2 == r^2) -> HTCLIENT
        assert_eq!(
            evaluate_client_point(0.0, 17.0, &capsule),
            1,
            "Left apex equator"
        );
        assert_eq!(
            evaluate_client_point(140.0, 17.0, &capsule),
            1,
            "Right apex equator"
        );
        assert_eq!(
            evaluate_client_point(17.0, 0.0, &capsule),
            1,
            "Top left arc meridian"
        );
        assert_eq!(
            evaluate_client_point(123.0, 0.0, &capsule),
            1,
            "Top right arc meridian"
        );

        // 45-degree diagonal checks across all 4 quadrants
        let r = 17.0;
        let d = r / std::f64::consts::SQRT_2;

        // Quadrant 2: Top-Left (center at 17, 17)
        let q2_x = r - d;
        let q2_y = r - d;
        assert_eq!(
            evaluate_client_point(q2_x + 0.05, q2_y + 0.05, &capsule),
            1,
            "Q2 inside arc"
        );
        assert_eq!(
            evaluate_client_point(q2_x - 0.05, q2_y - 0.05, &capsule),
            -1,
            "Q2 outside arc"
        );

        // Quadrant 1: Top-Right (center at 140 - 17 = 123, 17)
        let q1_x = (140.0 - r) + d;
        let q1_y = r - d;
        assert_eq!(
            evaluate_client_point(q1_x - 0.05, q1_y + 0.05, &capsule),
            1,
            "Q1 inside arc"
        );
        assert_eq!(
            evaluate_client_point(q1_x + 0.05, q1_y - 0.05, &capsule),
            -1,
            "Q1 outside arc"
        );

        // Quadrant 3: Bottom-Left (center at 17, 34 - 17 = 17)
        let q3_x = r - d;
        let q3_y = (34.0 - r) + d;
        assert_eq!(
            evaluate_client_point(q3_x + 0.05, q3_y - 0.05, &capsule),
            1,
            "Q3 inside arc"
        );
        assert_eq!(
            evaluate_client_point(q3_x - 0.05, q3_y + 0.05, &capsule),
            -1,
            "Q3 outside arc"
        );

        // Quadrant 4: Bottom-Right (center at 123, 17)
        let q4_x = (140.0 - r) + d;
        let q4_y = (34.0 - r) + d;
        assert_eq!(
            evaluate_client_point(q4_x - 0.05, q4_y - 0.05, &capsule),
            1,
            "Q4 inside arc"
        );
        assert_eq!(
            evaluate_client_point(q4_x + 0.05, q4_y + 0.05, &capsule),
            -1,
            "Q4 outside arc"
        );

        // Top offset buffer check
        let offset_shape = HitTestShape {
            width: 200.0,
            height: 50.0,
            border_radius: 20.0,
            top_offset: 15.0,
            x_offset: None,
        };
        assert_eq!(
            evaluate_client_point(100.0, 10.0, &offset_shape),
            -1,
            "Buffer above top_offset must be HTTRANSPARENT"
        );
        assert_eq!(
            evaluate_client_point(100.0, 15.0, &offset_shape),
            1,
            "Point on top_offset edge must be HTCLIENT"
        );
        assert_eq!(
            evaluate_client_point(100.0, 65.0, &offset_shape),
            1,
            "Point on bottom edge must be HTCLIENT"
        );
        assert_eq!(
            evaluate_client_point(100.0, 65.1, &offset_shape),
            -1,
            "Point below bottom edge must be HTTRANSPARENT"
        );
    }

    #[test]
    fn test_screen_to_client_signed_coordinate_unpacking() {
        let cases = [
            (0i16, 0i16),
            (1920, 1080),
            (-1920, 0),
            (-3840, -2160),
            (-1, -1),
            (-32768, 32767),
        ];

        for (x, y) in cases {
            let low = (x as u16 as u32) | ((y as u16 as u32) << 16);
            let lparam = (low as u64 | (0xDEAD_BEEF_u64 << 32)) as isize;
            let (unpacked_x, unpacked_y) = unpack_nchittest_lparam(lparam);
            assert_eq!(unpacked_x, x as i32, "X coordinate unpacking mismatch");
            assert_eq!(unpacked_y, y as i32, "Y coordinate unpacking mismatch");
        }
    }
}
