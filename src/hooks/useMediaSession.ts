import { useState, useEffect, useCallback, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { platformApi } from "../lib/platform";
import { useGracefulDegradation } from "./useGracefulDegradation";
import { createLogger } from "../lib/logger";

const log = createLogger("media-session");

// =============================================================================
// Types
// =============================================================================

export interface MediaInfo {
  title: string;
  artist: string;
  album?: string;
  isPlaying: boolean;
  appName?: string;
  /** Raw SourceAppUserModelId (AUMID) for shell:AppsFolder activation. */
  sourceAppId?: string;
}

export interface MediaTimeline {
  positionMs: number;
  durationMs: number;
  canSeek: boolean;
}

export interface MediaPlaybackInfo {
  repeatMode: "none" | "track" | "list";
  isShuffle: boolean;
  repeatSupported: boolean;
  shuffleSupported: boolean;
}

export interface MediaUpdatePayload {
  media: {
    title: string;
    artist: string;
    album?: string | null;
    album_art?: string | null;
    accent_color?: [number, number, number] | null;
    genres?: string[];
    app_name?: string | null;
    appName?: string | null;
    source_app_id?: string | null;
    sourceAppId?: string | null;
    is_playing?: boolean;
    isPlaying?: boolean;
  } | null;
  timeline: {
    position_ms: number;
    duration_ms: number;
    last_updated_at?: number;
    can_seek?: boolean;
  } | null;
  playback_info: {
    status?: "Playing" | "Paused" | "Stopped" | "Closed" | string;
    is_playing?: boolean;
    isPlaying?: boolean;
    can_play?: boolean;
    can_pause?: boolean;
    can_skip_next?: boolean;
    can_skip_previous?: boolean;
    shuffle_enabled?: boolean;
    is_shuffle?: boolean;
    repeat_mode?: "None" | "Track" | "List" | "none" | "track" | "list" | string;
    repeat_supported?: boolean;
    shuffle_supported?: boolean;
  } | null;
}

export interface TrackItem {
  title: string;
  artist: string;
  album?: string;
  thumbnail?: string | null;
  appName?: string;
}

export function getMediaCacheKey(title: string, artist: string, appName?: string): string {
  return `${(appName ?? "").toLowerCase().trim()}:::${title.toLowerCase().trim()}:::${artist.toLowerCase().trim()}`;
}

// Upper bounds for the in-memory artwork/accent caches. GSMTC sessions can
// rotate through many tracks; unbounded maps would grow for the app lifetime.
const TRACK_CACHE_MAX_ENTRIES = 50;
const ACCENT_CACHE_MAX_ENTRIES = 50;

/** Insert into a Map, evicting the oldest entry first when the bound is hit. */
export function setBoundedCacheEntry<V>(
  cache: Map<string, V>,
  key: string,
  value: V,
  maxEntries: number
): void {
  if (!cache.has(key) && cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function mediaInfoEqual(a: MediaInfo | null, b: MediaInfo | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.isPlaying === b.isPlaying &&
    a.appName === b.appName &&
    a.sourceAppId === b.sourceAppId
  );
}

function timelineEqual(a: MediaTimeline | null, b: MediaTimeline | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.positionMs === b.positionMs &&
    a.durationMs === b.durationMs &&
    a.canSeek === b.canSeek
  );
}

function playbackInfoEqual(a: MediaPlaybackInfo | null, b: MediaPlaybackInfo | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.repeatMode === b.repeatMode &&
    a.isShuffle === b.isShuffle &&
    a.repeatSupported === b.repeatSupported &&
    a.shuffleSupported === b.shuffleSupported
  );
}

function trackItemEqual(a: TrackItem | null, b: TrackItem | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.thumbnail === b.thumbnail &&
    a.appName === b.appName
  );
}

interface UseMediaSessionReturn {
  media: MediaInfo | null;
  thumbnail: string | null;
  accentColor: string | null;
  recentSources: string[];
  timeline: MediaTimeline | null;
  playbackInfo: MediaPlaybackInfo | null;
  nextTrack: TrackItem | null;
  isLoading: boolean;
  error: string | null;
  playPause: () => Promise<void>;
  pause: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  toggleRepeat: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  seekTo: (positionMs: number) => Promise<void>;
  pauseOtherSessions: () => Promise<void>;
  refresh: () => Promise<void>;
  setTrackThumbnail: (title: string, artist: string, thumbnail: string, appName?: string) => void;
}

// =============================================================================
// Hook
// =============================================================================

export function useMediaSession(
  pollIntervalOrOnMediaChange?: number | ((media: MediaInfo | null) => void),
  onMediaChangeCallback?: (media: MediaInfo | null) => void
): UseMediaSessionReturn {
  const onMediaChange = typeof pollIntervalOrOnMediaChange === "function"
    ? pollIntervalOrOnMediaChange
    : onMediaChangeCallback;
  const pollIntervalMs = typeof pollIntervalOrOnMediaChange === "number" &&
    Number.isFinite(pollIntervalOrOnMediaChange) &&
    pollIntervalOrOnMediaChange > 0
    ? pollIntervalOrOnMediaChange
    : null;

  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [accentColor, setAccentColor] = useState<string | null>(null);
  const [recentSources, setRecentSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<MediaTimeline | null>(null);
  const [playbackInfo, setPlaybackInfo] = useState<MediaPlaybackInfo | null>(null);
  const [nextTrack, setNextTrack] = useState<TrackItem | null>(null);
  const trackCacheRef = useRef<Map<string, TrackItem>>(new Map());
  const accentCacheRef = useRef<Map<string, string>>(new Map());
  const historyRef = useRef<TrackItem[]>([]);
  const futureQueueRef = useRef<TrackItem[]>([]);
  const currentTrackRef = useRef<TrackItem | null>(null);
  // Last media value pushed to onMediaChange, so identical payloads do not
  // re-notify listeners (which would retrigger parent state updates).
  const lastNotifiedMediaRef = useRef<MediaInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPendingRef = useRef(false);
  const isMountedRef = useRef(true);
  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;

  const { handleError, clearError, registerRetryHandler } = useGracefulDegradation({
    maxRetries: 3,
    retryDelay: 1500,
  });

  // Apply a unified media update payload to internal state
  const applyMediaUpdate = useCallback((payload: MediaUpdatePayload) => {
    if (!isMountedRef.current) return;

    if (!payload.media) {
      setMedia(null);
      setThumbnail(null);
      setAccentColor(null);
      setTimeline(null);
      setPlaybackInfo(null);
      setNextTrack(null);
      currentTrackRef.current = null;
      // Clear the stale local navigation queue so a later session cannot
      // resurrect tracks queued by a previous one.
      futureQueueRef.current = [];
      if (lastNotifiedMediaRef.current !== null) {
        lastNotifiedMediaRef.current = null;
        if (onMediaChangeRef.current) {
          onMediaChangeRef.current(null);
        }
      }
      return;
    }

    const rawMedia = payload.media;
    const isPlaying = Boolean(
      payload.playback_info?.is_playing ??
      payload.playback_info?.isPlaying ??
      (payload.playback_info?.status !== undefined ? payload.playback_info.status === "Playing" : undefined) ??
      rawMedia.is_playing ??
      rawMedia.isPlaying ??
      false
    );

    const transformed: MediaInfo = {
      title: rawMedia.title || "",
      artist: rawMedia.artist || "",
      album: rawMedia.album ?? undefined,
      isPlaying,
      appName: rawMedia.app_name ?? rawMedia.appName ?? undefined,
      sourceAppId: rawMedia.source_app_id ?? rawMedia.sourceAppId ?? undefined,
    };

    // Bail out without a state update when the snapshot is unchanged: GSMTC
    // events and reconciliation polls frequently repeat the same payload.
    setMedia((prev) => (mediaInfoEqual(prev, transformed) ? prev : transformed));
    setError(null);

    if (transformed.appName) {
      setRecentSources((prev) => {
        if (prev[0] === transformed.appName) return prev;
        const deduped = [transformed.appName!, ...prev.filter((s) => s !== transformed.appName)];
        return deduped.slice(0, 5);
      });
    }

    if (!mediaInfoEqual(lastNotifiedMediaRef.current, transformed)) {
      lastNotifiedMediaRef.current = transformed;
      if (onMediaChangeRef.current) {
        onMediaChangeRef.current(transformed);
      }
    }

    // Cache thumbnail & palette if provided in media update payload (from LRU art cache)
    const key = getMediaCacheKey(transformed.title, transformed.artist, transformed.appName);
    if (rawMedia.album_art) {
      setBoundedCacheEntry(
        trackCacheRef.current,
        key,
        {
          title: transformed.title,
          artist: transformed.artist,
          album: transformed.album,
          thumbnail: rawMedia.album_art,
        },
        TRACK_CACHE_MAX_ENTRIES
      );
    }
    if (rawMedia.accent_color && rawMedia.accent_color.length === 3) {
      const [r, g, b] = rawMedia.accent_color;
      const hex = `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
      setBoundedCacheEntry(accentCacheRef.current, key, hex, ACCENT_CACHE_MAX_ENTRIES);
    }

    const cached = trackCacheRef.current.get(key);
    const nextThumbnail = cached?.thumbnail ?? null;
    const nextAccent = accentCacheRef.current.get(key) ?? null;
    setThumbnail((prev) => (prev === nextThumbnail ? prev : nextThumbnail));
    setAccentColor((prev) => (prev === nextAccent ? prev : nextAccent));

    const currentItem: TrackItem = {
      title: transformed.title,
      artist: transformed.artist,
      album: transformed.album,
      thumbnail: cached?.thumbnail ?? null,
      appName: transformed.appName,
    };

    // Match history/queue entries on the full app+title+artist key: the same
    // title played by a different source (or artist) is a different track.
    const currentKey = getMediaCacheKey(currentItem.title, currentItem.artist, currentItem.appName);
    const previousItem = currentTrackRef.current;
    if (
      previousItem &&
      getMediaCacheKey(previousItem.title, previousItem.artist, previousItem.appName) !== currentKey
    ) {
      const previousKey = getMediaCacheKey(previousItem.title, previousItem.artist, previousItem.appName);
      historyRef.current = [
        previousItem,
        ...historyRef.current.filter(
          (t) => getMediaCacheKey(t.title, t.artist, t.appName) !== previousKey
        ),
      ].slice(0, 30);

      if (
        futureQueueRef.current.length > 0 &&
        getMediaCacheKey(
          futureQueueRef.current[0].title,
          futureQueueRef.current[0].artist,
          futureQueueRef.current[0].appName
        ) === currentKey
      ) {
        futureQueueRef.current.shift();
      }
    }
    currentTrackRef.current = currentItem;

    // GSMTC n'expose pas de file d'attente : ne jamais inventer un prochain
    // titre à partir de l'album ou du titre courant. Seule la file de
    // navigation locale (previous/next) alimente nextTrack.
    const nextQueued = futureQueueRef.current.length > 0 ? futureQueueRef.current[0] : null;
    setNextTrack((prev) => (trackItemEqual(prev, nextQueued) ? prev : nextQueued));

    if (payload.timeline) {
      const nextTimeline: MediaTimeline = {
        positionMs: payload.timeline.position_ms,
        durationMs: payload.timeline.duration_ms,
        canSeek: payload.timeline.can_seek ?? true,
      };
      setTimeline((prev) => (timelineEqual(prev, nextTimeline) ? prev : nextTimeline));
    } else {
      setTimeline((prev) => (prev === null ? prev : null));
    }

    if (payload.playback_info) {
      const rawRepeat = payload.playback_info.repeat_mode?.toLowerCase() ?? "none";
      const repeatMode: "none" | "track" | "list" =
        rawRepeat === "track" ? "track" : rawRepeat === "list" ? "list" : "none";
      const isShuffle = Boolean(
        payload.playback_info.shuffle_enabled ??
        payload.playback_info.is_shuffle ??
        false
      );
      const nextPlaybackInfo: MediaPlaybackInfo = {
        repeatMode,
        isShuffle,
        repeatSupported: payload.playback_info.repeat_supported ?? false,
        shuffleSupported: payload.playback_info.shuffle_supported ?? false,
      };
      setPlaybackInfo((prev) =>
        playbackInfoEqual(prev, nextPlaybackInfo) ? prev : nextPlaybackInfo
      );
    } else {
      setPlaybackInfo((prev) => (prev === null ? prev : null));
    }
  }, []);

  // Fetch media session info via IPC on mount or manual refresh
  const fetchMedia = useCallback(async () => {
    if (!isMountedRef.current || isPendingRef.current) return;
    isPendingRef.current = true;
    try {
      const caps = await platformApi.getCapabilities();
      if (!isMountedRef.current) return;
      if (!caps.mediaSession) {
        applyMediaUpdate({ media: null, timeline: null, playback_info: null });
        clearError("media_session");
        setError(null);
        return;
      }

      // One native snapshot keeps title, artwork, timeline and capabilities on
      // the same session/track. Separate IPC calls could mix two track states.
      const payload = await platformApi.getCurrentMediaUpdate();
      if (!isMountedRef.current) return;

      if (!payload?.media) {
        applyMediaUpdate({ media: null, timeline: null, playback_info: null });
        clearError("media_session");
        setError(null);
        return;
      }

      applyMediaUpdate(payload);
      clearError("media_session");
      setError(null);
    } catch (e) {
      handleError("media_session", e instanceof Error ? e : "Media session fetch failed");
      setError(e instanceof Error ? e.message : "Failed to get media session");
    } finally {
      isPendingRef.current = false;
    }
  }, [applyMediaUpdate, clearError, handleError]);

  useEffect(() => {
    return registerRetryHandler("media_session", async () => {
      await fetchMedia();
    });
  }, [fetchMedia, registerRetryHandler]);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchMedia();
    if (isMountedRef.current) setIsLoading(false);
  }, [fetchMedia]);

  // Media controls without redundant timeouts
  const playPause = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPlayPause();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle play/pause");
    }
  }, [clearError, handleError]);

  const pause = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) {
        throw new Error("Contrôles média indisponibles");
      }
      await platformApi.mediaPause();
      clearError("media_controls");
      await fetchMedia();
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to pause media");
      throw e;
    }
  }, [clearError, fetchMedia, handleError]);

  const next = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaNext();

      // Only mutate the local queue after the native command succeeded.
      if (futureQueueRef.current.length > 0) {
        const upcoming = futureQueueRef.current.shift()!;
        setMedia((prev) =>
          prev
            ? {
                ...prev,
                title: upcoming.title,
                artist: upcoming.artist,
                album: upcoming.album,
              }
            : null
        );
        setNextTrack(futureQueueRef.current[0] ?? null);
      }
      clearError("media_controls");
      await fetchMedia();
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to skip next");
    }
  }, [clearError, fetchMedia, handleError]);

  const previous = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPrevious();

      if (currentTrackRef.current) {
        const curr = currentTrackRef.current;
        const currKey = getMediaCacheKey(curr.title, curr.artist, curr.appName);
        futureQueueRef.current = [
          curr,
          ...futureQueueRef.current.filter(
            (t) => getMediaCacheKey(t.title, t.artist, t.appName) !== currKey
          ),
        ].slice(0, 20);
        setNextTrack(curr);
      }
      clearError("media_controls");
      await fetchMedia();
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to go previous");
    }
  }, [clearError, fetchMedia, handleError]);

  const toggleRepeat = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      const res = await platformApi.mediaToggleRepeat();
      if (res === "none" || res === "track" || res === "list") {
        setPlaybackInfo((prev) => ({
          repeatMode: res,
          isShuffle: prev?.isShuffle ?? false,
          repeatSupported: true,
          shuffleSupported: prev?.shuffleSupported ?? false,
        }));
      }
      await fetchMedia();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle repeat");
    }
  }, [clearError, fetchMedia, handleError]);

  const toggleShuffle = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      const res = await platformApi.mediaToggleShuffle();
      if (typeof res === "boolean") {
        setPlaybackInfo((prev) => ({
          repeatMode: prev?.repeatMode ?? "none",
          isShuffle: res,
          repeatSupported: prev?.repeatSupported ?? false,
          shuffleSupported: true,
        }));
      }
      await fetchMedia();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle shuffle");
    }
  }, [clearError, fetchMedia, handleError]);

  const seekTo = useCallback(async (positionMs: number) => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.seekMedia(Math.round(positionMs));
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to seek media");
    }
  }, [clearError, handleError]);

  const pauseOtherSessions = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.pauseOtherSessions();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to pause other sessions");
    }
  }, [clearError, handleError]);

  const setTrackThumbnail = useCallback((title: string, artist: string, thumb: string, appName?: string) => {
    const source = appName ?? currentTrackRef.current?.appName;
    const key = getMediaCacheKey(title, artist, source);
    const existing = trackCacheRef.current.get(key);
    const updated: TrackItem = {
      title,
      artist,
      album: existing?.album,
      thumbnail: thumb,
      appName: source,
    };
    setBoundedCacheEntry(trackCacheRef.current, key, updated, TRACK_CACHE_MAX_ENTRIES);

    if (
      currentTrackRef.current &&
      getMediaCacheKey(
        currentTrackRef.current.title,
        currentTrackRef.current.artist,
        currentTrackRef.current.appName
      ) === key
    ) {
      currentTrackRef.current.thumbnail = thumb;
      setThumbnail((prev) => (prev === thumb ? prev : thumb));
    }

    setNextTrack((prev) => {
      if (!prev) return null;
      if (
        prev.appName === source &&
        (getMediaCacheKey(prev.title, prev.artist, prev.appName) === key ||
          prev.title.startsWith("Album •") ||
          prev.title === "Morceau suivant")
      ) {
        return { ...prev, thumbnail: thumb };
      }
      return prev;
    });
  }, []);

  // Mount / unmount lifecycle: initial IPC fetch + event-driven subscription
  useEffect(() => {
    isMountedRef.current = true;
    let isCurrent = true;
    let unlisten: (() => void) | null = null;

    // 1. Initial IPC fetch on mount
    void fetchMedia();

    // 2. Real-time Tauri event listener for media updates
    listen<MediaUpdatePayload>("media://update", (event) => {
      if (!isCurrent || !isMountedRef.current) return;
      applyMediaUpdate(event.payload);
    })
      .then((unlistenFn) => {
        if (!isCurrent || !isMountedRef.current) {
          unlistenFn();
        } else {
          unlisten = unlistenFn;
        }
      })
      .catch((err) => {
        log.warn("Tauri media://update listener setup failed:", err);
      });

    return () => {
      isCurrent = false;
      isMountedRef.current = false;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }, [fetchMedia, applyMediaUpdate]);

  // Slow reconciliation complements native events and repairs missed updates.
  useEffect(() => {
    if (pollIntervalMs === null) return;
    const interval = setInterval(() => {
      if (!document.hidden) void fetchMedia();
    }, pollIntervalMs);
    return () => clearInterval(interval);
  }, [fetchMedia, pollIntervalMs]);

  return {
    media,
    thumbnail,
    accentColor,
    recentSources,
    timeline,
    playbackInfo,
    nextTrack,
    isLoading,
    error,
    playPause,
    pause,
    next,
    previous,
    toggleRepeat,
    toggleShuffle,
    seekTo,
    pauseOtherSessions,
    refresh,
    setTrackThumbnail,
  };
}
