pub mod auth;
pub mod http;
pub mod store;

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use auth::{
    clear_tokens_keep_client_id, load_credentials, refresh_access_token_if_needed, save_client_id,
    start_pkce_auth_flow, validate_client_id, SPOTIFY_REDIRECT_URI,
};
use http::{open_external_url, send_request, HttpResponse};

const MIN_POLL_CACHE_TTL_MS: u64 = 1200;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyContextInfo {
    pub context_type: String,
    pub name: String,
    pub uri: String,
    pub external_url: Option<String>,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyQueueTrack {
    pub id: String,
    pub uri: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub thumbnail: Option<String>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyRichState {
    pub connected: bool,
    pub has_client_id: bool,
    pub client_id: String,
    pub redirect_uri: String,
    pub account_name: Option<String>,
    pub device_name: Option<String>,
    pub context: Option<SpotifyContextInfo>,
    pub queue: Vec<SpotifyQueueTrack>,
    pub current_track_id: Option<String>,
    pub is_liked: Option<bool>,
    pub shuffle_state: Option<bool>,
    pub repeat_state: Option<String>,
    pub is_playing: Option<bool>,
    pub track_title: Option<String>,
    pub track_artist: Option<String>,
    pub error: Option<String>,
}

impl SpotifyRichState {
    pub fn disconnected_from_creds() -> Self {
        let creds = load_credentials();
        let connected = creds
            .refresh_token
            .as_ref()
            .map(|s| !s.is_empty())
            .unwrap_or(false)
            || creds
                .access_token
                .as_ref()
                .map(|s| !s.is_empty())
                .unwrap_or(false);
        Self {
            connected,
            has_client_id: !creds.client_id.trim().is_empty(),
            client_id: creds.client_id,
            redirect_uri: SPOTIFY_REDIRECT_URI.to_string(),
            account_name: creds.account_name,
            device_name: None,
            context: None,
            queue: Vec::new(),
            current_track_id: None,
            is_liked: None,
            shuffle_state: None,
            repeat_state: None,
            is_playing: None,
            track_title: None,
            track_artist: None,
            error: None,
        }
    }
}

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

fn extract_spotify_error_detail(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        if let Some(msg) = val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            return msg.trim().to_string();
        }
        if let Some(msg) = val.get("error_description").and_then(|m| m.as_str()) {
            return msg.trim().to_string();
        }
    }
    trimmed.chars().take(180).collect()
}

pub fn format_spotify_http_error(action: &str, status: u32, body: &str) -> String {
    let detail = extract_spotify_error_detail(body);
    let lower = detail.to_ascii_lowercase();
    if status == 403 {
        if lower.contains("premium") {
            return "Spotify API 403 : un abonnement Spotify Premium actif est requis sur le compte propriétaire de l'app Developer Dashboard (règle Spotify 2026).".to_string();
        }
        if lower.contains("not registered")
            || lower.contains("developer dashboard")
            || lower.contains("user may not")
        {
            return "Spotify API 403 : ajoutez l'e-mail de votre compte Spotify dans « User Management » sur le Developer Dashboard.".to_string();
        }
        if lower.contains("scope") {
            return "Spotify API 403 : permissions insuffisantes — déliez puis reconnectez Spotify.".to_string();
        }
        if !detail.is_empty() {
            return format!("Spotify API 403 : {}", detail);
        }
        return format!(
            "{} (403 — vérifiez Premium & User Management sur le Developer Dashboard)",
            action
        );
    }
    if status == 429 {
        return "Limite API Spotify atteinte momentanément (429)".to_string();
    }
    if !detail.is_empty() {
        format!("{} ({}) : {}", action, status, detail)
    } else {
        format!("{} ({})", action, status)
    }
}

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

pub fn map_repeat_api_to_ui(api_state: &str) -> &'static str {
    match api_state.trim().to_ascii_lowercase().as_str() {
        "track" => "track",
        "context" | "list" => "list",
        _ => "none",
    }
}

pub fn cycle_next_repeat_api_state(current_ui_or_api: Option<&str>) -> &'static str {
    match current_ui_or_api
        .unwrap_or("none")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "none" | "off" => "context",
        "list" | "context" => "track",
        _ => "off",
    }
}

fn pick_best_image(images: Option<&Vec<Value>>) -> Option<String> {
    let arr = images?;
    // Prefer compact ~300px image if present (middle/last item) to keep IPC fast
    arr.get(1)
        .or_else(|| arr.first())
        .or_else(|| arr.last())
        .and_then(|img| img.get("url"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string())
}

pub fn parse_track_value(v: &Value) -> Option<SpotifyQueueTrack> {
    let id = v
        .get("id")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let uri = v
        .get("uri")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let title = v.get("name").and_then(|s| s.as_str())?.to_string();
    if title.trim().is_empty() {
        return None;
    }

    let artist = v
        .get("artists")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            v.get("show")
                .and_then(|s| s.get("publisher"))
                .and_then(|p| p.as_str())
                .unwrap_or("Spotify")
                .to_string()
        });

    let album_obj = v.get("album");
    let album = album_obj
        .and_then(|a| a.get("name"))
        .and_then(|n| n.as_str())
        .unwrap_or("")
        .to_string();
    let thumbnail = pick_best_image(
        album_obj
            .and_then(|a| a.get("images"))
            .and_then(|i| i.as_array()),
    )
    .or_else(|| pick_best_image(v.get("images").and_then(|i| i.as_array())));

    let duration_ms = v.get("duration_ms").and_then(|d| d.as_u64()).unwrap_or(0);

    Some(SpotifyQueueTrack {
        id,
        uri,
        title,
        artist,
        album,
        thumbnail,
        duration_ms,
    })
}

pub fn parse_queue_tracks(json_str: &str, max_items: usize) -> Vec<SpotifyQueueTrack> {
    let Ok(root) = serde_json::from_str::<Value>(json_str) else {
        return Vec::new();
    };
    let Some(arr) = root.get("queue").and_then(|q| q.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in arr {
        if let Some(track) = parse_track_value(entry) {
            out.push(track);
            if out.len() >= max_items {
                break;
            }
        }
    }
    out
}

pub struct ParsedPlayerSnapshot {
    pub device_name: Option<String>,
    pub shuffle_state: Option<bool>,
    pub repeat_state: Option<String>,
    pub is_playing: Option<bool>,
    pub current_track: Option<SpotifyQueueTrack>,
    pub context_type: Option<String>,
    pub context_uri: Option<String>,
    pub context_external_url: Option<String>,
}

pub fn parse_player_response(json_str: &str) -> Result<ParsedPlayerSnapshot, String> {
    let root: Value =
        serde_json::from_str(json_str).map_err(|e| format!("JSON player invalide: {}", e))?;

    let device_name = root
        .get("device")
        .and_then(|d| d.get("name"))
        .and_then(|n| n.as_str())
        .map(|s| s.to_string());
    let shuffle_state = root.get("shuffle_state").and_then(|v| v.as_bool());
    let repeat_state = root
        .get("repeat_state")
        .and_then(|v| v.as_str())
        .map(|s| map_repeat_api_to_ui(s).to_string());
    let is_playing = root.get("is_playing").and_then(|v| v.as_bool());
    let current_track = root.get("item").and_then(parse_track_value);

    let ctx = root.get("context");
    let context_type = ctx
        .and_then(|c| c.get("type"))
        .and_then(|t| t.as_str())
        .map(|s| s.to_string());
    let context_uri = ctx
        .and_then(|c| c.get("uri"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string());
    let context_external_url = ctx
        .and_then(|c| c.get("external_urls"))
        .and_then(|e| e.get("spotify"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string());

    Ok(ParsedPlayerSnapshot {
        device_name,
        shuffle_state,
        repeat_state,
        is_playing,
        current_track,
        context_type,
        context_uri,
        context_external_url,
    })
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
pub fn spotify_save_client_id(client_id: String) -> Result<SpotifyRichState, String> {
    let clean = validate_client_id(&client_id)?;
    save_client_id(&clean)?;
    invalidate_snapshot_cache();
    Ok(SpotifyRichState::disconnected_from_creds())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_repeat_state_mapping_and_cycling() {
        assert_eq!(map_repeat_api_to_ui("off"), "none");
        assert_eq!(map_repeat_api_to_ui("context"), "list");
        assert_eq!(map_repeat_api_to_ui("track"), "track");

        assert_eq!(cycle_next_repeat_api_state(Some("none")), "context");
        assert_eq!(cycle_next_repeat_api_state(Some("list")), "track");
        assert_eq!(cycle_next_repeat_api_state(Some("track")), "off");
    }

    #[test]
    fn test_parse_player_and_queue_json() {
        let player_json = r#"{
            "device": { "name": "Desktop PC" },
            "shuffle_state": true,
            "repeat_state": "context",
            "is_playing": true,
            "context": {
                "type": "playlist",
                "uri": "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
                "external_urls": { "spotify": "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M" }
            },
            "item": {
                "id": "track123",
                "uri": "spotify:track:track123",
                "name": "Midnight City",
                "duration_ms": 243000,
                "artists": [{ "name": "M83" }],
                "album": {
                    "name": "Hurry Up, We're Dreaming",
                    "images": [
                        { "url": "https://i.scdn.co/large.jpg" },
                        { "url": "https://i.scdn.co/medium.jpg" }
                    ]
                }
            }
        }"#;
        let parsed = parse_player_response(player_json).unwrap();
        assert_eq!(parsed.device_name.as_deref(), Some("Desktop PC"));
        assert_eq!(parsed.shuffle_state, Some(true));
        assert_eq!(parsed.repeat_state.as_deref(), Some("list"));
        assert_eq!(parsed.context_type.as_deref(), Some("playlist"));
        let tr = parsed.current_track.unwrap();
        assert_eq!(tr.title, "Midnight City");
        assert_eq!(tr.artist, "M83");
        assert_eq!(
            tr.thumbnail.as_deref(),
            Some("https://i.scdn.co/medium.jpg")
        );

        let queue_json = r#"{
            "queue": [
                {
                    "id": "q1",
                    "uri": "spotify:track:q1",
                    "name": "Wait",
                    "duration_ms": 343000,
                    "artists": [{ "name": "M83" }],
                    "album": { "name": "Hurry Up", "images": [{ "url": "https://i.scdn.co/q1.jpg" }] }
                },
                {
                    "id": "q2",
                    "uri": "spotify:track:q2",
                    "name": "Intro",
                    "duration_ms": 262000,
                    "artists": [{ "name": "M83" }, { "name": "Zola Jesus" }],
                    "album": { "name": "Hurry Up", "images": [] }
                }
            ]
        }"#;
        let queue = parse_queue_tracks(queue_json, 5);
        assert_eq!(queue.len(), 2);
        assert_eq!(queue[0].title, "Wait");
        assert_eq!(queue[1].artist, "M83, Zola Jesus");
    }

    #[test]
    fn test_format_spotify_http_error_explains_403_causes() {
        let msg_premium = format_spotify_http_error(
            "Erreur Spotify API",
            403,
            "Active premium subscription required for the owner of the app.",
        );
        assert!(msg_premium.contains("Premium"));

        let msg_unregistered = format_spotify_http_error(
            "Erreur Spotify API",
            403,
            "User not registered in the Developer Dashboard",
        );
        assert!(msg_unregistered.contains("User Management"));
    }
}
