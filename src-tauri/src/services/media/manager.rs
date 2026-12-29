#[cfg(target_os = "windows")]
use super::art::{
    extract_art_and_palette_from_props, get_cached_media_art_for_source,
    invalidate_cached_media_art_for_source, normalize_sourced_media_key,
    put_cached_media_art_for_source, MediaArtCacheEntry,
};
#[cfg(target_os = "windows")]
use super::selection::{
    current_media_source_mode, dedupe_album_art, mark_unique_windows_current,
    media_display_name_from_source_app_id, pick_best_session_index, MediaPlaybackKind,
    MediaSourceMode, SessionCandidate, MEDIA_REFRESH_HOOK,
};
#[cfg(target_os = "windows")]
use super::types::{MediaDetails, MediaUpdatePayload, PlaybackDetails, TimelineDetails};
#[cfg(target_os = "windows")]
use crate::services::com::ensure_com_initialized;
#[cfg(target_os = "windows")]
use std::sync::Mutex;
use std::sync::{Arc, OnceLock};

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

        let mut lock = self
            .active_session
            .lock()
            .unwrap_or_else(|p| p.into_inner());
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
            let lock = self
                .active_session
                .lock()
                .unwrap_or_else(|p| p.into_inner());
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
                let lock = self
                    .active_session
                    .lock()
                    .unwrap_or_else(|p| p.into_inner());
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
                .map(repeat_mode_to_string)
                .unwrap_or_else(|| "none".to_string());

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

                let source_key = app_name.as_deref().unwrap_or("");
                let current_key = normalize_sourced_media_key(source_key, &title, &artist);
                let art_already_emitted = !refresh_art
                    && self
                        .last_emitted_art_key
                        .lock()
                        .ok()
                        .and_then(|k| k.clone())
                        .as_ref()
                        == Some(&current_key);

                let (album_art, accent_color) = if art_already_emitted {
                    (
                        None,
                        get_cached_media_art_for_source(source_key, &title, &artist).and_then(
                            |c| (c.accent_color != [128, 128, 128]).then_some(c.accent_color),
                        ),
                    )
                } else {
                    self.get_or_extract_art(&props, source_key, &title, &artist, refresh_art)
                };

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
                let real_accent =
                    (cached.accent_color != [128, 128, 128]).then_some(cached.accent_color);
                return (cached.thumbnail, real_accent);
            }
        }

        let (thumbnail, accent_color) = extract_art_and_palette_from_props(props);
        let color_arr = accent_color.unwrap_or([128, 128, 128]);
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
        let lock = self
            .active_session
            .lock()
            .unwrap_or_else(|p| p.into_inner());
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
    ensure_com_initialized();
    if let Some(mgr) = MEDIA_MANAGER.get() {
        return mgr
            .get_current_session()
            .ok_or_else(|| "No active music session matching filter".to_string());
    }
    let manager = get_session_manager()?;
    select_preferred_session(&manager, current_media_source_mode())
        .ok_or_else(|| "No active music session matching filter".to_string())
}
