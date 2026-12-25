use obsidian_island_lib::services::media::{
    dedupe_album_art, get_cached_media_art_for_source, invalidate_cached_media_art_for_source,
    media_display_name_from_source_app_id, put_cached_media_art_for_source, MediaArtCacheEntry,
    MediaInfo, MEDIA_ART_CACHE,
};
use std::sync::{Mutex, MutexGuard};

static MEDIA_CACHE_TEST_LOCK: Mutex<()> = Mutex::new(());

fn lock_cache() -> MutexGuard<'static, ()> {
    let guard = MEDIA_CACHE_TEST_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    MEDIA_ART_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clear();
    guard
}

fn key(source: &str, title: &str, artist: &str) -> (String, String) {
    (format!("{source}\u{1f}{title}"), artist.to_string())
}

#[test]
fn album_art_dedup_retries_missing_art_and_advances_only_after_delivery() {
    let track_a = key("Spotify", "A", "Artist");
    let track_b = key("Spotify", "B", "Artist");
    let mut last_key = None;

    // A missing stream must not advance the key: a later timeline emit can retry.
    assert!(!dedupe_album_art(&mut last_key, &track_a, false));
    assert_eq!(last_key, None);
    assert!(dedupe_album_art(&mut last_key, &track_a, true));
    assert_eq!(last_key.as_ref(), Some(&track_a));

    // Once delivered, the same key is stripped to avoid repeated base64 IPC.
    assert!(!dedupe_album_art(&mut last_key, &track_a, true));
    assert_eq!(last_key.as_ref(), Some(&track_a));

    // A new track with no art leaves the previous delivered key untouched.
    assert!(!dedupe_album_art(&mut last_key, &track_b, false));
    assert_eq!(last_key.as_ref(), Some(&track_a));
    assert!(dedupe_album_art(&mut last_key, &track_b, true));
    assert_eq!(last_key.as_ref(), Some(&track_b));

    // Session-switch reset allows the same key to be delivered in its new context.
    last_key = None;
    assert!(dedupe_album_art(&mut last_key, &track_b, true));
}

#[test]
fn missing_thumbnails_are_never_negatively_cached_or_evict_valid_art() {
    let _guard = lock_cache();
    let missing = MediaArtCacheEntry {
        accent_color: [1, 2, 3],
        thumbnail: None,
    };
    put_cached_media_art_for_source("Spotify", "Song", "Artist", missing);
    assert_eq!(
        get_cached_media_art_for_source("Spotify", "Song", "Artist"),
        None
    );

    let valid = MediaArtCacheEntry {
        accent_color: [4, 5, 6],
        thumbnail: Some("data:image/png;base64,valid".to_string()),
    };
    put_cached_media_art_for_source("Spotify", "Song", "Artist", valid.clone());
    assert_eq!(
        get_cached_media_art_for_source("Spotify", "Song", "Artist"),
        Some(valid.clone())
    );

    // A later transient failure must not replace the last valid artwork.
    put_cached_media_art_for_source(
        "Spotify",
        "Song",
        "Artist",
        MediaArtCacheEntry {
            accent_color: [9, 9, 9],
            thumbnail: None,
        },
    );
    assert_eq!(
        get_cached_media_art_for_source("Spotify", "Song", "Artist"),
        Some(valid)
    );

    invalidate_cached_media_art_for_source("Spotify", "Song", "Artist");
    assert_eq!(
        get_cached_media_art_for_source("Spotify", "Song", "Artist"),
        None
    );
}

#[test]
fn display_name_derivation_preserves_the_raw_aumid_separately() {
    assert_eq!(
        media_display_name_from_source_app_id(
            "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\Microsoft.Windows.Explorer"
        )
        .as_deref(),
        Some("Microsoft.Windows.Explorer")
    );
    assert_eq!(
        media_display_name_from_source_app_id("C:\\Program Files\\Spotify\\Spotify.exe").as_deref(),
        Some("Spotify")
    );
    let packaged = "SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify";
    assert_eq!(
        media_display_name_from_source_app_id(packaged).as_deref(),
        Some(packaged)
    );
    assert_eq!(media_display_name_from_source_app_id(""), None);
    assert_eq!(media_display_name_from_source_app_id(".exe"), None);
}

#[test]
fn media_info_serde_exposes_raw_source_app_id_and_defaults_when_absent() {
    let aumid = "SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify";
    let info = MediaInfo {
        title: "Song".to_string(),
        artist: "Artist".to_string(),
        album: Some("Album".to_string()),
        is_playing: true,
        app_name: Some("Spotify".to_string()),
        source_app_id: Some(aumid.to_string()),
    };
    let value = serde_json::to_value(&info).expect("media info must serialize");
    assert_eq!(value["app_name"], "Spotify");
    assert_eq!(value["source_app_id"], aumid);

    let without_aumid = MediaInfo {
        source_app_id: None,
        ..info
    };
    let value = serde_json::to_value(&without_aumid).expect("media info must serialize");
    assert!(value.get("source_app_id").is_none());

    let decoded: MediaInfo = serde_json::from_value(serde_json::json!({
        "title": "Song",
        "artist": "Artist",
        "album": null,
        "is_playing": false,
        "app_name": "Spotify"
    }))
    .expect("older payloads without source_app_id must remain compatible");
    assert_eq!(decoded.source_app_id, None);
}
