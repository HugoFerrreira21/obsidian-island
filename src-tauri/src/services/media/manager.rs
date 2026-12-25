use super::art::{
    extract_art_and_palette_from_props, get_cached_media_art_for_source,
    invalidate_cached_media_art_for_source, normalize_sourced_media_key,
    put_cached_media_art_for_source, MediaArtCacheEntry,
};
use super::types::{MediaDetails, MediaUpdatePayload, PlaybackDetails, TimelineDetails};
use crate::services::com::ensure_com_initialized;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaSourceMode {
    MusicSpotify,
    SpotifyOnly,
    All,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaSourceKind {
    Spotify,
    MusicApp,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaPlaybackKind {
    Unknown,
    Music,
    Video,
    Image,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionCandidate {
    pub aumid: String,
    pub is_playing: bool,
    pub is_windows_current: bool,
    pub has_non_empty_title: bool,
    pub playback_type: MediaPlaybackKind,
}

static ACTIVE_MEDIA_SOURCE_MODE: AtomicU8 = AtomicU8::new(0);
static MEDIA_REFRESH_HOOK: OnceLock<fn()> = OnceLock::new();

pub fn sanitize_media_source_mode(mode: &str) -> &'static str {
    match mode.trim().to_ascii_lowercase().as_str() {
        "spotify_only" => "spotify_only",
        "all" => "all",
        _ => "music_spotify",
    }
}

pub fn current_media_source_mode() -> MediaSourceMode {
    match ACTIVE_MEDIA_SOURCE_MODE.load(Ordering::Acquire) {
        1 => MediaSourceMode::SpotifyOnly,
        2 => MediaSourceMode::All,
        _ => MediaSourceMode::MusicSpotify,
    }
}

pub fn sync_media_source_mode(mode: &str) {
    let encoded = match sanitize_media_source_mode(mode) {
        "spotify_only" => 1,
        "all" => 2,
        _ => 0,
    };
    let prev = ACTIVE_MEDIA_SOURCE_MODE.swap(encoded, Ordering::AcqRel);
    if prev != encoded {
        if let Some(hook) = MEDIA_REFRESH_HOOK.get() {
            hook();
        }
    }
}

const BROWSER_EXECUTABLES: &[&str] = &[
    "chrome",
    "msedge",
    "firefox",
    "brave",
    "opera",
    "opera_gx",
    "vivaldi",
    "arc",
    "waterfox",
    "librewolf",
    "floorp",
    "zen",
    "iexplore",
];

fn is_browser_media_source(aumid: &str) -> bool {
    let lower = aumid.trim().to_ascii_lowercase();
    let leaf = lower.rsplit(['\\', '/']).next().unwrap_or(&lower);
    let leaf_no_exe = leaf.strip_suffix(".exe").unwrap_or(leaf);
    BROWSER_EXECUTABLES
        .iter()
        .any(|blocked| leaf_no_exe == *blocked || lower.contains(&format!("{blocked}.exe")))
}

/// Classify a GSMTC `SourceAppUserModelId` into Spotify, dedicated music player, or other media.
pub fn classify_media_source(aumid: &str) -> MediaSourceKind {
    let lower = aumid.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return MediaSourceKind::Other;
    }

    let leaf = lower.rsplit(['\\', '/']).next().unwrap_or(&lower);
    let leaf_no_exe = leaf.strip_suffix(".exe").unwrap_or(leaf);

    // Browsers are classified again with their GSMTC playback type so music can be
    // distinguished from video. Other video players and chat clients stay denied.
    const DENIED_EXECUTABLES: &[&str] = &[
        "vlc",
        "mpv",
        "mpc-hc",
        "mpc-hc64",
        "mpc-be",
        "mpc-be64",
        "potplayer",
        "potplayermini",
        "potplayermini64",
        "kmplayer",
        "kodi",
        "stremio",
        "plex",
        "discord",
        "discordptb",
        "discordcanary",
        "slack",
        "ms-teams",
        "teams",
        "telegram",
        "whatsapp",
        "steamwebhelper",
    ];
    if is_browser_media_source(aumid)
        || DENIED_EXECUTABLES
            .iter()
            .any(|blocked| leaf_no_exe == *blocked || lower.contains(&format!("{blocked}.exe")))
        || lower.contains("microsoft.zunevideo")
    {
        return MediaSourceKind::Other;
    }

    // Spotify desktop installer (Spotify.exe) and Microsoft Store package (SpotifyAB.SpotifyMusic_*!Spotify).
    if leaf_no_exe == "spotify"
        || lower.starts_with("spotifyab.spotifymusic")
        || lower.ends_with("!spotify")
    {
        return MediaSourceKind::Spotify;
    }

    const MUSIC_APP_MATCHERS: &[&str] = &[
        "applemusic",
        "apple music",
        "appleinc.applemusicwin",
        "itunes",
        "deezer",
        "tidal",
        "amazonmusic",
        "amazon music",
        "qobuz",
        "soundcloud",
        "youtubemusic",
        "youtube music",
        "youtube-music",
        "ytmusic",
        "pear-desktop",
        "cider",
        "foobar2000",
        "musicbee",
        "aimp",
        "winamp",
        "zunemusic",
        "microsoft.zunemusic",
        "mediamonkey",
        "doppler",
        "strawberry",
        "clementine",
        "audacious",
        "plexamp",
        "roon",
        "yandex.music",
        "vk.music",
    ];

    if MUSIC_APP_MATCHERS
        .iter()
        .any(|needle| leaf_no_exe == *needle || lower.contains(needle))
    {
        MediaSourceKind::MusicApp
    } else {
        MediaSourceKind::Other
    }
}

/// Classify a session using both its source and the playback type reported by Windows.
/// Browser music (for example YouTube Music) is accepted without accepting browser video.
pub fn classify_session_media_source(
    aumid: &str,
    playback_type: MediaPlaybackKind,
) -> MediaSourceKind {
    let source_kind = classify_media_source(aumid);
    if source_kind == MediaSourceKind::Other
        && playback_type == MediaPlaybackKind::Music
        && is_browser_media_source(aumid)
    {
        MediaSourceKind::MusicApp
    } else {
        source_kind
    }
}

/// Choose the highest-priority GSMTC session index according to the configured media source filter.
pub fn pick_best_session_index(
    candidates: &[SessionCandidate],
    mode: MediaSourceMode,
) -> Option<usize> {
    if candidates.is_empty() {
        return None;
    }

    match mode {
        MediaSourceMode::All => candidates
            .iter()
            .position(|c| c.is_windows_current && c.is_playing)
            .or_else(|| candidates.iter().position(|c| c.is_playing))
            .or_else(|| candidates.iter().position(|c| c.is_windows_current))
            .or(Some(0)),
        MediaSourceMode::SpotifyOnly => candidates
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                classify_session_media_source(&c.aumid, c.playback_type) == MediaSourceKind::Spotify
            })
            .max_by_key(|(idx, c)| {
                let score = (if c.is_playing { 100 } else { 0 })
                    + (if c.has_non_empty_title { 10 } else { 0 })
                    + (if c.is_windows_current { 1 } else { 0 });
                (score, usize::MAX - idx)
            })
            .map(|(idx, _)| idx),
        MediaSourceMode::MusicSpotify => candidates
            .iter()
            .enumerate()
            .filter_map(|(idx, c)| {
                let kind = classify_session_media_source(&c.aumid, c.playback_type);
                if kind == MediaSourceKind::Other {
                    return None;
                }
                let base = match (kind, c.is_playing) {
                    (MediaSourceKind::Spotify, true) => 200,
                    (MediaSourceKind::MusicApp, true) => 150,
                    (MediaSourceKind::Spotify, false) => 40,
                    (MediaSourceKind::MusicApp, false) => 20,
                    (MediaSourceKind::Other, _) => 0,
                };
                let score = base
                    + (if c.has_non_empty_title { 5 } else { 0 })
                    + (if c.is_windows_current { 1 } else { 0 });
                Some((idx, (score, usize::MAX - idx)))
            })
            .max_by_key(|(_, key)| *key)
            .map(|(idx, _)| idx),
    }
}

// Windows can return distinct COM proxies for the same current session. If COM
// equality did not match, use the AUMID only when it identifies one unambiguous session.
fn mark_unique_windows_current(candidates: &mut [SessionCandidate], current_aumid: &str) {
    let current_aumid = current_aumid.trim();
    if current_aumid.is_empty() || candidates.iter().any(|c| c.is_windows_current) {
        return;
    }

    let mut matches = candidates
        .iter()
        .enumerate()
        .filter(|(_, candidate)| candidate.aumid.eq_ignore_ascii_case(current_aumid))
        .map(|(index, _)| index);
    let first = matches.next();
    if let (Some(index), None) = (first, matches.next()) {
        candidates[index].is_windows_current = true;
    }
}

/// Dedup decision for the `album_art` base64 payload on each media emit.
///
/// Returns `true` when the payload's artwork must be kept (sent over IPC) and
/// advances `last_key` accordingly; returns `false` when the artwork must be
/// stripped from the payload.
///
/// Rules:
/// - Same key as the last emitted artwork: strip (avoid repeated base64
///   transfers for an unchanged track).
/// - New key WITH artwork: keep and advance the dedup key.
/// - New key WITHOUT artwork: strip (nothing to send) but do NOT advance the
///   key — advancing on a missing artwork would make a later emit that finally
///   finds the art look like a duplicate and strip it, leaving the track
///   without artwork for its whole lifetime. Combined with the no-negative-
///   cache guard in `put_cached_media_art_for_source`, a later
///   timeline/properties emit can retry the extraction, send the art and
///   advance the key correctly.
///
/// Pure function so the policy is unit-testable on every OS.
pub fn dedupe_album_art(
    last_key: &mut Option<(String, String)>,
    current_key: &(String, String),
    has_art: bool,
) -> bool {
    if last_key.as_ref() == Some(current_key) {
        return false;
    }
    if has_art {
        *last_key = Some(current_key.clone());
        true
    } else {
        false
    }
}

#[cfg(target_os = "windows")]
use windows::Foundation::{EventRegistrationToken, TypedEventHandler};
#[cfg(target_os = "windows")]
use windows::Media::Control::{
    CurrentSessionChangedEventArgs, GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionMediaProperties,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus, MediaPropertiesChangedEventArgs,
    PlaybackInfoChangedEventArgs, SessionsChangedEventArgs, TimelinePropertiesChangedEventArgs,
};
#[cfg(target_os = "windows")]
use windows::Media::{MediaPlaybackAutoRepeatMode, MediaPlaybackType};

#[cfg(target_os = "windows")]
pub fn timespan_to_ms(duration: windows::Foundation::TimeSpan) -> u64 {
    if duration.Duration <= 0 {
        0
    } else {
        (duration.Duration / 10_000) as u64
    }
}

#[cfg(target_os = "windows")]
pub fn repeat_mode_to_string(mode: MediaPlaybackAutoRepeatMode) -> String {
    if mode == MediaPlaybackAutoRepeatMode::Track {
        "track".to_string()
    } else if mode == MediaPlaybackAutoRepeatMode::List {
        "list".to_string()
    } else {
        "none".to_string()
    }
}

/// Derive the display name from a raw GSMTC `SourceAppUserModelId`.
///
/// Keeps the historical derivation (leaf after the last `\`, trailing `.exe`
/// stripped) so existing `app_name` consumers see no change. This is a pure
/// function so it can be unit-tested on every platform; the raw AUMID itself
/// must stay available separately (see `media_session_source_app_id`) because
/// `shell:AppsFolder` activation requires the full identifier, not this leaf.
pub fn media_display_name_from_source_app_id(raw: &str) -> Option<String> {
    let leaf = raw.split('\\').next_back().unwrap_or(raw);
    let name = leaf.trim_end_matches(".exe");
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

#[cfg(target_os = "windows")]
pub fn media_session_source_app_id(
    session: &GlobalSystemMediaTransportControlsSession,
) -> Option<String> {
    session
        .SourceAppUserModelId()
        .ok()
        .map(|value| value.to_string())
        .map(|raw| raw.trim().to_string())
        .filter(|raw| !raw.is_empty())
}

#[cfg(target_os = "windows")]
pub fn media_session_app_name(
    session: &GlobalSystemMediaTransportControlsSession,
) -> Option<String> {
    media_session_source_app_id(session)
        .as_deref()
        .and_then(media_display_name_from_source_app_id)
}

#[cfg(target_os = "windows")]
struct ActiveSession {
    session: GlobalSystemMediaTransportControlsSession,
    playback_token: EventRegistrationToken,
    props_token: EventRegistrationToken,
    timeline_token: EventRegistrationToken,
}

pub struct MediaEventManager {
    #[cfg(target_os = "windows")]
    app_handle: tauri::AppHandle,
    #[cfg(target_os = "windows")]
    session_manager: GlobalSystemMediaTransportControlsSessionManager,
    #[cfg(target_os = "windows")]
    active_session: Mutex<Option<ActiveSession>>,
    #[cfg(target_os = "windows")]
    last_emitted_art_key: Mutex<Option<(String, String)>>,
}

pub static MEDIA_MANAGER: OnceLock<Arc<MediaEventManager>> = OnceLock::new();

impl MediaEventManager {
    #[cfg(target_os = "windows")]
    pub fn init(app_handle: &tauri::AppHandle) -> Result<Arc<Self>, String> {
        ensure_com_initialized();
        let session_manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .map_err(|e| format!("Failed to request session manager: {}", e))?
            .get()
            .map_err(|e| format!("Failed to get session manager: {}", e))?;

        let manager = Arc::new(Self {
            app_handle: app_handle.clone(),
            session_manager: session_manager.clone(),
            active_session: Mutex::new(None),
            last_emitted_art_key: Mutex::new(None),
        });

        let weak = Arc::downgrade(&manager);
        let handler = TypedEventHandler::new(
            move |_sm: &Option<GlobalSystemMediaTransportControlsSessionManager>,
                  _args: &Option<CurrentSessionChangedEventArgs>| {
                if let Some(mgr) = weak.upgrade() {
                    mgr.handle_current_session_changed();
                }
                Ok(())
            },
        );
        let _ = session_manager.CurrentSessionChanged(&handler);

        let weak_sessions = Arc::downgrade(&manager);
        let sessions_handler = TypedEventHandler::new(
            move |_sm: &Option<GlobalSystemMediaTransportControlsSessionManager>,
                  _args: &Option<SessionsChangedEventArgs>| {
                if let Some(mgr) = weak_sessions.upgrade() {
                    mgr.handle_current_session_changed();
                }
                Ok(())
            },
        );
        let _ = session_manager.SessionsChanged(&sessions_handler);

        let _ = MEDIA_REFRESH_HOOK.set(|| {
            if let Some(mgr) = MEDIA_MANAGER.get() {
                mgr.handle_current_session_changed();
            }
        });

        // Initial session bind
        manager.handle_current_session_changed();

        Ok(manager)
    }

    #[cfg(not(target_os = "windows"))]
    pub fn init(_app_handle: &tauri::AppHandle) -> Result<Arc<Self>, String> {
        Ok(Arc::new(Self {}))
    }

    #[cfg(target_os = "windows")]
    pub fn handle_current_session_changed(self: &Arc<Self>) {
        ensure_com_initialized();
        let mode = current_media_source_mode();
        let new_session = select_preferred_session(&self.session_manager, mode);

        let mut lock = self.active_session.lock().unwrap();
        if let (Some(active), Some(new_s)) = (lock.as_ref(), new_session.as_ref()) {
            if active.session == *new_s {
                drop(lock);
                self.emit_media_update();
                return;
            }
        }
        if lock.is_none() && new_session.is_none() {
            drop(lock);
            return;
        }

        // Clean up old session tokens
        if let Some(old) = lock.take() {
            let _ = old.session.RemovePlaybackInfoChanged(old.playback_token);
            let _ = old.session.RemoveMediaPropertiesChanged(old.props_token);
            let _ = old
                .session
                .RemoveTimelinePropertiesChanged(old.timeline_token);
        }

        if let Some(session) = new_session {
            let active = self.bind_session_listeners(session);
            *lock = Some(active);
        }

        drop(lock);

        // Reset the artwork dedup key on an actual session switch: the new
        // session may expose the same app/title/artist key with artwork that
        // was never sent in this session context, and a stale key would strip
        // it as a "duplicate".
        if let Ok(mut last_key) = self.last_emitted_art_key.lock() {
            *last_key = None;
        }

        self.emit_media_update();
    }

    #[cfg(target_os = "windows")]
    fn bind_session_listeners(
        self: &Arc<Self>,
        session: GlobalSystemMediaTransportControlsSession,
    ) -> ActiveSession {
        let weak_playback = Arc::downgrade(self);
        let playback_token = session
            .PlaybackInfoChanged(&TypedEventHandler::new(
                move |_session: &Option<GlobalSystemMediaTransportControlsSession>,
                      _args: &Option<PlaybackInfoChangedEventArgs>| {
                    if let Some(mgr) = weak_playback.upgrade() {
                        mgr.emit_media_update();
                    }
                    Ok(())
                },
            ))
            .unwrap_or_default();

        let weak_props = Arc::downgrade(self);
        let props_token = session
            .MediaPropertiesChanged(&TypedEventHandler::new(
                move |_session: &Option<GlobalSystemMediaTransportControlsSession>,
                      _args: &Option<MediaPropertiesChangedEventArgs>| {
                    if let Some(mgr) = weak_props.upgrade() {
                        mgr.handle_media_properties_changed();
                    }
                    Ok(())
                },
            ))
            .unwrap_or_default();

        let weak_timeline = Arc::downgrade(self);
        let timeline_token = session
            .TimelinePropertiesChanged(&TypedEventHandler::new(
                move |_session: &Option<GlobalSystemMediaTransportControlsSession>,
                      _args: &Option<TimelinePropertiesChangedEventArgs>| {
                    if let Some(mgr) = weak_timeline.upgrade() {
                        mgr.emit_media_update();
                    }
                    Ok(())
                },
            ))
            .unwrap_or_default();

        ActiveSession {
            session,
            playback_token,
            props_token,
            timeline_token,
        }
    }

    #[cfg(target_os = "windows")]
    fn handle_media_properties_changed(&self) {
        ensure_com_initialized();
        let session = {
            let lock = self.active_session.lock().unwrap();
            lock.as_ref().map(|active| active.session.clone())
        };

        if let Some(session) = session {
            if let Ok(props) = session
                .TryGetMediaPropertiesAsync()
                .and_then(|operation| operation.get())
            {
                let title = props
                    .Title()
                    .map(|value| value.to_string())
                    .unwrap_or_default();
                let artist = props
                    .Artist()
                    .map(|value| value.to_string())
                    .unwrap_or_default();
                let source = media_session_app_name(&session).unwrap_or_default();
                invalidate_cached_media_art_for_source(&source, &title, &artist);
            }
        }
        if let Ok(mut last_key) = self.last_emitted_art_key.lock() {
            *last_key = None;
        }
        self.emit_media_update();
    }

    pub fn emit_media_update(&self) {
        #[cfg(target_os = "windows")]
        {
            use tauri::Emitter;
            ensure_com_initialized();
            let session_opt = {
                let lock = self.active_session.lock().unwrap();
                lock.as_ref().map(|a| a.session.clone())
            };

            let mut payload = self.build_payload(session_opt.as_ref());
            if let Ok(mut last_key) = self.last_emitted_art_key.lock() {
                match payload.media.as_mut() {
                    Some(media) => {
                        let current_key = normalize_sourced_media_key(
                            media.app_name.as_deref().unwrap_or(""),
                            &media.title,
                            &media.artist,
                        );
                        // Avoid repeated base64 IPC transfer when the track hasn't
                        // changed, while still letting a later emit deliver art that
                        // a previous extraction failed to find (see dedupe_album_art).
                        if !dedupe_album_art(&mut last_key, &current_key, media.album_art.is_some())
                        {
                            media.album_art = None;
                        }
                    }
                    None => {
                        *last_key = None;
                    }
                }
            }
            let _ = self.app_handle.emit("media://update", &payload);
        }
    }

    #[cfg(target_os = "windows")]
    pub fn build_payload(
        &self,
        session: Option<&GlobalSystemMediaTransportControlsSession>,
    ) -> MediaUpdatePayload {
        self.build_payload_inner(session, false)
    }

    #[cfg(target_os = "windows")]
    pub fn build_fresh_payload(
        &self,
        session: Option<&GlobalSystemMediaTransportControlsSession>,
    ) -> MediaUpdatePayload {
        self.build_payload_inner(session, true)
    }

    #[cfg(target_os = "windows")]
    fn build_payload_inner(
        &self,
        session: Option<&GlobalSystemMediaTransportControlsSession>,
        refresh_art: bool,
    ) -> MediaUpdatePayload {
        let session = match session {
            Some(s) => s,
            None => {
                return MediaUpdatePayload {
                    media: None,
                    timeline: None,
                    playback_info: None,
                }
            }
        };

        let mut can_seek_opt: Option<bool> = None;
        let playback_info = session.GetPlaybackInfo().ok().map(|info| {
            let status = match info
                .PlaybackStatus()
                .unwrap_or(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Closed)
            {
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing => "Playing",
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused => "Paused",
                GlobalSystemMediaTransportControlsSessionPlaybackStatus::Stopped => "Stopped",
                _ => "Closed",
            }
            .to_string();
            let is_playing = status == "Playing";
            let controls = info.Controls().ok();
            if let Some(ref c) = controls {
                can_seek_opt = c.IsPlaybackPositionEnabled().ok();
            }
            let can_play = controls
                .as_ref()
                .map(|c| c.IsPlayEnabled().unwrap_or(false))
                .unwrap_or(false);
            let can_pause = controls
                .as_ref()
                .map(|c| c.IsPauseEnabled().unwrap_or(false))
                .unwrap_or(false);
            let can_skip_next = controls
                .as_ref()
                .map(|c| c.IsNextEnabled().unwrap_or(false))
                .unwrap_or(false);
            let can_skip_previous = controls
                .as_ref()
                .map(|c| c.IsPreviousEnabled().unwrap_or(false))
                .unwrap_or(false);
            let shuffle = info.IsShuffleActive().ok().and_then(|v| v.Value().ok());
            let shuffle_supported = shuffle.is_some();
            let shuffle_enabled = shuffle.unwrap_or(false);
            let repeat = info.AutoRepeatMode().ok().and_then(|v| v.Value().ok());
            let repeat_supported = repeat.is_some();
            let repeat_mode = repeat
                .map(|m| match m {
                    MediaPlaybackAutoRepeatMode::Track => "Track",
                    MediaPlaybackAutoRepeatMode::List => "List",
                    _ => "None",
                })
                .unwrap_or("None")
                .to_string();

            PlaybackDetails {
                status,
                is_playing,
                can_play,
                can_pause,
                can_skip_next,
                can_skip_previous,
                shuffle_enabled,
                repeat_mode,
                shuffle_supported,
                repeat_supported,
            }
        });

        let timeline = session.GetTimelineProperties().ok().map(|tl| {
            let position_ms = tl.Position().map(timespan_to_ms).unwrap_or(0);
            let duration_ms = tl.EndTime().map(timespan_to_ms).unwrap_or(0);
            let last_updated_at = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            TimelineDetails {
                position_ms,
                duration_ms,
                last_updated_at,
                can_seek: can_seek_opt,
            }
        });

        // Expose the raw AUMID separately from the display name: app focus must
        // activate the raw identifier, never the derived leaf name.
        let source_app_id = media_session_source_app_id(session);
        let app_name = source_app_id
            .as_deref()
            .and_then(media_display_name_from_source_app_id);

        let media = match session.TryGetMediaPropertiesAsync().and_then(|op| op.get()) {
            Ok(props) => {
                let title = props.Title().map(|s| s.to_string()).unwrap_or_default();
                let artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
                let album = props
                    .AlbumTitle()
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                let genres = props.Genres().ok().map(|g| {
                    let mut list = Vec::new();
                    if let Ok(size) = g.Size() {
                        for i in 0..size {
                            if let Ok(val) = g.GetAt(i) {
                                list.push(val.to_string());
                            }
                        }
                    }
                    list
                });

                let (album_art, accent_color) = self.get_or_extract_art(
                    &props,
                    app_name.as_deref().unwrap_or(""),
                    &title,
                    &artist,
                    refresh_art,
                );

                Some(MediaDetails {
                    title,
                    artist,
                    album,
                    album_art,
                    accent_color,
                    genres,
                    app_name,
                    source_app_id,
                })
            }
            Err(_) => None,
        };

        MediaUpdatePayload {
            media,
            timeline,
            playback_info,
        }
    }

    #[cfg(target_os = "windows")]
    fn get_or_extract_art(
        &self,
        props: &GlobalSystemMediaTransportControlsSessionMediaProperties,
        source: &str,
        title: &str,
        artist: &str,
        refresh_art: bool,
    ) -> (Option<String>, Option<[u8; 3]>) {
        if !refresh_art {
            if let Some(cached) = get_cached_media_art_for_source(source, title, artist) {
                return (cached.thumbnail, Some(cached.accent_color));
            }
        }

        let (thumbnail, accent_color) = extract_art_and_palette_from_props(props);
        let color_arr = accent_color.unwrap_or([128, 128, 128]);
        // put_cached_media_art_for_source ignore les entrées sans thumbnail :
        // un extract raté (art pas encore chargé) n'est jamais mis en cache
        // négativement, donc un emit timeline/properties ultérieur retentera
        // l'extraction au lieu de laisser l'art manquant pour tout le track.
        put_cached_media_art_for_source(
            source,
            title,
            artist,
            MediaArtCacheEntry {
                thumbnail: thumbnail.clone(),
                accent_color: color_arr,
            },
        );

        (thumbnail, accent_color)
    }

    #[cfg(target_os = "windows")]
    pub fn get_current_session(&self) -> Option<GlobalSystemMediaTransportControlsSession> {
        let lock = self.active_session.lock().unwrap();
        lock.as_ref().map(|a| a.session.clone())
    }
}

#[cfg(target_os = "windows")]
pub fn get_session_manager() -> Result<GlobalSystemMediaTransportControlsSessionManager, String> {
    ensure_com_initialized();
    if let Some(mgr) = MEDIA_MANAGER.get() {
        return Ok(mgr.session_manager.clone());
    }
    GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
        .map_err(|e| format!("Failed to request session manager: {}", e))?
        .get()
        .map_err(|e| format!("Failed to get session manager: {}", e))
}

#[cfg(target_os = "windows")]
pub fn select_preferred_session(
    session_manager: &GlobalSystemMediaTransportControlsSessionManager,
    mode: MediaSourceMode,
) -> Option<GlobalSystemMediaTransportControlsSession> {
    let windows_current = session_manager.GetCurrentSession().ok();
    let windows_current_aumid = windows_current
        .as_ref()
        .and_then(|session| session.SourceAppUserModelId().ok())
        .map(|aumid| aumid.to_string())
        .unwrap_or_default();
    let sessions = session_manager.GetSessions().ok()?;
    let count = sessions.Size().ok()?;
    let mut raw_sessions = Vec::with_capacity(count as usize);
    let mut candidates = Vec::with_capacity(count as usize);

    for i in 0..count {
        let Ok(session) = sessions.GetAt(i) else {
            continue;
        };
        let aumid = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_default();
        let playback_info = session.GetPlaybackInfo().ok();
        let is_playing = playback_info
            .as_ref()
            .and_then(|info| info.PlaybackStatus().ok())
            .map(|status| {
                status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
            })
            .unwrap_or(false);
        let playback_type = playback_info
            .as_ref()
            .and_then(|info| info.PlaybackType().ok())
            .and_then(|playback_type| playback_type.Value().ok())
            .map(|playback_type| {
                if playback_type == MediaPlaybackType::Music {
                    MediaPlaybackKind::Music
                } else if playback_type == MediaPlaybackType::Video {
                    MediaPlaybackKind::Video
                } else if playback_type == MediaPlaybackType::Image {
                    MediaPlaybackKind::Image
                } else {
                    MediaPlaybackKind::Unknown
                }
            })
            .unwrap_or(MediaPlaybackKind::Unknown);
        let is_windows_current = windows_current
            .as_ref()
            .map(|curr| *curr == session)
            .unwrap_or(false);
        let has_non_empty_title = session
            .TryGetMediaPropertiesAsync()
            .and_then(|op| op.get())
            .ok()
            .and_then(|props| props.Title().ok())
            .map(|t| !t.to_string().trim().is_empty())
            .unwrap_or(false);

        candidates.push(SessionCandidate {
            aumid,
            is_playing,
            is_windows_current,
            has_non_empty_title,
            playback_type,
        });
        raw_sessions.push(session);
    }

    mark_unique_windows_current(&mut candidates, &windows_current_aumid);
    pick_best_session_index(&candidates, mode).and_then(|idx| raw_sessions.into_iter().nth(idx))
}

#[cfg(target_os = "windows")]
pub fn get_current_session() -> Result<GlobalSystemMediaTransportControlsSession, String> {
    if let Some(mgr) = MEDIA_MANAGER.get() {
        return mgr
            .get_current_session()
            .ok_or_else(|| "No active music session matching filter".to_string());
    }
    let manager = get_session_manager()?;
    select_preferred_session(&manager, current_media_source_mode())
        .ok_or_else(|| "No active music session matching filter".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(aumid: &str, is_playing: bool, is_windows_current: bool) -> SessionCandidate {
        candidate_with_playback(
            aumid,
            is_playing,
            is_windows_current,
            MediaPlaybackKind::Unknown,
        )
    }

    fn candidate_with_playback(
        aumid: &str,
        is_playing: bool,
        is_windows_current: bool,
        playback_type: MediaPlaybackKind,
    ) -> SessionCandidate {
        SessionCandidate {
            aumid: aumid.to_string(),
            is_playing,
            is_windows_current,
            has_non_empty_title: true,
            playback_type,
        }
    }

    #[test]
    fn test_classify_media_source_spotify_music_and_browsers() {
        assert_eq!(
            classify_media_source("Spotify.exe"),
            MediaSourceKind::Spotify
        );
        assert_eq!(
            classify_media_source(r"C:\Users\User\AppData\Roaming\Spotify\Spotify.exe"),
            MediaSourceKind::Spotify
        );
        assert_eq!(
            classify_media_source("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"),
            MediaSourceKind::Spotify
        );

        assert_eq!(
            classify_media_source("AppleInc.AppleMusicWin_nme38p3y80vfe!App"),
            MediaSourceKind::MusicApp
        );
        assert_eq!(
            classify_media_source("Deezer.62021768415AF_q7s7y6w0t!App"),
            MediaSourceKind::MusicApp
        );
        assert_eq!(
            classify_media_source("MusicBee.exe"),
            MediaSourceKind::MusicApp
        );

        assert_eq!(classify_media_source("chrome.exe"), MediaSourceKind::Other);
        assert_eq!(classify_media_source("msedge.exe"), MediaSourceKind::Other);
        assert_eq!(classify_media_source("firefox.exe"), MediaSourceKind::Other);
        assert_eq!(classify_media_source("vlc.exe"), MediaSourceKind::Other);
        assert_eq!(classify_media_source("Discord.exe"), MediaSourceKind::Other);

        assert_eq!(
            classify_session_media_source("Chrome", MediaPlaybackKind::Music),
            MediaSourceKind::MusicApp
        );
        assert_eq!(
            classify_session_media_source("Chrome", MediaPlaybackKind::Video),
            MediaSourceKind::Other
        );
        assert_eq!(
            classify_session_media_source("Chrome", MediaPlaybackKind::Unknown),
            MediaSourceKind::Other
        );
        assert_eq!(
            classify_session_media_source("vlc.exe", MediaPlaybackKind::Music),
            MediaSourceKind::Other
        );
    }

    #[test]
    fn test_pick_best_session_prioritizes_spotify_and_ignores_youtube() {
        // Browser video stays ignored in MusicSpotify and SpotifyOnly modes.
        let browser_only = vec![candidate_with_playback(
            "chrome.exe",
            true,
            true,
            MediaPlaybackKind::Video,
        )];
        assert_eq!(
            pick_best_session_index(&browser_only, MediaSourceMode::MusicSpotify),
            None
        );
        assert_eq!(
            pick_best_session_index(&browser_only, MediaSourceMode::SpotifyOnly),
            None
        );
        assert_eq!(
            pick_best_session_index(&browser_only, MediaSourceMode::All),
            Some(0)
        );

        // Chrome video playing (Windows current) + Spotify paused -> Spotify wins
        let mixed_paused_spotify = vec![
            candidate_with_playback("chrome.exe", true, true, MediaPlaybackKind::Video),
            candidate("Spotify.exe", false, false),
        ];
        assert_eq!(
            pick_best_session_index(&mixed_paused_spotify, MediaSourceMode::MusicSpotify),
            Some(1)
        );

        // Apple Music playing + Spotify playing -> Spotify wins priority
        let both_playing = vec![
            candidate("AppleInc.AppleMusicWin_123!App", true, true),
            candidate("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", true, false),
        ];
        assert_eq!(
            pick_best_session_index(&both_playing, MediaSourceMode::MusicSpotify),
            Some(1)
        );

        // Spotify paused + Apple Music playing -> active playing music wins in MusicSpotify, Spotify stays forced in SpotifyOnly
        let apple_playing_spotify_paused = vec![
            candidate("Spotify.exe", false, false),
            candidate("AppleInc.AppleMusicWin_123!App", true, true),
        ];
        assert_eq!(
            pick_best_session_index(&apple_playing_spotify_paused, MediaSourceMode::MusicSpotify),
            Some(1)
        );
        assert_eq!(
            pick_best_session_index(&apple_playing_spotify_paused, MediaSourceMode::SpotifyOnly),
            Some(0)
        );
    }

    #[test]
    fn test_browser_music_is_selected_without_allowing_browser_video() {
        let chrome_music = vec![candidate_with_playback(
            "Chrome",
            true,
            false,
            MediaPlaybackKind::Music,
        )];
        assert_eq!(
            pick_best_session_index(&chrome_music, MediaSourceMode::MusicSpotify),
            Some(0)
        );

        let chrome_video = vec![candidate_with_playback(
            "Chrome",
            true,
            false,
            MediaPlaybackKind::Video,
        )];
        assert_eq!(
            pick_best_session_index(&chrome_video, MediaSourceMode::MusicSpotify),
            None
        );
    }

    #[test]
    fn test_all_mode_prefers_active_playback_over_stale_or_paused_current() {
        let paused_current = vec![
            candidate("Spotify.exe", false, true),
            candidate_with_playback("Chrome", true, false, MediaPlaybackKind::Music),
        ];
        assert_eq!(
            pick_best_session_index(&paused_current, MediaSourceMode::All),
            Some(1)
        );

        let playing_current = vec![
            candidate_with_playback("Chrome", true, false, MediaPlaybackKind::Music),
            candidate("Spotify.exe", true, true),
        ];
        assert_eq!(
            pick_best_session_index(&playing_current, MediaSourceMode::All),
            Some(1)
        );
    }

    #[test]
    fn test_current_aumid_fallback_requires_a_unique_session() {
        let mut unique = vec![
            candidate("Chrome", false, false),
            candidate("Spotify.exe", false, false),
        ];
        mark_unique_windows_current(&mut unique, "Chrome");
        assert!(unique[0].is_windows_current);
        assert!(!unique[1].is_windows_current);

        let mut duplicate = vec![
            candidate("Chrome", false, false),
            candidate("Chrome", true, false),
        ];
        mark_unique_windows_current(&mut duplicate, "Chrome");
        assert!(duplicate
            .iter()
            .all(|candidate| !candidate.is_windows_current));
    }
}
