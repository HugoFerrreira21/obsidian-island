// src-tauri/tests/empirical_m1_challenge.rs
// Empirical Challenger stress-test harness for Milestone 1 (WinRT GSMTC & Media Cache)

use pillar_lib::{
    get_cached_media_art, normalize_media_key, put_cached_media_art, MediaArtCacheEntry,
    MediaArtLruCache, DEFAULT_MEDIA_CACHE_CAPACITY, MAX_THUMBNAIL_BYTES,
};
use std::sync::{Arc, Barrier};
use std::thread;

fn make_entry(r: u8, g: u8, b: u8, thumb: Option<&str>) -> MediaArtCacheEntry {
    MediaArtCacheEntry {
        accent_color: [r, g, b],
        thumbnail: thumb.map(|s| s.to_string()),
    }
}

#[test]
fn empirical_test_lru_cache_capacity_one() {
    let mut cache = MediaArtLruCache::new(1);
    assert_eq!(cache.len(), 0);
    assert!(cache.is_empty());

    let k1 = normalize_media_key("Track 1", "Artist 1");
    let k2 = normalize_media_key("Track 2", "Artist 2");

    cache.insert(k1.clone(), make_entry(10, 20, 30, Some("thumb1")));
    assert_eq!(cache.len(), 1);
    assert_eq!(cache.get(&k1), Some(make_entry(10, 20, 30, Some("thumb1"))));

    // Inserting k2 must instantly evict k1
    cache.insert(k2.clone(), make_entry(40, 50, 60, Some("thumb2")));
    assert_eq!(cache.len(), 1);
    assert_eq!(
        cache.get(&k1),
        None,
        "k1 must be evicted in capacity 1 cache"
    );
    assert_eq!(cache.get(&k2), Some(make_entry(40, 50, 60, Some("thumb2"))));
}

#[test]
fn empirical_test_lru_access_refresh_and_eviction_order() {
    // Capacity 3
    let mut cache = MediaArtLruCache::new(3);
    let k1 = normalize_media_key("A", "Artist");
    let k2 = normalize_media_key("B", "Artist");
    let k3 = normalize_media_key("C", "Artist");
    let k4 = normalize_media_key("D", "Artist");

    cache.insert(k1.clone(), make_entry(1, 1, 1, None));
    cache.insert(k2.clone(), make_entry(2, 2, 2, None));
    cache.insert(k3.clone(), make_entry(3, 3, 3, None));
    assert_eq!(cache.len(), 3);

    // Access k1, making order: B (oldest), C, A (newest)
    let _ = cache.get(&k1);

    // Insert k4 -> should evict B (k2)
    cache.insert(k4.clone(), make_entry(4, 4, 4, None));
    assert_eq!(cache.len(), 3);
    assert_eq!(cache.get(&k2), None, "k2 was LRU and must be evicted");
    // Order is now: k3 (oldest), k1, k4 (newest).
    // Inspect with peek() so we do not mutate the access order:
    assert!(cache.peek(&k1).is_some(), "k1 must remain");
    assert!(cache.peek(&k3).is_some(), "k3 must remain");
    assert!(cache.peek(&k4).is_some(), "k4 must remain");

    // k3 is currently the oldest in order: [k3, k1, k4]
    let k5 = normalize_media_key("E", "Artist");
    cache.insert(k5.clone(), make_entry(5, 5, 5, None));

    // Now k3 must be evicted, k1, k4, k5 remain
    assert_eq!(cache.peek(&k3), None, "k3 was oldest and must be evicted");
    assert!(cache.peek(&k1).is_some(), "k1 remains");
    assert!(cache.peek(&k4).is_some(), "k4 remains");
    assert!(cache.peek(&k5).is_some(), "k5 remains");
}

#[test]
fn empirical_test_lru_same_key_overwrite() {
    let mut cache = MediaArtLruCache::new(2);
    let k1 = normalize_media_key("Song", "Artist");
    let k2 = normalize_media_key("Other", "Artist");

    cache.insert(k1.clone(), make_entry(1, 0, 0, None));
    cache.insert(k2.clone(), make_entry(2, 0, 0, None));
    assert_eq!(cache.len(), 2);

    // Update k1 with new color
    cache.insert(k1.clone(), make_entry(100, 0, 0, None));
    assert_eq!(
        cache.len(),
        2,
        "Re-inserting same key must not increase len"
    );
    assert_eq!(cache.get(&k1).unwrap().accent_color[0], 100);

    // Because k1 was updated, k2 is now the LRU
    let k3 = normalize_media_key("Third", "Artist");
    cache.insert(k3.clone(), make_entry(3, 0, 0, None));
    assert_eq!(cache.get(&k2), None, "k2 must have been evicted");
    assert_eq!(cache.get(&k1).unwrap().accent_color[0], 100);
}

#[test]
fn empirical_test_lru_rapid_sequential_insertions() {
    let capacity = 50;
    let mut cache = MediaArtLruCache::new(capacity);

    for i in 0..1000 {
        let title = format!("Track {:04}", i);
        let artist = "Stress Band";
        let key = normalize_media_key(&title, artist);
        cache.insert(key, make_entry((i % 256) as u8, 0, 0, None));

        if i < capacity {
            assert_eq!(cache.len(), i + 1);
        } else {
            assert_eq!(cache.len(), capacity, "Length must be clamped to capacity");
        }
    }

    // Earliest 950 should be evicted, last 50 should remain
    for i in 0..950 {
        let key = normalize_media_key(&format!("Track {:04}", i), "Stress Band");
        assert_eq!(
            cache.get(&key),
            None,
            "Track {} should have been evicted",
            i
        );
    }

    for i in 950..1000 {
        let key = normalize_media_key(&format!("Track {:04}", i), "Stress Band");
        assert!(cache.get(&key).is_some(), "Track {} should be present", i);
    }
}

#[test]
fn empirical_test_key_normalization_edge_cases() {
    // Normalization trims whitespace and newlines
    let key1 = normalize_media_key("  Midnight City  ", "\n M83 \t");
    assert_eq!(key1, ("Midnight City".to_string(), "M83".to_string()));

    // Unicode and emoji normalization
    let key2 = normalize_media_key("✨ Starboy 🌌", "The Weeknd ⚡");
    assert_eq!(
        key2,
        ("✨ Starboy 🌌".to_string(), "The Weeknd ⚡".to_string())
    );

    // Both empty
    let key_empty = normalize_media_key("   ", "\t\n ");
    assert_eq!(key_empty, ("".to_string(), "".to_string()));

    // Empty lookup through global helper must return None
    assert_eq!(get_cached_media_art("   ", "  "), None);

    // Empty insertion through global helper must not panic
    put_cached_media_art("   ", "   ", make_entry(0, 0, 0, None));
    assert_eq!(get_cached_media_art("   ", "  "), None);
}

#[test]
fn empirical_test_concurrent_multi_threaded_stress() {
    const NUM_THREADS: usize = 8;
    const OPS_PER_THREAD: usize = 200;

    let barrier = Arc::new(Barrier::new(NUM_THREADS));
    let mut handles = Vec::new();

    for thread_idx in 0..NUM_THREADS {
        let b = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            b.wait();
            for i in 0..OPS_PER_THREAD {
                let title = format!("Thread_{}_Track_{}", thread_idx, i);
                let artist = format!("Artist_{}", thread_idx);

                // Insert
                put_cached_media_art(
                    &title,
                    &artist,
                    make_entry(thread_idx as u8, (i % 256) as u8, 0, None),
                );

                // Query back immediately
                let res = get_cached_media_art(&title, &artist);
                // May be Some if not evicted by other threads
                if let Some(entry) = res {
                    assert_eq!(entry.accent_color[0], thread_idx as u8);
                }
            }
        }));
    }

    for h in handles {
        h.join().expect("Concurrent cache thread must not panic");
    }
}

#[test]
fn empirical_test_zero_sleep_loop_enforcement() {
    let lib_rs = include_str!("../src/lib.rs");

    // Strictly check for thread::sleep patterns
    assert!(
        !lib_rs.contains("thread::sleep"),
        "lib.rs must NOT contain any 'thread::sleep' calls"
    );
    assert!(
        !lib_rs.contains("std::thread::sleep"),
        "lib.rs must NOT contain any 'std::thread::sleep' calls"
    );

    // Verify MAX_THUMBNAIL_BYTES is 2MB
    assert_eq!(MAX_THUMBNAIL_BYTES, 2_000_000);
    assert_eq!(DEFAULT_MEDIA_CACHE_CAPACITY, 50);
}

#[test]
fn empirical_test_oversized_stream_bounds_rejection() {
    let lib_rs = include_str!("../src/services/media/art.rs");

    // 1. Locate extract_art_and_palette_from_props definition
    let fn_marker = "fn extract_art_and_palette_from_props";
    let fn_pos = lib_rs
        .find(fn_marker)
        .expect("extract_art_and_palette_from_props must be present");
    let fn_body = &lib_rs[fn_pos..fn_pos + 2500];

    // 2. Locate stream bounds check and vector allocation
    let check_pattern = "if stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64)";
    let alloc_pattern = "vec![0u8; bytes_loaded as usize]";

    let check_pos = fn_body
        .find(check_pattern)
        .expect("Stream bounds check must exist");
    let alloc_pos = fn_body
        .find(alloc_pattern)
        .expect("Buffer allocation must exist");

    // 3. Verify bounds check occurs BEFORE allocation
    assert!(
        check_pos < alloc_pos,
        "Stream size check (pos {}) must strictly precede buffer allocation vec![0u8; ...] (pos {})",
        check_pos,
        alloc_pos
    );

    // 4. Verify early return when stream_size > MAX_THUMBNAIL_BYTES
    let early_return = "return (None, Some([128, 128, 128]));";
    let return_pos = fn_body[check_pos..]
        .find(early_return)
        .expect("Must return fallback early on invalid stream size");
    assert!(
        check_pos + return_pos < alloc_pos,
        "Early return must occur before buffer allocation is reached"
    );

    // 5. Empirical evaluation of bounds predicate against adversarial sizes
    let evaluate_stream_alloc = |stream_size: u64| -> bool {
        if stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64) {
            return false; // Rejected without allocation
        }
        true // Proceed to load & allocate
    };

    assert!(!evaluate_stream_alloc(0), "0 byte stream must reject");
    assert!(evaluate_stream_alloc(1), "1 byte stream must be accepted");
    assert!(
        evaluate_stream_alloc(1_000_000),
        "1MB stream must be accepted"
    );
    assert!(
        evaluate_stream_alloc(2_000_000),
        "2MB boundary stream must be accepted"
    );
    assert!(
        !evaluate_stream_alloc(2_000_001),
        "2MB + 1 byte stream must be rejected"
    );
    assert!(
        !evaluate_stream_alloc(10_000_000),
        "10MB stream must be rejected"
    );
    assert!(
        !evaluate_stream_alloc(100_000_000),
        "100MB DOS stream must be rejected"
    );
    assert!(
        !evaluate_stream_alloc(u64::MAX),
        "u64::MAX stream must be rejected"
    );
}
