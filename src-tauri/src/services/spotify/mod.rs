pub mod auth;
pub mod http;
pub mod parser;
pub mod store;

pub use parser::*;

use once_cell::sync::Lazy;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use auth::{
    clear_tokens_keep_client_id, load_credentials, refresh_access_token_if_needed,
    start_pkce_auth_flow,
};
use http::{open_external_url, send_request, HttpResponse};
use parser::pick_best_image;

const MIN_POLL_CACHE_TTL_MS: u64 = 1200;

struct SpotifyRuntimeCache {
    context_cache: HashMap<String, SpotifyContextInfo>,
    liked_cache: HashMap<String, bool>,
    last_snapshot: Option<(Instant, SpotifyRichState)>,
}

static RUNTIME_CACHE: Lazy<Mutex<SpotifyRuntimeCache>> = Lazy::new(|| {
    Mutex::new(SpotifyRuntimeCache {
        context_cache: HashMap::new(),
        liked_cache: HashMap::new(),
        last_snapshot: None,
    })
});

fn invalidate_snapshot_cache() {
    if let Ok(mut cache) = RUNTIME_CACHE.lock() {
        cache.last_snapshot = None;
    }
}

fn spotify_api_call(method: &str, url: &str, body: Option<&[u8]>) -> Result<HttpResponse, String> {
    let token = refresh_access_token_if_needed(false)?;
    let mut resp = send_request(
        method,
        url,
        Some(&token),
        body.map(|_| "application/json"),
        body,
    )?;

    if resp.status == 401 {
        let refreshed = refresh_access_token_if_needed(true)?;
        resp = send_request(
            method,
            url,
            Some(&refreshed),
            body.map(|_| "application/json"),
            body,
        )?;
    }

    Ok(resp)
}

pub fn is_spotify_api_connected() -> bool {
    let creds = load_credentials();
    !creds.client_id.trim().is_empty()
        && (creds
            .refresh_token
            .as_ref()
            .map(|s| !s.is_empty())
            .unwrap_or(false)
            || creds
                .access_token
                .as_ref()
                .map(|s| !s.is_empty())
                .unwrap_or(false))
}

fn resolve_context_info(snapshot: &ParsedPlayerSnapshot) -> Option<SpotifyContextInfo> {
    let ctx_type = snapshot.context_type.as_deref()?;
    let ctx_uri = snapshot.context_uri.as_deref()?;

    if let Ok(cache) = RUNTIME_CACHE.lock() {
        if let Some(hit) = cache.context_cache.get(ctx_uri) {
            return Some(hit.clone());
        }
    }

    let resolved = match ctx_type {
        "collection" => Some(SpotifyContextInfo {
            context_type: "collection".to_string(),
            name: "Titres likés".to_string(),
            uri: ctx_uri.to_string(),
            external_url: snapshot.context_external_url.clone(),
            image_url: None,
        }),
        "album" => {
            let album_name = snapshot
                .current_track
                .as_ref()
                .map(|t| t.album.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Album".to_string());
            Some(SpotifyContextInfo {
                context_type: "album".to_string(),
                name: album_name,
                uri: ctx_uri.to_string(),
                external_url: snapshot.context_external_url.clone(),
                image_url: snapshot
                    .current_track
                    .as_ref()
                    .and_then(|t| t.thumbnail.clone()),
            })
        }
        "playlist" => {
            let playlist_id = ctx_uri.rsplit(':').next().unwrap_or("");
            if !is_valid_spotify_id(playlist_id) {
                None
            } else {
                let api_url = format!(
                    "https://api.spotify.com/v1/playlists/{}?fields=name,external_urls,images",
                    playlist_id
                );
                let info = spotify_api_call("GET", &api_url, None)
                    .ok()
                    .filter(|r| r.status >= 200 && r.status < 300)
                    .and_then(|r| serde_json::from_str::<Value>(&r.body).ok())
                    .map(|val| SpotifyContextInfo {
                        context_type: "playlist".to_string(),
                        name: val
                            .get("name")
                            .and_then(|n| n.as_str())
                            .filter(|s| !s.is_empty())
                            .unwrap_or("Playlist")
                            .to_string(),
                        uri: ctx_uri.to_string(),
                        external_url: val
                            .get("external_urls")
                            .and_then(|e| e.get("spotify"))
                            .and_then(|u| u.as_str())
                            .map(|s| s.to_string())
                            .or_else(|| snapshot.context_external_url.clone()),
                        image_url: pick_best_image(val.get("images").and_then(|i| i.as_array())),
                    })
                    .unwrap_or_else(|| SpotifyContextInfo {
                        context_type: "playlist".to_string(),
                        name: "Playlist Spotify".to_string(),
                        uri: ctx_uri.to_string(),
                        external_url: snapshot.context_external_url.clone(),
                        image_url: None,
                    });
                Some(info)
            }
        }
        "artist" => {
            let artist_id = ctx_uri.rsplit(':').next().unwrap_or("");
            let fallback_name = snapshot
                .current_track
                .as_ref()
                .map(|t| t.artist.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Artiste".to_string());
            let info = if is_valid_spotify_id(artist_id) {
                spotify_api_call(
                    "GET",
                    &format!("https://api.spotify.com/v1/artists/{}", artist_id),
                    None,
                )
                .ok()
                .filter(|r| r.status >= 200 && r.status < 300)
                .and_then(|r| serde_json::from_str::<Value>(&r.body).ok())
                .map(|val| SpotifyContextInfo {
                    context_type: "artist".to_string(),
                    name: val
                        .get("name")
                        .and_then(|n| n.as_str())
                        .unwrap_or(&fallback_name)
                        .to_string(),
                    uri: ctx_uri.to_string(),
                    external_url: snapshot.context_external_url.clone(),
                    image_url: pick_best_image(val.get("images").and_then(|i| i.as_array())),
                })
            } else {
                None
            };
            Some(info.unwrap_or(SpotifyContextInfo {
                context_type: "artist".to_string(),
                name: fallback_name,
                uri: ctx_uri.to_string(),
                external_url: snapshot.context_external_url.clone(),
                image_url: None,
            }))
        }
        other => Some(SpotifyContextInfo {
            context_type: other.to_string(),
            name: other.to_string(),
            uri: ctx_uri.to_string(),
            external_url: snapshot.context_external_url.clone(),
            image_url: None,
        }),
    };

    if let (Some(info), Ok(mut cache)) = (&resolved, RUNTIME_CACHE.lock()) {
        if cache.context_cache.len() > 64 {
            cache.context_cache.clear();
        }
        cache
            .context_cache
            .insert(ctx_uri.to_string(), info.clone());
    }
    resolved
}

fn is_valid_spotify_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

fn check_track_liked(track_id: &str) -> Option<bool> {
    if !is_valid_spotify_id(track_id) {
        return None;
    }
    if let Ok(cache) = RUNTIME_CACHE.lock() {
        if let Some(cached) = cache.liked_cache.get(track_id) {
            return Some(*cached);
        }
    }
    // Spotify Feb 2026 unified Library endpoint; fallback to legacy /v1/me/tracks if 400/404
    let library_url = format!(
        "https://api.spotify.com/v1/me/library/contains?uris=spotify%3Atrack%3A{}",
        track_id
    );
    let mut resp = spotify_api_call("GET", &library_url, None).ok()?;
    if resp.status == 400 || resp.status == 404 {
        let legacy_url = format!(
            "https://api.spotify.com/v1/me/tracks/contains?ids={}",
            track_id
        );
        resp = spotify_api_call("GET", &legacy_url, None).ok()?;
    }
    if resp.status < 200 || resp.status >= 300 {
        return None;
    }
    let arr: Vec<bool> = serde_json::from_str(&resp.body).ok()?;
    let liked = *arr.first()?;
    if let Ok(mut cache) = RUNTIME_CACHE.lock() {
        if cache.liked_cache.len() > 128 {
            cache.liked_cache.clear();
        }
        cache.liked_cache.insert(track_id.to_string(), liked);
    }
    Some(liked)
}

pub fn fetch_spotify_rich_state(force_refresh: bool) -> SpotifyRichState {
    if !force_refresh {
        if let Ok(cache) = RUNTIME_CACHE.lock() {
            if let Some((ts, ref snapshot)) = cache.last_snapshot {
                if ts.elapsed() < Duration::from_millis(MIN_POLL_CACHE_TTL_MS) {
                    return snapshot.clone();
                }
            }
        }
    }

    let mut state = SpotifyRichState::disconnected_from_creds();
    if !state.connected || !state.has_client_id {
        return state;
    }

    match spotify_api_call("GET", "https://api.spotify.com/v1/me/player", None) {
        Ok(resp) if resp.status == 204 => {
            state.error = None;
        }
        Ok(resp) if resp.status >= 200 && resp.status < 300 => {
            match parse_player_response(&resp.body) {
                Ok(parsed) => {
                    state.device_name = parsed.device_name.clone();
                    state.shuffle_state = parsed.shuffle_state;
                    state.repeat_state = parsed.repeat_state.clone();
                    state.is_playing = parsed.is_playing;
                    if let Some(ref tr) = parsed.current_track {
                        state.current_track_id = if tr.id.is_empty() {
                            None
                        } else {
                            Some(tr.id.clone())
                        };
                        state.track_title = Some(tr.title.clone());
                        state.track_artist = Some(tr.artist.clone());
                        state.is_liked = check_track_liked(&tr.id);
                    }
                    state.context = resolve_context_info(&parsed);
                }
                Err(e) => state.error = Some(e),
            }

            if let Ok(q_resp) =
                spotify_api_call("GET", "https://api.spotify.com/v1/me/player/queue", None)
            {
                if q_resp.status >= 200 && q_resp.status < 300 {
                    state.queue = parse_queue_tracks(&q_resp.body, 5);
                }
            }
        }
        Ok(resp) => {
            state.error = Some(format_spotify_http_error(
                "Erreur Spotify API",
                resp.status,
                &resp.body,
            ));
        }
        Err(e) => {
            state.error = Some(e);
        }
    }

    // Do not cache failed/429 responses as healthy snapshots.
    if state.error.is_none() {
        if let Ok(mut cache) = RUNTIME_CACHE.lock() {
            cache.last_snapshot = Some((Instant::now(), state.clone()));
        }
    }
    state
}

pub fn try_spotify_toggle_shuffle() -> Option<bool> {
    if !is_spotify_api_connected() {
        return None;
    }
    let current = fetch_spotify_rich_state(false);
    let next = !current.shuffle_state.unwrap_or(false);
    let url = format!(
        "https://api.spotify.com/v1/me/player/shuffle?state={}",
        next
    );
    let resp = spotify_api_call("PUT", &url, Some(b"")).ok()?;
    if resp.status >= 200 && resp.status < 300 {
        invalidate_snapshot_cache();
        Some(next)
    } else {
        None
    }
}

pub fn try_spotify_cycle_repeat() -> Option<String> {
    if !is_spotify_api_connected() {
        return None;
    }
    let current = fetch_spotify_rich_state(false);
    let next_api = cycle_next_repeat_api_state(current.repeat_state.as_deref());
    let url = format!(
        "https://api.spotify.com/v1/me/player/repeat?state={}",
        next_api
    );
    let resp = spotify_api_call("PUT", &url, Some(b"")).ok()?;
    if resp.status >= 200 && resp.status < 300 {
        invalidate_snapshot_cache();
        Some(map_repeat_api_to_ui(next_api).to_string())
    } else {
        None
    }
}

#[tauri::command(async)]
pub fn spotify_get_state(force_refresh: Option<bool>) -> Result<SpotifyRichState, String> {
    Ok(fetch_spotify_rich_state(force_refresh.unwrap_or(false)))
}

#[tauri::command(async)]
pub fn spotify_start_auth(
    app_handle: tauri::AppHandle,
    client_id: String,
) -> Result<String, String> {
    use tauri::Emitter;
    let handle = app_handle.clone();
    start_pkce_auth_flow(&client_id, move |outcome| {
        invalidate_snapshot_cache();
        match outcome {
            Ok(()) => {
                let snapshot = fetch_spotify_rich_state(true);
                let _ = handle.emit("spotify://state", &snapshot);
            }
            Err(err_msg) => {
                let mut snapshot = SpotifyRichState::disconnected_from_creds();
                snapshot.error = Some(err_msg);
                let _ = handle.emit("spotify://state", &snapshot);
            }
        }
    })?;
    Ok("Autorisation ouverte dans votre navigateur".to_string())
}

#[tauri::command(async)]
pub fn spotify_disconnect(app_handle: tauri::AppHandle) -> Result<SpotifyRichState, String> {
    use tauri::Emitter;
    clear_tokens_keep_client_id()?;
    if let Ok(mut cache) = RUNTIME_CACHE.lock() {
        cache.context_cache.clear();
        cache.liked_cache.clear();
        cache.last_snapshot = None;
    }
    let snapshot = SpotifyRichState::disconnected_from_creds();
    let _ = app_handle.emit("spotify://state", &snapshot);
    Ok(snapshot)
}

#[tauri::command(async)]
pub fn spotify_toggle_shuffle(app_handle: tauri::AppHandle) -> Result<SpotifyRichState, String> {
    use tauri::Emitter;
    let current = fetch_spotify_rich_state(false);
    let next = !current.shuffle_state.unwrap_or(false);
    let url = format!(
        "https://api.spotify.com/v1/me/player/shuffle?state={}",
        next
    );
    let resp = spotify_api_call("PUT", &url, Some(b""))?;
    if resp.status < 200 || resp.status >= 300 {
        return Err(format_spotify_http_error(
            "Impossible de modifier l'aléatoire Spotify",
            resp.status,
            &resp.body,
        ));
    }
    invalidate_snapshot_cache();
    let mut updated = fetch_spotify_rich_state(true);
    updated.shuffle_state = Some(next);
    let _ = app_handle.emit("spotify://state", &updated);
    Ok(updated)
}

#[tauri::command(async)]
pub fn spotify_cycle_repeat(app_handle: tauri::AppHandle) -> Result<SpotifyRichState, String> {
    use tauri::Emitter;
    let current = fetch_spotify_rich_state(false);
    let next_api = cycle_next_repeat_api_state(current.repeat_state.as_deref());
    let url = format!(
        "https://api.spotify.com/v1/me/player/repeat?state={}",
        next_api
    );
    let resp = spotify_api_call("PUT", &url, Some(b""))?;
    if resp.status < 200 || resp.status >= 300 {
        return Err(format_spotify_http_error(
            "Impossible de modifier la boucle Spotify",
            resp.status,
            &resp.body,
        ));
    }
    invalidate_snapshot_cache();
    let mut updated = fetch_spotify_rich_state(true);
    updated.repeat_state = Some(map_repeat_api_to_ui(next_api).to_string());
    let _ = app_handle.emit("spotify://state", &updated);
    Ok(updated)
}

#[tauri::command(async)]
pub fn spotify_toggle_like(
    app_handle: tauri::AppHandle,
    track_id: String,
) -> Result<SpotifyRichState, String> {
    use tauri::Emitter;
    let clean_id = track_id.trim();
    if clean_id.is_empty() || !clean_id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Identifiant de titre Spotify invalide".to_string());
    }
    let currently_liked = check_track_liked(clean_id).unwrap_or(false);
    let next_liked = !currently_liked;
    let method = if next_liked { "PUT" } else { "DELETE" };
    let library_url = format!(
        "https://api.spotify.com/v1/me/library?uris=spotify%3Atrack%3A{}",
        clean_id
    );
    let mut resp = spotify_api_call(
        method,
        &library_url,
        if next_liked { Some(b"") } else { None },
    )?;
    if resp.status == 400 || resp.status == 404 {
        let legacy_url = format!("https://api.spotify.com/v1/me/tracks?ids={}", clean_id);
        resp = spotify_api_call(
            method,
            &legacy_url,
            if next_liked { Some(b"") } else { None },
        )?;
    }
    if resp.status < 200 || resp.status >= 300 {
        return Err(format_spotify_http_error(
            "Impossible de modifier les Titres likés",
            resp.status,
            &resp.body,
        ));
    }
    if let Ok(mut cache) = RUNTIME_CACHE.lock() {
        cache.liked_cache.insert(clean_id.to_string(), next_liked);
        cache.last_snapshot = None;
    }
    let mut updated = fetch_spotify_rich_state(true);
    updated.is_liked = Some(next_liked);
    let _ = app_handle.emit("spotify://state", &updated);
    Ok(updated)
}

#[tauri::command(async)]
pub fn spotify_skip_queue_steps(
    app_handle: tauri::AppHandle,
    steps: u32,
) -> Result<SpotifyRichState, String> {
    use tauri::Emitter;
    let count = steps.clamp(1, 6);
    for _ in 0..count {
        let resp = spotify_api_call(
            "POST",
            "https://api.spotify.com/v1/me/player/next",
            Some(b""),
        )?;
        if resp.status < 200 || resp.status >= 300 {
            return Err(format_spotify_http_error(
                "Impossible de passer au morceau suivant",
                resp.status,
                &resp.body,
            ));
        }
        if count > 1 {
            std::thread::sleep(Duration::from_millis(120));
        }
    }
    std::thread::sleep(Duration::from_millis(180));
    invalidate_snapshot_cache();
    let updated = fetch_spotify_rich_state(true);
    let _ = app_handle.emit("spotify://state", &updated);
    Ok(updated)
}

#[tauri::command(async)]
pub fn spotify_open_uri(url: String) -> Result<(), String> {
    open_external_url(&url)
}
