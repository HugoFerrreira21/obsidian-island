import { useEffect, useRef } from "react";
import type { MediaInfo } from "./useMediaSession";

/**
 * Pauses secondary Windows media sessions when playback starts or the active
 * source changes. The first snapshot only initializes the refs: merely opening
 * Obsidian Island or enabling the setting must not pause something unexpectedly.
 */
export function usePauseOtherSessions(
  enabled: boolean,
  media: MediaInfo | null,
  pauseOtherSessions: () => Promise<void>
): void {
  const pauseRef = useRef(pauseOtherSessions);
  const previousAppRef = useRef<string | null>(null);
  const previousPlayingRef = useRef(false);
  const hasSnapshotRef = useRef(false);

  useEffect(() => {
    pauseRef.current = pauseOtherSessions;
  }, [pauseOtherSessions]);

  useEffect(() => {
    const appName = media?.appName?.trim() || null;
    const isPlaying = Boolean(media?.isPlaying);
    const previousApp = previousAppRef.current;
    const wasPlaying = previousPlayingRef.current;
    const hadSnapshot = hasSnapshotRef.current;

    // Polling commonly starts with null before the first real Windows session.
    // That empty poll must not count as the initializing media snapshot.
    if (!hadSnapshot && !media) return;

    previousAppRef.current = appName;
    previousPlayingRef.current = isPlaying;
    hasSnapshotRef.current = true;

    if (!hadSnapshot || !enabled || !isPlaying || !appName) return;

    const sourceChanged = previousApp !== appName;
    const playbackStarted = !wasPlaying;
    if (!sourceChanged && !playbackStarted) return;

    void pauseRef.current().catch(() => {
      // The media hook already exposes control errors; automatic pause must
      // never create an unhandled rejection in this effect.
    });
  }, [enabled, media?.appName, media?.isPlaying]);
}
