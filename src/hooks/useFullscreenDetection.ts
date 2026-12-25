import { useState, useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface UseFullscreenDetectionOptions {
  /** Whether fullscreen auto-hide is enabled from settings. Defaults to true. */
  enabled?: boolean;
  /** Fallback safety polling interval in ms when WinEvent listener is unavailable. */
  pollingInterval?: number;
  /**
   * Watchdog re-sync interval in ms. Runs even when the WinEvent listener is
   * healthy so a dead backend hook or a missed event cannot leave stale
   * fullscreen state behind. Defaults to 15000.
   */
  watchdogInterval?: number;
  /** Optional callback fired when fullscreen state changes. */
  onChange?: (isFullscreen: boolean) => void;
}

export interface UseFullscreenDetectionReturn {
  isForegroundFullscreen: boolean;
  isFullscreen: boolean;
  checkFullscreen: () => Promise<boolean>;
}

export function useFullscreenDetection({
  enabled = true,
  pollingInterval = 5000,
  watchdogInterval = 15000,
  onChange,
}: UseFullscreenDetectionOptions = {}): UseFullscreenDetectionReturn {
  const [isForegroundFullscreen, setIsForegroundFullscreen] = useState(false);
  const isForegroundFullscreenRef = useRef(isForegroundFullscreen);
  isForegroundFullscreenRef.current = isForegroundFullscreen;

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const isMountedRef = useRef(true);

  const applyNextState = useRef((nextState: boolean) => {
    if (!enabledRef.current) nextState = false;
    if (isMountedRef.current && nextState !== isForegroundFullscreenRef.current) {
      setIsForegroundFullscreen(nextState);
      onChangeRef.current?.(nextState);
    }
  }).current;

  const checkFullscreen = useRef(async (): Promise<boolean> => {
    if (!enabledRef.current) {
      applyNextState(false);
      return false;
    }

    try {
      const result = await tauriInvoke<boolean>("is_foreground_fullscreen");
      const nextState = Boolean(result);
      applyNextState(nextState);
      return nextState;
    } catch {
      // Fail open: a failed check must never leave a stale `true` behind
      // (that would keep the pill stuck in fullscreen peek mode). The
      // watchdog/fallback poll re-syncs fresh state on the next tick.
      applyNextState(false);
      return false;
    }
  }).current;

  useEffect(() => {
    isMountedRef.current = true;

    if (!enabled) {
      setIsForegroundFullscreen(false);
      return () => {
        isMountedRef.current = false;
      };
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let watchdogId: ReturnType<typeof setInterval> | null = null;
    let unlisten: (() => void) | null = null;
    let isCancelled = false;

    const scheduleFallbackPoll = () => {
      if (isCancelled || !isMountedRef.current) return;
      timeoutId = setTimeout(async () => {
        await checkFullscreen();
        scheduleFallbackPoll();
      }, pollingInterval);
    };

    void checkFullscreen();

    // Watchdog: re-sync from the backend on a slow cadence even when the
    // WinEvent listener initialized successfully, so a dead hook or a missed
    // event cannot leave stale state behind. Fresh false/true results go
    // through applyNextState, which guards enabled/mounted/change-detection.
    watchdogId = setInterval(() => {
      if (isCancelled || !isMountedRef.current) return;
      void checkFullscreen();
    }, watchdogInterval);

    if (isTauriAvailable()) {
      listen<boolean>("fullscreen-changed", (event) => {
        if (!isCancelled) {
          applyNextState(Boolean(event.payload));
        }
      })
        .then((fn) => {
          if (isCancelled) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {
          scheduleFallbackPoll();
        });
    } else {
      scheduleFallbackPoll();
    }

    return () => {
      isCancelled = true;
      isMountedRef.current = false;
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      if (watchdogId) {
        clearInterval(watchdogId);
      }
      if (unlisten) {
        unlisten();
      }
    };
  }, [enabled, pollingInterval, watchdogInterval, checkFullscreen, applyNextState]);

  return {
    isForegroundFullscreen,
    isFullscreen: isForegroundFullscreen,
    checkFullscreen,
  };
}
