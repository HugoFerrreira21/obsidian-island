//! Spotify Web API data models, HTTP error formatting, repeat-state mapping,
//! and JSON response parsers for player snapshots and queues.
//!
//! Extracted from `services/spotify/mod.rs` to keep pure parsing and types
//! cleanly separated from runtime caching, network I/O, and Tauri commands.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::auth::{load_credentials, SPOTIFY_REDIRECT_URI};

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

pub(super) fn pick_best_image(images: Option<&Vec<Value>>) -> Option<String> {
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
