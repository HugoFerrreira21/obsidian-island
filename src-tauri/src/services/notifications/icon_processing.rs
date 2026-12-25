//! Fast, deterministic cleanup for small application icons.
//!
//! The background model is built from dominant colors and the outer frame.
//! Only connected background regions are removed; enclosed logo details and
//! already-transparent artwork are preserved. OpenCV GrabCut and BRIA RMBG were
//! evaluated during development, but both kept app tiles that this pipeline
//! removes correctly and neither is suitable for a lightweight runtime.

use std::collections::{HashMap, VecDeque};

type Rgb = [f32; 3];

const SATURATION_FACTOR: f32 = 0.72;
const WHITE_BLEND_FACTOR: f32 = 0.20;

fn rgb_at(rgba: &[u8], index: usize) -> Rgb {
    let offset = index * 4;
    [
        rgba[offset] as f32,
        rgba[offset + 1] as f32,
        rgba[offset + 2] as f32,
    ]
}

fn distance(left: Rgb, right: Rgb) -> f32 {
    ((left[0] - right[0]).powi(2) + (left[1] - right[1]).powi(2) + (left[2] - right[2]).powi(2))
        .sqrt()
}

fn spread(rgb: Rgb) -> f32 {
    rgb.into_iter().fold(f32::NEG_INFINITY, f32::max)
        - rgb.into_iter().fold(f32::INFINITY, f32::min)
}

fn bucket_key(rgb: Rgb, bucket_size: i32) -> [i32; 3] {
    [
        (rgb[0] as i32) / bucket_size,
        (rgb[1] as i32) / bucket_size,
        (rgb[2] as i32) / bucket_size,
    ]
}

fn median(values: &mut [f32]) -> f32 {
    values.sort_by(f32::total_cmp);
    let middle = values.len() / 2;
    if values.len().is_multiple_of(2) {
        (values[middle - 1] + values[middle]) / 2.0
    } else {
        values[middle]
    }
}

fn dominant_colors(pixels: &[Rgb], bucket_size: i32, limit: usize) -> Vec<(Rgb, usize)> {
    if pixels.is_empty() || limit == 0 {
        return Vec::new();
    }
    let mut counts: HashMap<[i32; 3], usize> = HashMap::new();
    for rgb in pixels {
        *counts.entry(bucket_key(*rgb, bucket_size)).or_default() += 1;
    }
    let mut buckets: Vec<_> = counts.into_iter().collect();
    buckets.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    buckets.truncate(limit);

    buckets
        .into_iter()
        .map(|(key, count)| {
            let mut channels: [Vec<f32>; 3] = Default::default();
            for rgb in pixels {
                if bucket_key(*rgb, bucket_size) == key {
                    for channel in 0..3 {
                        channels[channel].push(rgb[channel]);
                    }
                }
            }
            let color = [
                median(&mut channels[0]),
                median(&mut channels[1]),
                median(&mut channels[2]),
            ];
            (color, count)
        })
        .collect()
}

fn background_models(rgba: &[u8], width: usize, height: usize) -> Vec<Rgb> {
    let pixel_count = width * height;
    let visible: Vec<Rgb> = (0..pixel_count)
        .filter(|index| rgba[index * 4 + 3] > 8)
        .map(|index| rgb_at(rgba, index))
        .collect();
    let mut border = Vec::new();
    for y in 0..height {
        for x in 0..width {
            if x == 0 || y == 0 || x == width - 1 || y == height - 1 {
                let index = y * width + x;
                if rgba[index * 4 + 3] > 8 {
                    border.push(rgb_at(rgba, index));
                }
            }
        }
    }

    let mut models = Vec::new();
    if let Some((overall, count)) = dominant_colors(&visible, 24, 1).first().copied() {
        if !visible.is_empty() && count * 100 >= visible.len() * 35 && border.len() >= 3 {
            let matches = border
                .iter()
                .filter(|rgb| distance(**rgb, overall) < 90.0)
                .count();
            if matches >= 3 && matches * 100 >= border.len() * 15 {
                models.push(overall);
            }
        }
    }

    if border.len() >= 8 {
        for (color, count) in dominant_colors(&border, 16, 3) {
            if count < 3 || count * 100 < border.len() * 15 {
                continue;
            }
            if models
                .iter()
                .all(|existing| distance(*existing, color) >= 45.0)
            {
                models.push(color);
            }
            if models.len() >= 3 {
                break;
            }
        }
    }
    models
}

fn for_each_neighbor(index: usize, width: usize, height: usize, mut callback: impl FnMut(usize)) {
    let x = index % width;
    let y = index / width;
    if x > 0 {
        callback(index - 1);
    }
    if x + 1 < width {
        callback(index + 1);
    }
    if y > 0 {
        callback(index - width);
    }
    if y + 1 < height {
        callback(index + width);
    }
}

fn remove_background(rgba: &mut [u8], width: usize, height: usize) {
    let models = background_models(rgba, width, height);
    if models.is_empty() {
        return;
    }
    let neutral = models.iter().all(|model| spread(*model) < 24.0);
    let pixel_count = width * height;
    let original_alpha: Vec<u8> = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .map(|pixel| pixel[3])
        .collect();
    let distances: Vec<f32> = (0..pixel_count)
        .map(|index| {
            let rgb = rgb_at(rgba, index);
            models
                .iter()
                .map(|model| distance(rgb, *model))
                .fold(f32::INFINITY, f32::min)
        })
        .collect();
    let spreads: Vec<f32> = (0..pixel_count)
        .map(|index| spread(rgb_at(rgba, index)))
        .collect();
    let mut visited = vec![false; pixel_count];
    let mut queue = VecDeque::new();
    let frame = ((width.min(height) as f32 * 0.125).round() as usize)
        .max(2)
        .min(width.min(height));
    for y in 0..height {
        for x in 0..width {
            if x < frame || x >= width - frame || y < frame || y >= height - frame {
                queue.push_back(y * width + x);
            }
        }
    }

    while let Some(index) = queue.pop_front() {
        if visited[index] || original_alpha[index] <= 8 {
            continue;
        }
        if neutral {
            if spreads[index] >= 24.0 {
                continue;
            }
        } else if distances[index] >= 130.0 {
            continue;
        }
        visited[index] = true;
        rgba[index * 4 + 3] = 0;
        let current = rgb_at(rgba, index);
        for_each_neighbor(index, width, height, |neighbor| {
            if visited[neighbor] || original_alpha[neighbor] <= 8 {
                return;
            }
            let local = distance(rgb_at(rgba, neighbor), current);
            let accepted = if neutral {
                spreads[neighbor] < 28.0 && (local < 24.0 || distances[neighbor] < 45.0)
            } else {
                distances[neighbor] < 130.0 && (distances[neighbor] < 45.0 || local < 48.0)
            };
            if accepted {
                queue.push_back(neighbor);
            }
        });
    }

    for index in 0..pixel_count {
        if visited[index] || original_alpha[index] <= 8 {
            continue;
        }
        let current = rgb_at(rgba, index);
        let mut has_visited_neighbor = false;
        let mut local_min = f32::INFINITY;
        for_each_neighbor(index, width, height, |neighbor| {
            if visited[neighbor] {
                has_visited_neighbor = true;
                local_min = local_min.min(distance(current, rgb_at(rgba, neighbor)));
            }
        });
        if !has_visited_neighbor {
            continue;
        }

        let offset = index * 4 + 3;
        if neutral {
            if spreads[index] < 36.0 && local_min < 48.0 {
                let alpha = (255.0 * local_min / 48.0).round() as u8;
                rgba[offset] = rgba[offset].min(alpha);
            }
        } else if distances[index] < 170.0 {
            let factor = ((distances[index] - 130.0) / 40.0).clamp(0.0, 1.0);
            let alpha = (255.0 * factor).round() as u8;
            rgba[offset] = rgba[offset].min(alpha);
        }
    }

    let old_visible = original_alpha.iter().filter(|alpha| **alpha > 8).count();
    let new_visible = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .filter(|pixel| pixel[3] > 8)
        .count();
    if new_visible < 16.max(old_visible * 8 / 100) {
        for (pixel, alpha) in rgba.as_chunks_mut::<4>().0.iter_mut().zip(original_alpha) {
            pixel[3] = alpha;
        }
    }
    for pixel in rgba.as_chunks_mut::<4>().0.iter_mut() {
        if pixel[3] <= 8 {
            pixel[3] = 0;
        }
    }
}

fn enhance_channel(value: f32, luma: f32) -> u8 {
    let saturated = luma + (value - luma) * SATURATION_FACTOR;
    let brightened = saturated + (255.0 - saturated) * WHITE_BLEND_FACTOR;
    brightened.clamp(0.0, 255.0) as u8
}

fn enhance_colors(rgba: &mut [u8]) {
    for pixel in rgba.as_chunks_mut::<4>().0.iter_mut() {
        let red = pixel[0] as f32;
        let green = pixel[1] as f32;
        let blue = pixel[2] as f32;
        let luma = red * 0.2126 + green * 0.7152 + blue * 0.0722;
        pixel[0] = enhance_channel(red, luma);
        pixel[1] = enhance_channel(green, luma);
        pixel[2] = enhance_channel(blue, luma);
    }
}

pub(crate) fn process_icon_pixels(rgba: &mut [u8], width: usize, height: usize) {
    if width == 0
        || height == 0
        || width
            .checked_mul(height)
            .and_then(|count| count.checked_mul(4))
            != Some(rgba.len())
    {
        return;
    }
    remove_background(rgba, width, height);
    enhance_colors(rgba);
}

#[cfg(test)]
mod tests {
    use super::{enhance_colors, process_icon_pixels};

    fn alpha(rgba: &[u8], width: usize, x: usize, y: usize) -> u8 {
        rgba[(y * width + x) * 4 + 3]
    }

    fn set_pixel(rgba: &mut [u8], width: usize, x: usize, y: usize, color: [u8; 4]) {
        let offset = (y * width + x) * 4;
        rgba[offset..offset + 4].copy_from_slice(&color);
    }

    fn luma(rgb: [u8; 3]) -> f32 {
        rgb[0] as f32 * 0.2126 + rgb[1] as f32 * 0.7152 + rgb[2] as f32 * 0.0722
    }

    #[test]
    fn solid_background_is_removed_but_enclosed_detail_survives() {
        let width = 16;
        let mut rgba = vec![0; width * width * 4];
        for pixel in rgba.as_chunks_mut::<4>().0.iter_mut() {
            pixel.copy_from_slice(&[10, 10, 10, 255]);
        }
        for y in 5..11 {
            for x in 5..11 {
                set_pixel(&mut rgba, width, x, y, [240, 240, 240, 255]);
            }
        }
        set_pixel(&mut rgba, width, 7, 7, [10, 10, 10, 255]);

        process_icon_pixels(&mut rgba, width, width);

        assert_eq!(alpha(&rgba, width, 0, 0), 0);
        assert_eq!(alpha(&rgba, width, 6, 6), 255);
        assert_eq!(alpha(&rgba, width, 7, 7), 255);
    }

    #[test]
    fn uniform_image_is_restored_when_cleanup_would_erase_it() {
        let width = 16;
        let mut rgba = vec![0; width * width * 4];
        for pixel in rgba.as_chunks_mut::<4>().0.iter_mut() {
            pixel.copy_from_slice(&[10, 10, 10, 255]);
        }

        process_icon_pixels(&mut rgba, width, width);

        assert!(rgba.as_chunks::<4>().0.iter().all(|pixel| pixel[3] == 255));
    }

    #[test]
    fn transparent_logo_is_preserved_and_colors_are_enhanced() {
        let width = 16;
        let mut rgba = vec![0; width * width * 4];
        for y in 6..10 {
            for x in 6..10 {
                set_pixel(&mut rgba, width, x, y, [200, 50, 20, 255]);
            }
        }
        let before = [200, 50, 20];
        let before_saturation = 180.0;
        let before_luma = luma(before);

        process_icon_pixels(&mut rgba, width, width);

        assert_eq!(alpha(&rgba, width, 0, 0), 0);
        let offset = (6 * width + 6) * 4;
        let after = [rgba[offset], rgba[offset + 1], rgba[offset + 2]];
        let after_saturation = (after[0] - after[2]) as f32;
        assert!(after_saturation < before_saturation * 0.65);
        assert!(luma(after) > before_luma);
        assert_eq!(alpha(&rgba, width, 6, 6), 255);
    }

    #[test]
    fn neutral_gradient_and_secondary_background_colors_are_removed() {
        let width = 16;
        let mut rgba = vec![0; width * width * 4];
        for y in 0..width {
            for x in 0..width {
                let value = (x * 4) as u8;
                set_pixel(&mut rgba, width, x, y, [value, value, value, 255]);
            }
        }
        for y in 5..11 {
            for x in 5..11 {
                set_pixel(&mut rgba, width, x, y, [220, 40, 30, 255]);
            }
        }

        process_icon_pixels(&mut rgba, width, width);
        assert_eq!(alpha(&rgba, width, 0, 0), 0);
        assert!(alpha(&rgba, width, 7, 7) > 0);

        let mut multi = vec![0; width * width * 4];
        for pixel in multi.as_chunks_mut::<4>().0.iter_mut() {
            pixel.copy_from_slice(&[0, 60, 113, 255]);
        }
        for y in 0..width {
            for x in 0..width {
                if x < 3 || x >= width - 3 || y < 3 || y >= width - 3 {
                    set_pixel(&mut multi, width, x, y, [0, 255, 255, 255]);
                }
            }
        }
        for y in 5..11 {
            for x in 5..11 {
                set_pixel(&mut multi, width, x, y, [255, 255, 255, 255]);
            }
        }

        process_icon_pixels(&mut multi, width, width);
        assert_eq!(alpha(&multi, width, 0, 0), 0);
        assert_eq!(alpha(&multi, width, 7, 7), 255);
    }

    #[test]
    fn color_enhancement_reduces_saturation_and_raises_luminance() {
        let mut rgba = vec![200, 50, 20, 255];
        let before_luma = luma([200, 50, 20]);
        enhance_colors(&mut rgba);
        let after = [rgba[0], rgba[1], rgba[2]];
        assert!((after[0] - after[2]) as f32 <= 180.0 * 0.60);
        assert!(luma(after) > before_luma);
    }
}
