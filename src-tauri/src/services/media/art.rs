pub use super::types::MediaArtCacheEntry;
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use std::collections::{HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};

#[cfg(target_os = "windows")]
use windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties;
#[cfg(target_os = "windows")]
use windows::Storage::Streams::{DataReader, InputStreamOptions};

/// Maximum allowable thumbnail stream size (2 MB limit).
pub const MAX_THUMBNAIL_BYTES: u32 = 2_000_000;

/// Default capacity for media artwork cache (stores up to 50 unique tracks).
pub const DEFAULT_MEDIA_CACHE_CAPACITY: usize = 50;

/// Default byte budget for cached base64 thumbnails (16 MB max RAM).
pub const DEFAULT_MEDIA_CACHE_MAX_BYTES: usize = 16 * 1024 * 1024;

pub fn is_valid_thumbnail_stream_size(stream_size: u64) -> bool {
    stream_size > 0 && stream_size <= (MAX_THUMBNAIL_BYTES as u64)
}

pub fn encode_base64(bytes: &[u8]) -> String {
    BASE64_STANDARD.encode(bytes)
}

pub fn detect_image_mime(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        "image/png"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(b"BM") {
        "image/bmp"
    } else {
        "image/png"
    }
}

/// Decodes real pixel RGB data when supported natively (PNG via `png` crate).
/// For compressed formats without a native Rust decoder (JPEG/WebP/GIF), returns
/// `None` so the frontend computes Ambilight from decoded `<canvas>` pixels
/// instead of averaging raw compressed bitstream bytes.
pub fn extract_accent_from_image_bytes(bytes: &[u8]) -> Option<[u8; 3]> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = decoder.read_info().ok()?;
        let info = reader.info();
        if info.width == 0 || info.height == 0 || info.width > 4096 || info.height > 4096 {
            return None;
        }
        let buf_len = reader.output_buffer_size();
        if buf_len == 0 || buf_len > 64 * 1024 * 1024 {
            return None;
        }
        let mut pixels = vec![0u8; buf_len];
        let output = reader.next_frame(&mut pixels).ok()?;
        let slice = &pixels[..output.buffer_size()];
        let stride = match output.color_type {
            png::ColorType::Rgb => 3,
            png::ColorType::Rgba => 4,
            _ => return None,
        };
        let step_px = (slice.len() / stride / 256).max(1);
        let (mut r_sum, mut g_sum, mut b_sum, mut count) = (0u64, 0u64, 0u64, 0u64);
        let mut i = 0;
        while i + stride <= slice.len() {
            let r = slice[i] as u64;
            let g = slice[i + 1] as u64;
            let b = slice[i + 2] as u64;
            let a = if stride == 4 { slice[i + 3] } else { 255 };
            if a >= 96 && (r + g + b) > 60 && (r + g + b) < 700 {
                r_sum += r;
                g_sum += g;
                b_sum += b;
                count += 1;
            }
            i += stride * step_px;
        }
        return match (
            r_sum.checked_div(count),
            g_sum.checked_div(count),
            b_sum.checked_div(count),
        ) {
            (Some(r), Some(g), Some(b)) => Some([r as u8, g as u8, b as u8]),
            _ => None,
        };
    }
    None
}

fn entry_byte_size(entry: &MediaArtCacheEntry) -> usize {
    entry.thumbnail.as_ref().map(|t| t.len()).unwrap_or(0)
}

pub struct MediaArtLruCache {
    capacity: usize,
    max_bytes: usize,
    total_bytes: usize,
    entries: HashMap<(String, String), MediaArtCacheEntry>,
    order: VecDeque<(String, String)>,
}

impl MediaArtLruCache {
    pub fn new(capacity: usize) -> Self {
        Self::with_byte_budget(capacity, DEFAULT_MEDIA_CACHE_MAX_BYTES)
    }

    pub fn with_byte_budget(capacity: usize, max_bytes: usize) -> Self {
        let cap = capacity.max(1);
        Self {
            capacity: cap,
            max_bytes: max_bytes.max(1),
            total_bytes: 0,
            entries: HashMap::with_capacity(cap),
            order: VecDeque::with_capacity(cap),
        }
    }

    pub fn get(&mut self, key: &(String, String)) -> Option<MediaArtCacheEntry> {
        if self.entries.contains_key(key) {
            if let Some(pos) = self.order.iter().position(|k| k == key) {
                self.order.remove(pos);
            }
            self.order.push_back(key.clone());
            return self.entries.get(key).cloned();
        }
        None
    }

    pub fn peek(&self, key: &(String, String)) -> Option<&MediaArtCacheEntry> {
        self.entries.get(key)
    }

    pub fn insert(&mut self, key: (String, String), entry: MediaArtCacheEntry) {
        let incoming_bytes = entry_byte_size(&entry);
        if let Some(prev) = self.entries.insert(key.clone(), entry) {
            self.total_bytes = self.total_bytes.saturating_sub(entry_byte_size(&prev));
            self.total_bytes = self.total_bytes.saturating_add(incoming_bytes);
            if let Some(pos) = self.order.iter().position(|k| k == &key) {
                self.order.remove(pos);
            }
            self.order.push_back(key);
        } else {
            self.order.push_back(key);
            self.total_bytes = self.total_bytes.saturating_add(incoming_bytes);
        }

        while (self.entries.len() > self.capacity
            || (self.total_bytes > self.max_bytes && self.entries.len() > 1))
            && !self.order.is_empty()
        {
            if let Some(oldest_key) = self.order.pop_front() {
                if let Some(removed) = self.entries.remove(&oldest_key) {
                    self.total_bytes = self.total_bytes.saturating_sub(entry_byte_size(&removed));
                }
            }
        }
    }

    pub fn remove(&mut self, key: &(String, String)) -> Option<MediaArtCacheEntry> {
        if let Some(pos) = self.order.iter().position(|candidate| candidate == key) {
            self.order.remove(pos);
        }
        let removed = self.entries.remove(key);
        if let Some(ref entry) = removed {
            self.total_bytes = self.total_bytes.saturating_sub(entry_byte_size(entry));
        }
        removed
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
        self.total_bytes = 0;
    }

    pub fn total_bytes(&self) -> usize {
        self.total_bytes
    }
}

pub static MEDIA_ART_CACHE: LazyLock<Mutex<MediaArtLruCache>> =
    LazyLock::new(|| Mutex::new(MediaArtLruCache::new(DEFAULT_MEDIA_CACHE_CAPACITY)));

pub fn normalize_media_key(title: &str, artist: &str) -> (String, String) {
    (title.trim().to_string(), artist.trim().to_string())
}

pub fn get_cached_media_art(title: &str, artist: &str) -> Option<MediaArtCacheEntry> {
    if title.trim().is_empty() && artist.trim().is_empty() {
        return None;
    }
    let key = normalize_media_key(title, artist);
    let mut cache = match MEDIA_ART_CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    cache.get(&key)
}

pub fn put_cached_media_art(title: &str, artist: &str, entry: MediaArtCacheEntry) {
    if title.trim().is_empty() && artist.trim().is_empty() {
        return;
    }
    let key = normalize_media_key(title, artist);
    let mut cache = match MEDIA_ART_CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    cache.insert(key, entry);
}

pub fn normalize_sourced_media_key(source: &str, title: &str, artist: &str) -> (String, String) {
    let (title, artist) = normalize_media_key(title, artist);
    (format!("{}\u{1f}{}", source.trim(), title), artist)
}

pub fn get_cached_media_art_for_source(
    source: &str,
    title: &str,
    artist: &str,
) -> Option<MediaArtCacheEntry> {
    if title.trim().is_empty() && artist.trim().is_empty() {
        return None;
    }
    let key = normalize_sourced_media_key(source, title, artist);
    let mut cache = match MEDIA_ART_CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    cache.get(&key)
}

pub fn put_cached_media_art_for_source(
    source: &str,
    title: &str,
    artist: &str,
    entry: MediaArtCacheEntry,
) {
    if title.trim().is_empty() && artist.trim().is_empty() {
        return;
    }
    // Never negatively cache a missing thumbnail: an extraction that fails
    // (art not loaded yet by the source, transient stream error) must be
    // retried by a later timeline/properties emit instead of staying missing
    // for the whole track. Callers can keep calling this unconditionally.
    if entry.thumbnail.is_none() {
        return;
    }
    let key = normalize_sourced_media_key(source, title, artist);
    let mut cache = match MEDIA_ART_CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    cache.insert(key, entry);
}

pub fn invalidate_cached_media_art_for_source(source: &str, title: &str, artist: &str) {
    if title.trim().is_empty() && artist.trim().is_empty() {
        return;
    }
    let key = normalize_sourced_media_key(source, title, artist);
    let mut cache = match MEDIA_ART_CACHE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    cache.remove(&key);
}

#[cfg(target_os = "windows")]
pub fn extract_art_and_palette_from_props(
    props: &GlobalSystemMediaTransportControlsSessionMediaProperties,
) -> (Option<String>, Option<[u8; 3]>) {
    let thumbnail_ref = match props.Thumbnail() {
        Ok(t) => t,
        Err(_) => return (None, Some([128, 128, 128])),
    };

    let stream = match thumbnail_ref.OpenReadAsync().and_then(|op| op.get()) {
        Ok(s) => s,
        Err(_) => return (None, Some([128, 128, 128])),
    };

    let stream_size = stream.Size().unwrap_or(0);
    if stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64) {
        return (None, Some([128, 128, 128]));
    }

    let size = stream_size as u32;
    let reader = match DataReader::CreateDataReader(&stream) {
        Ok(r) => r,
        Err(_) => return (None, Some([128, 128, 128])),
    };
    let _ = reader.SetInputStreamOptions(InputStreamOptions::ReadAhead);

    let bytes_loaded = match reader.LoadAsync(size).and_then(|op| op.get()) {
        Ok(b) => b,
        Err(_) => return (None, Some([128, 128, 128])),
    };

    if bytes_loaded == 0 || bytes_loaded > MAX_THUMBNAIL_BYTES {
        return (None, Some([128, 128, 128]));
    }

    let mut buf = vec![0u8; bytes_loaded as usize];
    if reader.ReadBytes(&mut buf).is_err() || buf.is_empty() {
        return (None, Some([128, 128, 128]));
    }

    let mime = detect_image_mime(&buf);
    let thumbnail = Some(format!("data:{};base64,{}", mime, encode_base64(&buf)));
    let accent_color = extract_accent_from_image_bytes(&buf);

    (thumbnail, accent_color)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_media_art_cache_insert_and_get() {
        let mut cache = MediaArtLruCache::new(3);
        let key1 = normalize_media_key("Song A", "Artist 1");
        let entry1 = MediaArtCacheEntry {
            accent_color: [255, 0, 0],
            thumbnail: Some("data:image/png;base64,AAA".to_string()),
        };
        cache.insert(key1.clone(), entry1.clone());

        assert_eq!(cache.get(&key1), Some(entry1));
        assert_eq!(cache.len(), 1);
    }

    #[test]
    fn test_media_art_cache_lru_eviction() {
        let mut cache = MediaArtLruCache::new(2);
        let k1 = normalize_media_key("Song 1", "Artist");
        let k2 = normalize_media_key("Song 2", "Artist");
        let k3 = normalize_media_key("Song 3", "Artist");

        let entry = |r: u8| MediaArtCacheEntry {
            accent_color: [r, 0, 0],
            thumbnail: None,
        };

        cache.insert(k1.clone(), entry(1));
        cache.insert(k2.clone(), entry(2));
        assert_eq!(cache.len(), 2);

        // Access k1 to make k2 the least recently used
        let _ = cache.get(&k1);

        // Insert k3 -> should evict k2
        cache.insert(k3.clone(), entry(3));

        assert!(cache.get(&k1).is_some());
        assert!(
            cache.get(&k2).is_none(),
            "k2 should have been evicted as LRU"
        );
        assert!(cache.get(&k3).is_some());
    }

    #[test]
    fn test_media_art_cache_bounds_constant() {
        assert_eq!(MAX_THUMBNAIL_BYTES, 2_000_000);
    }

    #[test]
    fn test_media_art_cache_key_normalization() {
        let k1 = normalize_media_key("  Track Title  ", " Artist \n");
        assert_eq!(k1, ("Track Title".to_string(), "Artist".to_string()));
    }

    #[test]
    fn test_sourced_art_cache_separates_sources_and_invalidates_target() {
        let title = "Shared title — source regression";
        let artist = "Shared artist";
        let chrome = "Chrome-source-regression";
        let spotify = "Spotify-source-regression";
        let entry = |value: &str| MediaArtCacheEntry {
            accent_color: [1, 2, 3],
            thumbnail: Some(value.to_string()),
        };

        put_cached_media_art_for_source(chrome, title, artist, entry("chrome-art"));
        put_cached_media_art_for_source(spotify, title, artist, entry("spotify-art"));

        assert_eq!(
            get_cached_media_art_for_source(chrome, title, artist)
                .and_then(|entry| entry.thumbnail)
                .as_deref(),
            Some("chrome-art")
        );
        assert_eq!(
            get_cached_media_art_for_source(spotify, title, artist)
                .and_then(|entry| entry.thumbnail)
                .as_deref(),
            Some("spotify-art")
        );

        invalidate_cached_media_art_for_source(chrome, title, artist);
        assert!(get_cached_media_art_for_source(chrome, title, artist).is_none());
        assert!(get_cached_media_art_for_source(spotify, title, artist).is_some());
        invalidate_cached_media_art_for_source(spotify, title, artist);
    }

    #[test]
    fn test_media_art_cache_capacity_one_eviction() {
        let mut cache = MediaArtLruCache::new(1);
        assert_eq!(cache.len(), 0);
        assert!(cache.is_empty());

        let k1 = normalize_media_key("Song 1", "Artist");
        let k2 = normalize_media_key("Song 2", "Artist");

        let entry = |r: u8| MediaArtCacheEntry {
            accent_color: [r, 0, 0],
            thumbnail: None,
        };

        cache.insert(k1.clone(), entry(1));
        assert_eq!(cache.len(), 1);
        assert_eq!(cache.get(&k1), Some(entry(1)));

        // Inserting k2 must immediately evict k1
        cache.insert(k2.clone(), entry(2));
        assert_eq!(cache.len(), 1);
        assert_eq!(
            cache.get(&k1),
            None,
            "k1 must be evicted in capacity 1 cache"
        );
        assert_eq!(cache.get(&k2), Some(entry(2)));
    }

    #[test]
    fn test_media_art_cache_peek_vs_get_order() {
        let mut cache = MediaArtLruCache::new(3);
        let k1 = normalize_media_key("A", "Artist");
        let k2 = normalize_media_key("B", "Artist");
        let k3 = normalize_media_key("C", "Artist");
        let k4 = normalize_media_key("D", "Artist");
        let k5 = normalize_media_key("E", "Artist");

        let entry = |val: u8| MediaArtCacheEntry {
            accent_color: [val, val, val],
            thumbnail: None,
        };

        cache.insert(k1.clone(), entry(1));
        cache.insert(k2.clone(), entry(2));
        cache.insert(k3.clone(), entry(3));
        assert_eq!(cache.len(), 3);

        // peek() on k1 must NOT promote k1 to MRU
        assert!(cache.peek(&k1).is_some());

        // Inserting k4 must evict k1 (oldest)
        cache.insert(k4.clone(), entry(4));
        assert_eq!(
            cache.peek(&k1),
            None,
            "k1 should have been evicted because peek() does not refresh LRU position"
        );
        assert!(cache.peek(&k2).is_some());
        assert!(cache.peek(&k3).is_some());
        assert!(cache.peek(&k4).is_some());

        // Calling get() on k2 DOES promote k2 to MRU
        let _ = cache.get(&k2);

        // Inserting k5 must now evict k3 (now oldest, since k2 was refreshed)
        cache.insert(k5.clone(), entry(5));
        assert_eq!(
            cache.peek(&k3),
            None,
            "k3 should be evicted after k2 was refreshed by get()"
        );
        assert!(cache.peek(&k2).is_some());
        assert!(cache.peek(&k4).is_some());
        assert!(cache.peek(&k5).is_some());
    }

    #[test]
    fn test_media_art_thumbnail_stream_size_guard() {
        assert_eq!(MAX_THUMBNAIL_BYTES, 2_000_000);

        assert!(
            !is_valid_thumbnail_stream_size(0),
            "0 byte stream must be rejected"
        );
        assert!(
            is_valid_thumbnail_stream_size(1),
            "1 byte stream must be accepted"
        );
        assert!(
            is_valid_thumbnail_stream_size(1_000_000),
            "1 MB stream must be accepted"
        );
        assert!(
            is_valid_thumbnail_stream_size(2_000_000),
            "2 MB exact boundary stream must be accepted"
        );
        assert!(
            !is_valid_thumbnail_stream_size(2_000_001),
            "2 MB + 1 byte stream must be rejected"
        );
        assert!(
            !is_valid_thumbnail_stream_size(10_000_000),
            "10 MB stream must be rejected"
        );
        assert!(
            !is_valid_thumbnail_stream_size(u64::MAX),
            "u64::MAX stream must be rejected"
        );
    }
}
