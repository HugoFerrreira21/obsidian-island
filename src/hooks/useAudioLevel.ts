import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable } from "../lib/tauri";

export interface AudioLevelPayload {
  peak: number;
}

export function normalizeAudioPeak(peak: unknown): number {
  if (typeof peak !== "number" || !Number.isFinite(peak)) return 0;
  return Math.max(0, Math.min(1, peak));
}

/**
 * Subscribes to native WASAPI `"audio-level"` peak events while active,
 * returning a normalized [0, 1] peak value for equalizer and micro-animations.
 */
export function useAudioLevel(enabled: boolean): number {
  const [audioLevel, setAudioLevel] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setAudioLevel(0);
      return;
    }

    if (!isTauriAvailable()) {
      return;
    }

    let cancelled = false;
    let unlistenFn: (() => void) | null = null;

    listen<AudioLevelPayload>("audio-level", (event) => {
      if (cancelled) return;
      setAudioLevel(normalizeAudioPeak(event.payload?.peak));
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlistenFn = fn;
        }
      })
      .catch(() => {
        // Ignore when event listener cannot attach in headless/browser mode
      });

    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
    };
  }, [enabled]);

  return audioLevel;
}
