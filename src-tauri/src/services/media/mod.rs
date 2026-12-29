pub mod art;
pub mod manager;
pub mod selection;
pub mod types;

pub use art::*;
pub use manager::*;
pub use selection::*;
pub use types::*;

use crate::services::com::ensure_com_initialized;

#[cfg(target_os = "windows")]
use windows::core::HSTRING;
#[cfg(target_os = "windows")]
use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus;
#[cfg(target_os = "windows")]
use windows::Media::MediaPlaybackAutoRepeatMode;

fn ensure_transport_accepted(accepted: bool, error: &str) -> Result<(), String> {
    if accepted {
        Ok(())
    } else {
        Err(error.to_string())
    }
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn extract_accent_color(
    title: Option<String>,
    artist: Option<String>,
) -> Result<AccentColorResult, String> {
    ensure_com_initialized();
    let session = get_current_session()?;
    let source = media_session_app_name(&session).unwrap_or_default();
    if let (Some(ref t), Some(ref a)) = (&title, &artist) {
        if let Some(cached) = get_cached_media_art_for_source(&source, t, a) {
            return Ok(cached.into());
        }
    }

    let props = session
        .TryGetMediaPropertiesAsync()
        .map_err(|e| format!("Failed to get media properties: {}", e))?
        .get()
        .map_err(|e| format!("Properties async op failed: {}", e))?;

    let track_title = props.Title().map(|s| s.to_string()).unwrap_or_default();
    let track_artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();

    if !track_title.is_empty() || !track_artist.is_empty() {
        if let Some(cached) = get_cached_media_art_for_source(&source, &track_title, &track_artist)
        {
            return Ok(cached.into());
        }
    }

    let (thumbnail, accent_color) = extract_art_and_palette_from_props(&props);
    let color_arr = accent_color.unwrap_or([128, 128, 128]);
    let entry = MediaArtCacheEntry {
        accent_color: color_arr,
        thumbnail,
    };
    // Sans thumbnail, put_cached_media_art_for_source ne cache rien (pas de
    // cache négatif) : un appel ultérieur retentera l'extraction.
    put_cached_media_art_for_source(&source, &track_title, &track_artist, entry.clone());
    Ok(entry.into())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn extract_accent_color(
    _title: Option<String>,
    _artist: Option<String>,
) -> Result<AccentColorResult, String> {
    Err("Accent color extraction not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_current_media_update() -> Result<MediaUpdatePayload, String> {
    if let Some(mgr) = MEDIA_MANAGER.get() {
        let session = mgr.get_current_session();
        Ok(mgr.build_fresh_payload(session.as_ref()))
    } else {
        Ok(MediaUpdatePayload {
            media: None,
            timeline: None,
            playback_info: None,
        })
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_current_media_update() -> Result<MediaUpdatePayload, String> {
    Ok(MediaUpdatePayload {
        media: None,
        timeline: None,
        playback_info: None,
    })
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_media_timeline() -> Result<MediaTimeline, String> {
    let session = get_current_session()?;
    let timeline = session
        .GetTimelineProperties()
        .map_err(|e| format!("Failed to get timeline properties: {}", e))?;
    let position_ms = timeline
        .Position()
        .map(timespan_to_ms)
        .map_err(|e| format!("Failed to get position: {}", e))?;
    let duration_ms = timeline
        .EndTime()
        .map(timespan_to_ms)
        .map_err(|e| format!("Failed to get duration: {}", e))?;
    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let controls = playback_info
        .Controls()
        .map_err(|e| format!("Failed to get controls: {}", e))?;
    let can_seek = controls
        .IsPlaybackPositionEnabled()
        .map_err(|e| format!("Failed to check seek support: {}", e))?;
    Ok(MediaTimeline {
        position_ms,
        duration_ms,
        can_seek,
    })
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_media_timeline() -> Result<MediaTimeline, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn seek_media(position_ms: u64) -> Result<(), String> {
    let session = get_current_session()?;
    let max_position_ms = i64::MAX as u64 / 10_000;
    if position_ms > max_position_ms {
        return Err("Playback position is too large".to_string());
    }
    let requested_position = (position_ms as i64) * 10_000;
    session
        .TryChangePlaybackPositionAsync(requested_position)
        .map_err(|e| format!("Failed to seek: {}", e))?
        .get()
        .map_err(|e| format!("Seek failed: {}", e))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn seek_media(_position_ms: u64) -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_media_playback_info() -> Result<MediaPlaybackInfo, String> {
    let session = get_current_session()?;
    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let repeat = playback_info
        .AutoRepeatMode()
        .ok()
        .and_then(|v| v.Value().ok());
    let repeat_supported = repeat.is_some();
    let repeat_mode = repeat
        .map(repeat_mode_to_string)
        .unwrap_or_else(|| "none".to_string());
    let shuffle = playback_info
        .IsShuffleActive()
        .ok()
        .and_then(|v| v.Value().ok());
    let shuffle_supported = shuffle.is_some();
    let is_shuffle = shuffle.unwrap_or(false);
    Ok(MediaPlaybackInfo {
        repeat_mode,
        is_shuffle,
        repeat_supported,
        shuffle_supported,
    })
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn get_media_playback_info() -> Result<MediaPlaybackInfo, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_toggle_repeat() -> Result<String, String> {
    let session = get_current_session()?;
    let is_spotify = session
        .SourceAppUserModelId()
        .ok()
        .map(|s| classify_media_source(&s.to_string()) == MediaSourceKind::Spotify)
        .unwrap_or(false);
    if is_spotify {
        if let Some(updated) = crate::services::spotify::try_spotify_cycle_repeat() {
            return Ok(updated);
        }
    }
    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let current_mode = playback_info
        .AutoRepeatMode()
        .ok()
        .and_then(|v| v.Value().ok())
        .ok_or_else(|| "La boucle n'est pas disponible pour cette source".to_string())?;
    let next_mode = if current_mode == MediaPlaybackAutoRepeatMode::None {
        MediaPlaybackAutoRepeatMode::List
    } else if current_mode == MediaPlaybackAutoRepeatMode::List {
        MediaPlaybackAutoRepeatMode::Track
    } else {
        MediaPlaybackAutoRepeatMode::None
    };
    let changed = session
        .TryChangeAutoRepeatModeAsync(next_mode)
        .map_err(|e| format!("Failed to change repeat mode: {}", e))?
        .get()
        .map_err(|e| format!("Repeat mode operation failed: {}", e))?;
    ensure_transport_accepted(changed, "La source a refusé le changement de boucle")?;
    Ok(repeat_mode_to_string(next_mode))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_toggle_repeat() -> Result<String, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_toggle_shuffle() -> Result<bool, String> {
    let session = get_current_session()?;
    let is_spotify = session
        .SourceAppUserModelId()
        .ok()
        .map(|s| classify_media_source(&s.to_string()) == MediaSourceKind::Spotify)
        .unwrap_or(false);
    if is_spotify {
        if let Some(updated) = crate::services::spotify::try_spotify_toggle_shuffle() {
            return Ok(updated);
        }
    }
    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let current_shuffle = playback_info
        .IsShuffleActive()
        .ok()
        .and_then(|v| v.Value().ok())
        .ok_or_else(|| "L'aléatoire n'est pas disponible pour cette source".to_string())?;
    let next_shuffle = !current_shuffle;
    let changed = session
        .TryChangeShuffleActiveAsync(next_shuffle)
        .map_err(|e| format!("Failed to toggle shuffle: {}", e))?
        .get()
        .map_err(|e| format!("Shuffle operation failed: {}", e))?;
    ensure_transport_accepted(changed, "La source a refusé le changement d'aléatoire")?;
    Ok(next_shuffle)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_toggle_shuffle() -> Result<bool, String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn pause_other_sessions() -> Result<(), String> {
    let manager = get_session_manager()?;
    let current_session = get_current_session()?;
    let sessions = manager
        .GetSessions()
        .map_err(|e| format!("Failed to get sessions: {}", e))?;
    let count = sessions
        .Size()
        .map_err(|e| format!("Failed to get session count: {}", e))?;
    for index in 0..count {
        let session = sessions
            .GetAt(index)
            .map_err(|e| format!("Failed to get session: {}", e))?;
        if session == current_session {
            continue;
        }
        let playback_info = session
            .GetPlaybackInfo()
            .map_err(|e| format!("Failed to get playback info: {}", e))?;
        let playback_status = playback_info
            .PlaybackStatus()
            .map_err(|e| format!("Failed to get playback status: {}", e))?;
        if playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            let _ = session
                .TryPauseAsync()
                .map_err(|e| format!("Failed to pause session: {}", e))?
                .get();
        }
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn pause_other_sessions() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_media_session() -> Result<Option<MediaInfo>, String> {
    let session = match get_current_session() {
        Ok(s) => s,
        Err(_) => return Ok(None),
    };

    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|e| format!("Failed to get playback info: {}", e))?;
    let playback_status = playback_info
        .PlaybackStatus()
        .map_err(|e| format!("Failed to get playback status: {}", e))?;
    let is_playing =
        playback_status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;

    let properties = session
        .TryGetMediaPropertiesAsync()
        .map_err(|e| format!("Failed to request media properties: {}", e))?
        .get()
        .map_err(|e| format!("Failed to get media properties: {}", e))?;

    let title = properties
        .Title()
        .map(|s: HSTRING| s.to_string())
        .unwrap_or_default();
    let artist = properties
        .Artist()
        .map(|s: HSTRING| s.to_string())
        .unwrap_or_default();
    let album = properties
        .AlbumTitle()
        .map(|s: HSTRING| s.to_string())
        .ok()
        .filter(|s| !s.is_empty());
    let source_app_id = media_session_source_app_id(&session);
    let app_name = source_app_id
        .as_deref()
        .and_then(media_display_name_from_source_app_id);

    Ok(Some(MediaInfo {
        title,
        artist,
        album,
        is_playing,
        app_name,
        source_app_id,
    }))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn get_media_session() -> Result<Option<MediaInfo>, String> {
    Ok(None)
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_play_pause() -> Result<(), String> {
    let session = get_current_session()?;
    session
        .TryTogglePlayPauseAsync()
        .map_err(|e| format!("Failed to toggle play/pause: {}", e))?
        .get()
        .map_err(|e| format!("Play/pause failed: {}", e))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_play_pause() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_pause() -> Result<(), String> {
    let session = get_current_session()?;
    let accepted = session
        .TryPauseAsync()
        .map_err(|e| format!("Failed to pause: {}", e))?
        .get()
        .map_err(|e| format!("Pause failed: {}", e))?;
    ensure_transport_accepted(accepted, "La source a refusé la mise en pause")?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_pause() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_next() -> Result<(), String> {
    let session = get_current_session()?;
    session
        .TrySkipNextAsync()
        .map_err(|e| format!("Failed to skip next: {}", e))?
        .get()
        .map_err(|e| format!("Skip next failed: {}", e))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_next() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn media_previous() -> Result<(), String> {
    let session = get_current_session()?;
    session
        .TrySkipPreviousAsync()
        .map_err(|e| format!("Failed to skip previous: {}", e))?
        .get()
        .map_err(|e| format!("Skip previous failed: {}", e))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn media_previous() -> Result<(), String> {
    Err("Media controls not supported on this platform".to_string())
}

#[cfg(test)]
mod tests {
    use super::ensure_transport_accepted;

    #[test]
    fn native_transport_rejection_is_not_reported_as_success() {
        assert!(ensure_transport_accepted(true, "refused").is_ok());
        assert_eq!(
            ensure_transport_accepted(false, "refused"),
            Err("refused".to_string())
        );
    }
}
