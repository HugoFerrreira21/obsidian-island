import { useCallback, useEffect, useRef, useState } from "react";

export const SLEEP_TIMER_PRESETS_MINUTES = [5, 15, 30, 60] as const;
const MAX_SLEEP_TIMER_MINUTES = 24 * 60;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatSleepTimerRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "00:00";
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${pad2(Math.floor(totalSeconds / 60))}:${pad2(seconds)}`;
}

interface UseSleepTimerOptions {
  isPlaying: boolean;
  onPause: () => Promise<void>;
}

/**
 * Session-local sleep timer. Expiry calls a dedicated pause operation, never
 * a play/pause toggle, so an already paused session cannot be restarted.
 */
export function useSleepTimer({ isPlaying, onPause }: UseSleepTimerOptions) {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const endsAtRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const onPauseRef = useRef(onPause);
  const mountedRef = useRef(true);
  const firingRef = useRef(false);
  const generationRef = useRef(0);

  isPlayingRef.current = isPlaying;
  onPauseRef.current = onPause;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      endsAtRef.current = null;
    };
  }, []);

  const cancel = useCallback(() => {
    generationRef.current += 1;
    endsAtRef.current = null;
    firingRef.current = false;
    if (!mountedRef.current) return;
    setEndsAt(null);
    setRemainingMs(0);
    setError(null);
  }, []);

  const start = useCallback((minutes: number) => {
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > MAX_SLEEP_TIMER_MINUTES) {
      return;
    }
    const durationMs = Math.round(minutes * 60_000);
    if (durationMs <= 0) return;
    const nextEndsAt = Date.now() + durationMs;
    generationRef.current += 1;
    endsAtRef.current = nextEndsAt;
    firingRef.current = false;
    if (!mountedRef.current) return;
    setEndsAt(nextEndsAt);
    setRemainingMs(durationMs);
    setError(null);
  }, []);

  useEffect(() => {
    if (endsAt === null) return;
    let cancelled = false;

    const tick = () => {
      const deadline = endsAtRef.current;
      if (cancelled || deadline === null) return;
      const nextRemaining = Math.max(0, deadline - Date.now());
      if (mountedRef.current) setRemainingMs(nextRemaining);
      if (nextRemaining > 0 || firingRef.current) return;

      firingRef.current = true;
      endsAtRef.current = null;
      const generation = generationRef.current;
      if (mountedRef.current) setEndsAt(null);

      if (!isPlayingRef.current) {
        firingRef.current = false;
        return;
      }

      void Promise.resolve()
        .then(() => onPauseRef.current())
        .catch((pauseError: unknown) => {
          if (!mountedRef.current || generation !== generationRef.current) return;
          const message = pauseError instanceof Error ? pauseError.message : String(pauseError);
          setError(`Impossible de mettre en pause : ${message}`);
        })
        .finally(() => {
          if (generation !== generationRef.current) return;
          firingRef.current = false;
          if (mountedRef.current) setRemainingMs(0);
        });
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [endsAt]);

  return {
    isActive: endsAt !== null,
    endsAt,
    remainingMs,
    error,
    start,
    cancel,
  };
}
