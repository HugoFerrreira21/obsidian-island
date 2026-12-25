use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaInfo {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub is_playing: bool,
    pub app_name: Option<String>,
    /// Raw `SourceAppUserModelId` reported by GSMTC, kept intact for
    /// `shell:AppsFolder` activation. `app_name` above is only the display
    /// name derived from it and must not be used as an AUMID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_app_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccentColorResult {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaDetails {
    pub title: String,
    pub artist: String,
    pub album: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_art: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<[u8; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_name: Option<String>,
    /// Raw `SourceAppUserModelId` (unmodified) so the frontend can activate the
    /// app via `shell:AppsFolder` without guessing from the display name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_app_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineDetails {
    pub position_ms: u64,
    pub duration_ms: u64,
    pub last_updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub can_seek: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaybackDetails {
    pub status: String,
    pub is_playing: bool,
    pub can_play: bool,
    pub can_pause: bool,
    pub can_skip_next: bool,
    pub can_skip_previous: bool,
    pub shuffle_enabled: bool,
    pub repeat_mode: String,
    #[serde(default)]
    pub shuffle_supported: bool,
    #[serde(default)]
    pub repeat_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaUpdatePayload {
    pub media: Option<MediaDetails>,
    pub timeline: Option<TimelineDetails>,
    pub playback_info: Option<PlaybackDetails>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaArtCacheEntry {
    pub accent_color: [u8; 3],     // [r, g, b]
    pub thumbnail: Option<String>, // base64 data URI
}

impl From<MediaArtCacheEntry> for AccentColorResult {
    fn from(entry: MediaArtCacheEntry) -> Self {
        Self {
            r: entry.accent_color[0],
            g: entry.accent_color[1],
            b: entry.accent_color[2],
            thumbnail: entry.thumbnail,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaTimeline {
    pub position_ms: u64,
    pub duration_ms: u64,
    pub can_seek: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaPlaybackInfo {
    pub repeat_mode: String,
    pub is_shuffle: bool,
    #[serde(default)]
    pub repeat_supported: bool,
    #[serde(default)]
    pub shuffle_supported: bool,
}
