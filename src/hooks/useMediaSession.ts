import { useState, useEffect, useCallback, useRef } from "react";
import { platformApi } from "../lib/platform";
import { useAdaptivePolling } from "./useAdaptivePolling";
import { useGracefulDegradation } from "./useGracefulDegradation";

// =============================================================================
// Types
// =============================================================================

export interface MediaInfo {
  title: string;
  artist: string;
  album?: string;
  isPlaying: boolean;
  appName?: string;
}

export interface MediaTimeline {
  positionMs: number;
  durationMs: number;
  canSeek: boolean;
}

export interface MediaPlaybackInfo {
  repeatMode: "none" | "track" | "list";
  isShuffle: boolean;
}

export interface TrackItem {
  title: string;
  artist: string;
  album?: string;
  thumbnail?: string | null;
}

interface UseMediaSessionReturn {
  media: MediaInfo | null;
  recentSources: string[];
  timeline: MediaTimeline | null;
  playbackInfo: MediaPlaybackInfo | null;
  nextTrack: TrackItem | null;
  isLoading: boolean;
  error: string | null;
  playPause: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  toggleRepeat: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
  seekTo: (positionMs: number) => Promise<void>;
  pauseOtherSessions: () => Promise<void>;
  refresh: () => Promise<void>;
  setTrackThumbnail: (title: string, artist: string, thumbnail: string) => void;
}

// =============================================================================
// Hook
// =============================================================================

export function useMediaSession(
  pollInterval = 600,
  onMediaChange?: (media: MediaInfo | null) => void
): UseMediaSessionReturn {
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [recentSources, setRecentSources] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<MediaTimeline | null>(null);
  const [playbackInfo, setPlaybackInfo] = useState<MediaPlaybackInfo | null>(null);
  const [nextTrack, setNextTrack] = useState<TrackItem | null>(null);
  const trackCacheRef = useRef<Map<string, TrackItem>>(new Map());
  const historyRef = useRef<TrackItem[]>([]);
  const futureQueueRef = useRef<TrackItem[]>([]);
  const currentTrackRef = useRef<TrackItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isPendingRef = useRef(false);
  const isMountedRef = useRef(true);
  // Tracks setTimeout handles for the "fetch shortly after a media action" refreshes.
  // We need to clear these on unmount so they don't fire a setState after the component is gone.
  const pendingActionTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;
  const { handleError, clearError } = useGracefulDegradation({
    maxRetries: 3,
    retryDelay: 1500,
  });
  
  // Adaptive polling for reduced CPU usage
  const { isDeepSleep, triggerActivity, getCurrentInterval, resetIdleTimer } = useAdaptivePolling({
    baseInterval: pollInterval,
    activeInterval: Math.max(500, pollInterval / 3),
    idleThreshold: 30000,
    deepSleepInterval: pollInterval * 4,
    deepSleepThreshold: 300000,
  });

  // Fetch media session info (with in-flight guard to prevent overlapping requests)
  const fetchMedia = useCallback(async () => {
    if (!isMountedRef.current) return;
    if (isPendingRef.current) return; // Skip if previous request still in-flight
    isPendingRef.current = true;
    try {
      const caps = await platformApi.getCapabilities();
      if (!isMountedRef.current) return;
      if (!caps.mediaSession) {
        setMedia(null);
        setTimeline(null);
        setPlaybackInfo(null);
        setNextTrack(null);
        currentTrackRef.current = null;
        setError(null);
        return;
      }
      const result = await platformApi.getMediaSession();
      if (!isMountedRef.current) return;

      // Transform snake_case to camelCase
      const transformed = result
        ? {
            title: result.title || "",
            artist: result.artist || "",
            album: result.album || undefined,
            isPlaying: result.is_playing || false,
            appName: result.app_name || undefined,
          }
        : null;

      setMedia(transformed);
      setError(null);
      if (transformed?.appName) {
        setRecentSources((prev) => {
          const deduped = [transformed.appName!, ...prev.filter((s) => s !== transformed.appName)];
          return deduped.slice(0, 5);
        });
      }

      if (onMediaChangeRef.current) {
        onMediaChangeRef.current(transformed);
      }

      // Fetch timeline and playback info when media exists
      if (transformed) {
        const key = `${transformed.title.toLowerCase().trim()}:::${transformed.artist.toLowerCase().trim()}`;
        const cached = trackCacheRef.current.get(key);
        const currentItem: TrackItem = {
          title: transformed.title,
          artist: transformed.artist,
          album: transformed.album,
          thumbnail: cached?.thumbnail ?? null,
        };

        if (
          currentTrackRef.current &&
          (currentTrackRef.current.title.toLowerCase().trim() !== transformed.title.toLowerCase().trim() ||
            currentTrackRef.current.artist.toLowerCase().trim() !== transformed.artist.toLowerCase().trim())
        ) {
          const prev = currentTrackRef.current;
          historyRef.current = [prev, ...historyRef.current.filter((t) => t.title !== prev.title)].slice(0, 30);

          if (
            futureQueueRef.current.length > 0 &&
            futureQueueRef.current[0].title.toLowerCase().trim() === transformed.title.toLowerCase().trim()
          ) {
            futureQueueRef.current.shift();
          }
        }
        currentTrackRef.current = currentItem;

        if (futureQueueRef.current.length > 0) {
          setNextTrack(futureQueueRef.current[0]);
        } else {
          setNextTrack({
            title: transformed.album ? `Album • ${transformed.album}` : "Morceau suivant",
            artist: transformed.artist || "Artiste",
            album: transformed.album,
            thumbnail: currentItem.thumbnail,
          });
        }

        const rawTimeline = await platformApi.getMediaTimeline();
        if (rawTimeline) {
          setTimeline({
            positionMs: rawTimeline.position_ms,
            durationMs: rawTimeline.duration_ms,
            canSeek: rawTimeline.can_seek,
          });
        } else {
          setTimeline(null);
        }

        const rawPlayback = await platformApi.getMediaPlaybackInfo();
        if (rawPlayback) {
          setPlaybackInfo({
            repeatMode: rawPlayback.repeat_mode as "none" | "track" | "list",
            isShuffle: rawPlayback.is_shuffle,
          });
        } else {
          setPlaybackInfo(null);
        setNextTrack(null);
        currentTrackRef.current = null;
        }
      } else {
        setTimeline(null);
        setPlaybackInfo(null);
        setNextTrack(null);
        currentTrackRef.current = null;
      }
    } catch (e) {
      handleError("media_session", e instanceof Error ? e : "Media session fetch failed");
      setError(e instanceof Error ? e.message : "Failed to get media session");
    } finally {
      isPendingRef.current = false;
    }
  }, []);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchMedia();
    if (isMountedRef.current) setIsLoading(false);
  }, [fetchMedia]);

  // Schedule a tracked refetch after a media-control action so we don't leak setTimeouts on unmount.
  const scheduleActionRefetch = useCallback((delayMs: number) => {
    const handle = setTimeout(() => {
      pendingActionTimeoutsRef.current.delete(handle);
      if (isMountedRef.current) fetchMedia();
    }, delayMs);
    pendingActionTimeoutsRef.current.add(handle);
  }, [fetchMedia]);

  // Media controls
  const playPause = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPlayPause();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle play/pause");
    }
    scheduleActionRefetch(100);
    scheduleActionRefetch(300);
    scheduleActionRefetch(650);
    scheduleActionRefetch(1200);
    scheduleActionRefetch(2000);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const next = useCallback(async () => {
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
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaNext();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to skip next");
    }
    scheduleActionRefetch(100);
    scheduleActionRefetch(300);
    scheduleActionRefetch(650);
    scheduleActionRefetch(1200);
    scheduleActionRefetch(2000);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const previous = useCallback(async () => {
    if (currentTrackRef.current) {
      const curr = currentTrackRef.current;
      futureQueueRef.current = [curr, ...futureQueueRef.current.filter((t) => t.title !== curr.title)].slice(0, 20);
      setNextTrack(curr);
    }
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.mediaPrevious();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to go previous");
    }
    scheduleActionRefetch(100);
    scheduleActionRefetch(300);
    scheduleActionRefetch(650);
    scheduleActionRefetch(1200);
    scheduleActionRefetch(2000);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const toggleRepeat = useCallback(async () => {
    setPlaybackInfo((prev) => {
      const current = prev?.repeatMode ?? "none";
      const nextMode: "none" | "list" | "track" =
        current === "none" ? "list" : current === "list" ? "track" : "none";
      return {
        repeatMode: nextMode,
        isShuffle: prev?.isShuffle ?? false,
      };
    });
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      const res = await platformApi.mediaToggleRepeat();
      if (res) {
        setPlaybackInfo((prev) => ({
          repeatMode: res as "none" | "track" | "list",
          isShuffle: prev?.isShuffle ?? false,
        }));
      }
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle repeat");
    }
    scheduleActionRefetch(100);
    scheduleActionRefetch(300);
    scheduleActionRefetch(650);
    scheduleActionRefetch(1200);
    scheduleActionRefetch(2000);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const toggleShuffle = useCallback(async () => {
    setPlaybackInfo((prev) => {
      const nextShuffle = prev ? !prev.isShuffle : true;
      return {
        repeatMode: prev?.repeatMode ?? "none",
        isShuffle: nextShuffle,
      };
    });
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      const res = await platformApi.mediaToggleShuffle();
      if (typeof res === "boolean") {
        setPlaybackInfo((prev) => ({
          repeatMode: prev?.repeatMode ?? "none",
          isShuffle: res,
        }));
      }
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to toggle shuffle");
    }
    scheduleActionRefetch(100);
    scheduleActionRefetch(300);
    scheduleActionRefetch(650);
    scheduleActionRefetch(1200);
    scheduleActionRefetch(2000);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const seekTo = useCallback(async (positionMs: number) => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.seekMedia(Math.round(positionMs));
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to seek media");
    }
    scheduleActionRefetch(150);
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, scheduleActionRefetch, triggerActivity]);

  const pauseOtherSessions = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.mediaControls) return;
      await platformApi.pauseOtherSessions();
      clearError("media_controls");
    } catch (e) {
      handleError("media_controls", e instanceof Error ? e : "Failed to pause other sessions");
    }
    triggerActivity(); // Mark user as active
  }, [clearError, handleError, triggerActivity]);

  const setTrackThumbnail = useCallback((title: string, artist: string, thumbnail: string) => {
    const key = `${title.toLowerCase().trim()}:::${artist.toLowerCase().trim()}`;
    const existing = trackCacheRef.current.get(key);
    const updated: TrackItem = {
      title,
      artist,
      album: existing?.album,
      thumbnail,
    };
    trackCacheRef.current.set(key, updated);

    if (
      currentTrackRef.current &&
      currentTrackRef.current.title.toLowerCase().trim() === title.toLowerCase().trim()
    ) {
      currentTrackRef.current.thumbnail = thumbnail;
    }

    setNextTrack((prev) => {
      if (!prev) return null;
      if (
        prev.title.toLowerCase().trim() === title.toLowerCase().trim() ||
        prev.title.startsWith("Album •") ||
        prev.title === "Morceau suivant"
      ) {
        return { ...prev, thumbnail };
      }
      return prev;
    });
  }, []);

  // Start polling when mounted
  useEffect(() => {
    // Re-arm on every effect setup so a previous cleanup doesn't keep the hook dead.
    isMountedRef.current = true;

    const startPolling = () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      if (!isDeepSleep) {
        const interval = getCurrentInterval();
        pollIntervalRef.current = setInterval(() => {
          if (isMountedRef.current) fetchMedia();
        }, interval);
      }
    };

    const stopPolling = () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };

    const onVisibilityChange = () => {
      if (!isMountedRef.current) return;
      if (document.hidden) {
        stopPolling();
      } else {
        fetchMedia();
        resetIdleTimer();
        startPolling();
      }
    };

    fetchMedia();
    startPolling();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      isMountedRef.current = false;
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      // Cancel any pending action-refetch timeouts so they don't fire post-unmount.
      pendingActionTimeoutsRef.current.forEach((handle) => clearTimeout(handle));
      pendingActionTimeoutsRef.current.clear();
    };
  }, [fetchMedia, getCurrentInterval, isDeepSleep, resetIdleTimer]);

  return {
    media,
    recentSources,
    timeline,
    playbackInfo,
    nextTrack,
    isLoading,
    error,
    playPause,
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
