import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface SpotifyContextInfo {
  contextType: string;
  name: string;
  uri: string;
  externalUrl?: string | null;
  imageUrl?: string | null;
}

export interface SpotifyQueueTrack {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  thumbnail?: string | null;
  durationMs: number;
}

export interface SpotifyRichState {
  connected: boolean;
  hasClientId: boolean;
  clientId: string;
  redirectUri: string;
  accountName: string | null;
  deviceName: string | null;
  context: SpotifyContextInfo | null;
  queue: SpotifyQueueTrack[];
  currentTrackId: string | null;
  isLiked: boolean | null;
  shuffleState: boolean | null;
  repeatState: "none" | "list" | "track" | null;
  isPlaying: boolean | null;
  trackTitle: string | null;
  trackArtist: string | null;
  error: string | null;
}

export const SPOTIFY_DEFAULT_STATE: SpotifyRichState = {
  connected: false,
  hasClientId: false,
  clientId: "",
  redirectUri: "http://127.0.0.1:43821/callback",
  accountName: null,
  deviceName: null,
  context: null,
  queue: [],
  currentTrackId: null,
  isLiked: null,
  shuffleState: null,
  repeatState: null,
  isPlaying: null,
  trackTitle: null,
  trackArtist: null,
  error: null,
};

export interface UseSpotifyPlayerOptions {
  enabled?: boolean;
  isExpanded?: boolean;
  trackKey?: string;
}

export function useSpotifyPlayer({
  enabled = true,
  isExpanded = false,
  trackKey = "",
}: UseSpotifyPlayerOptions = {}) {
  const [state, setState] = useState<SpotifyRichState>(SPOTIFY_DEFAULT_STATE);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async (forceRefresh = false) => {
    if (!enabled || !isTauriAvailable()) return;
    const requestId = ++requestSeqRef.current;
    try {
      const next = await tauriInvoke<SpotifyRichState>("spotify_get_state", {
        forceRefresh,
      });
      if (mountedRef.current && next && requestId === requestSeqRef.current) {
        setState(next);
      }
    } catch {
      // Non-fatal fallback to GSMTC-only controls
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !isTauriAvailable()) return;
    void refresh(false);
    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    listen<SpotifyRichState>("spotify://state", (event) => {
      if (!cancelled && mountedRef.current && event.payload) {
        requestSeqRef.current += 1;
        setState(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenFn = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
    };
  }, [enabled, refresh]);

  // Refresh immediately on track changes or tab expansion when Spotify is connected
  useEffect(() => {
    if (!enabled || !state.connected || !isTauriAvailable()) return;
    const timer = setTimeout(() => {
      void refresh(true);
    }, 280);
    return () => clearTimeout(timer);
  }, [enabled, state.connected, isExpanded, trackKey, refresh]);

  // Periodic light refresh while connected (4s while expanded, 15s while collapsed)
  useEffect(() => {
    if (!enabled || !state.connected || !isTauriAvailable()) return;
    const intervalMs = isExpanded ? 4000 : 15000;
    const id = setInterval(() => {
      void refresh(false);
    }, intervalMs);
    return () => clearInterval(id);
  }, [enabled, state.connected, isExpanded, refresh]);

  const runAction = useCallback(async (cmd: string, args?: Record<string, unknown>) => {
    if (!isTauriAvailable()) return;
    const requestId = ++requestSeqRef.current;
    setIsBusy(true);
    setActionError(null);
    try {
      const next = await tauriInvoke<SpotifyRichState>(cmd, args);
      if (mountedRef.current && next && requestId === requestSeqRef.current) {
        setState(next);
      }
    } catch (err) {
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setIsBusy(false);
    }
  }, []);

  const saveClientId = useCallback(
    async (clientId: string) => {
      await runAction("spotify_save_client_id", { clientId });
    },
    [runAction]
  );

  const startAuth = useCallback(async (clientId: string) => {
    if (!isTauriAvailable()) return;
    setIsBusy(true);
    setActionError(null);
    try {
      await tauriInvoke<string>("spotify_start_auth", { clientId });
    } catch (err) {
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current) setIsBusy(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await runAction("spotify_disconnect");
  }, [runAction]);

  const toggleShuffle = useCallback(async () => {
    await runAction("spotify_toggle_shuffle");
  }, [runAction]);

  const cycleRepeat = useCallback(async () => {
    await runAction("spotify_cycle_repeat");
  }, [runAction]);

  const toggleLike = useCallback(
    async (trackId: string) => {
      if (!trackId) return;
      await runAction("spotify_toggle_like", { trackId });
    },
    [runAction]
  );

  const skipQueueSteps = useCallback(
    async (steps: number) => {
      await runAction("spotify_skip_queue_steps", { steps });
    },
    [runAction]
  );

  const openUri = useCallback(async (url: string) => {
    if (!isTauriAvailable() || !url) return;
    try {
      await tauriInvoke("spotify_open_uri", { url });
    } catch {
      // ignore
    }
  }, []);

  return {
    state,
    isBusy,
    error: actionError ?? state.error,
    refresh,
    saveClientId,
    startAuth,
    disconnect,
    toggleShuffle,
    cycleRepeat,
    toggleLike,
    skipQueueSteps,
    openUri,
  };
}
