import { useCallback, useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../../../lib/tauri";
import { clampHorizontalOffset, computeMaxHorizontalOffset } from "../../../utils/geometry";
import { createSerialTaskQueue } from "../../../utils/serialTaskQueue";

interface DragSessionState {
  startClientX: number;
  startClientY: number;
  startScreenX: number;
  startOffset: number;
  generation: number;
  isDragging: boolean;
  pointerId: number;
  captureTarget: HTMLElement | null;
  beginPromise: Promise<number | null> | null;
  stepInFlight: boolean;
  queuedStep: boolean;
  cleanupListeners?: () => void;
}

export interface UsePillDragOptions {
  savedXOffset: number | undefined;
  isSettingsLoaded: boolean;
  targetWidthRef: MutableRefObject<number>;
  onPersistFallbackOffset: (clampedOffset: number) => Promise<void>;
  clearLongPressRef: MutableRefObject<() => void>;
  cancelGestureRef: MutableRefObject<() => void>;
}

export interface UsePillDragReturn {
  horizontalOffset: number;
  isDraggingOrJustEnded: () => boolean;
  didDragJustEnd: () => boolean;
  updateHorizontalOffset: (offset: number, persist?: boolean) => void;
  handlePointerDown: (e: ReactPointerEvent) => void;
  handlePointerUp: () => void;
  handlePointerCancel: () => void;
}

/**
 * Manages horizontal pill offset synchronization (persisted settings, multi-monitor
 * profile changes, cross-window slider events) and the native Win32 horizontal drag
 * state machine with serialized IPC commands and RAF coalescing.
 */
export function usePillDrag({
  savedXOffset,
  isSettingsLoaded,
  targetWidthRef,
  onPersistFallbackOffset,
  clearLongPressRef,
  cancelGestureRef,
}: UsePillDragOptions): UsePillDragReturn {
  const [horizontalOffset, setHorizontalOffset] = useState<number>(() => savedXOffset ?? 0);
  const dragStateRef = useRef<DragSessionState | null>(null);
  const dragJustEndedRef = useRef(false);
  const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragGenerationRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const latestOffsetRef = useRef<number>(horizontalOffset);

  const nativeDragQueueRef = useRef<ReturnType<typeof createSerialTaskQueue> | null>(null);
  if (nativeDragQueueRef.current === null) {
    nativeDragQueueRef.current = createSerialTaskQueue();
  }

  const enqueueNativeDrag = useCallback(<T,>(command: string, args?: Record<string, unknown>) => {
    const queue = nativeDragQueueRef.current;
    return queue
      ? queue(() => tauriInvoke<T>(command, args, { timeoutMs: 0 }))
      : Promise.resolve(null);
  }, []);

  useEffect(() => {
    if (!isSettingsLoaded || dragStateRef.current?.isDragging) return;
    const savedOffset = Number.isFinite(savedXOffset) ? (savedXOffset as number) : 0;
    latestOffsetRef.current = savedOffset;
    setHorizontalOffset(savedOffset);
  }, [isSettingsLoaded, savedXOffset]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlistenProfileFn: (() => void) | null = null;
    listen<{ profileKey: string; xOffset: number; monitorName: string | null }>(
      "monitor-profile-changed",
      (event) => {
        if (cancelled || dragStateRef.current?.isDragging) return;
        const nextOffset = Number.isFinite(event.payload?.xOffset) ? event.payload.xOffset : 0;
        latestOffsetRef.current = nextOffset;
        setHorizontalOffset(nextOffset);
      }
    )
      .then((fn) => {
        if (cancelled) fn();
        else unlistenProfileFn = fn;
      })
      .catch(() => {});

    let unlistenOffsetFn: (() => void) | null = null;
    listen<number>("obsidian://x_offset_updated", (event) => {
      if (cancelled || dragStateRef.current?.isDragging) return;
      if (typeof event.payload === "number" && Number.isFinite(event.payload)) {
        latestOffsetRef.current = event.payload;
        setHorizontalOffset(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenOffsetFn = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlistenProfileFn) unlistenProfileFn();
      if (unlistenOffsetFn) unlistenOffsetFn();
    };
  }, []);

  const applyOffset = useCallback(
    (offset: number, persist: boolean = false) => {
      const width = targetWidthRef.current;
      const screenW = typeof window !== "undefined" ? window.screen?.availWidth || 1920 : 1920;
      const maxOffset = computeMaxHorizontalOffset(screenW, width);
      const clamped = clampHorizontalOffset(offset, maxOffset);
      latestOffsetRef.current = clamped;
      setHorizontalOffset(clamped);

      if (persist && !isTauriAvailable()) {
        // Native set_x_offset persists and broadcasts the authoritative settings.
        // Only the plain-browser fallback needs a separate frontend save.
        void onPersistFallbackOffset(clamped).catch(() => {});
      }

      void tauriInvoke("set_x_offset", {
        x_offset: clamped,
        persist,
        width,
      }).catch(() => {});
    },
    [onPersistFallbackOffset, targetWidthRef]
  );

  const updateHorizontalOffset = useCallback(
    (offset: number, persist: boolean = false) => {
      if (persist) {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        applyOffset(offset, true);
        return;
      }

      latestOffsetRef.current = offset;
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(() => {
          rafIdRef.current = null;
          applyOffset(latestOffsetRef.current, false);
        });
      }
    },
    [applyOffset]
  );

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (dragResetTimerRef.current !== null) {
        clearTimeout(dragResetTimerRef.current);
      }
      dragStateRef.current?.cleanupListeners?.();
    };
  }, []);

  const finishDrag = useCallback(
    (cancelled = false) => {
      const state = dragStateRef.current;
      if (!state) return;
      const generation = state.generation;
      state.cleanupListeners?.();
      dragStateRef.current = null;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      if (state.captureTarget) {
        try {
          if (state.captureTarget.hasPointerCapture(state.pointerId)) {
            state.captureTarget.releasePointerCapture(state.pointerId);
          }
        } catch {}
      }

      if (state.isDragging) {
        if (!cancelled) {
          dragJustEndedRef.current = true;
          if (dragResetTimerRef.current !== null) {
            clearTimeout(dragResetTimerRef.current);
          }
          dragResetTimerRef.current = setTimeout(() => {
            dragResetTimerRef.current = null;
            dragJustEndedRef.current = false;
          }, 120);
        }
        clearLongPressRef.current();

        if (cancelled) {
          // pointercancel : on annule le drag SANS le persister — restauration de
          // la position de départ locale et fin de session backend (cancel: true),
          // sans updateSettings ni persistance de l'offset.
          latestOffsetRef.current = state.startOffset;
          setHorizontalOffset(state.startOffset);
          if (isTauriAvailable()) {
            void (async () => {
              try {
                const restoredOffset = await enqueueNativeDrag<number>("end_x_drag", { cancel: true });
                if (generation !== dragGenerationRef.current) return;
                if (typeof restoredOffset === "number" && Number.isFinite(restoredOffset)) {
                  latestOffsetRef.current = restoredOffset;
                  setHorizontalOffset(restoredOffset);
                }
              } catch {}
            })();
          }
          return;
        }

        if (isTauriAvailable()) {
          void (async () => {
            try {
              const finalOffset = await enqueueNativeDrag<number>("end_x_drag", { cancel: false });
              if (generation !== dragGenerationRef.current) return;
              if (typeof finalOffset === "number" && Number.isFinite(finalOffset)) {
                latestOffsetRef.current = finalOffset;
                setHorizontalOffset(finalOffset);
              }
            } catch {}
          })();
        } else {
          updateHorizontalOffset(latestOffsetRef.current, true);
        }
      }
    },
    [clearLongPressRef, enqueueNativeDrag, updateHorizontalOffset]
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      dragStateRef.current?.cleanupListeners?.();
      dragJustEndedRef.current = false;
      if (dragResetTimerRef.current !== null) {
        clearTimeout(dragResetTimerRef.current);
        dragResetTimerRef.current = null;
      }

      const captureTarget = e.currentTarget as HTMLElement | null;

      const scheduleDragStep = () => {
        const state = dragStateRef.current;
        if (!state || !state.isDragging) return;

        if (isTauriAvailable()) {
          if (state.stepInFlight) {
            state.queuedStep = true;
            return;
          }
          if (rafIdRef.current === null) {
            rafIdRef.current = requestAnimationFrame(() => {
              rafIdRef.current = null;
              const active = dragStateRef.current;
              if (!active || !active.isDragging || active.stepInFlight) return;
              active.stepInFlight = true;
              active.queuedStep = false;
              void (async () => {
                try {
                  await active.beginPromise;
                  if (dragStateRef.current !== active || !active.isDragging) return;
                  const next = await enqueueNativeDrag<number | null>("step_x_drag", { persist: false });
                  if (dragStateRef.current !== active || !active.isDragging) return;
                  if (typeof next === "number" && Number.isFinite(next)) {
                    latestOffsetRef.current = next;
                    setHorizontalOffset(next);
                  }
                } catch {
                } finally {
                  active.stepInFlight = false;
                  if (active.queuedStep && dragStateRef.current === active && active.isDragging) {
                    active.queuedStep = false;
                    scheduleDragStep();
                  }
                }
              })();
            });
          }
        }
      };

      const onWindowPointerMove = (ev: PointerEvent) => {
        const state = dragStateRef.current;
        if (!state || ev.pointerId !== state.pointerId) return;
        if (!state.isDragging) {
          const deltaClientX = ev.clientX - state.startClientX;
          const deltaClientY = ev.clientY - state.startClientY;
          if (Math.abs(deltaClientX) >= 6 && Math.abs(deltaClientX) >= Math.abs(deltaClientY)) {
            state.isDragging = true;
            state.generation = ++dragGenerationRef.current;
            clearLongPressRef.current();
            try {
              state.captureTarget?.setPointerCapture(state.pointerId);
            } catch {}
            if (isTauriAvailable()) {
              state.beginPromise = enqueueNativeDrag<number>("begin_x_drag", {
                width: targetWidthRef.current,
              }).catch(() => null);
            }
          }
        }
        if (state.isDragging) {
          clearLongPressRef.current();
          if (isTauriAvailable()) {
            scheduleDragStep();
          } else {
            updateHorizontalOffset(state.startOffset + (ev.screenX - state.startScreenX), false);
          }
        }
      };

      const onWindowPointerUp = (ev: PointerEvent) => {
        const state = dragStateRef.current;
        if (!state || ev.pointerId !== state.pointerId) return;
        if (state.isDragging && !isTauriAvailable()) {
          latestOffsetRef.current = state.startOffset + (ev.screenX - state.startScreenX);
        }
        finishDrag(false);
      };

      const onWindowPointerCancel = (ev: PointerEvent) => {
        // Annule le drag SANS le persister et réinitialise aussi l'état du hook de gestes.
        cancelGestureRef.current();
        const state = dragStateRef.current;
        if (!state || ev.pointerId !== state.pointerId) return;
        finishDrag(true);
      };

      const onWindowBlur = () => {
        cancelGestureRef.current();
        finishDrag(false);
      };

      window.addEventListener("pointermove", onWindowPointerMove);
      window.addEventListener("pointerup", onWindowPointerUp);
      window.addEventListener("pointercancel", onWindowPointerCancel);
      window.addEventListener("blur", onWindowBlur);

      dragStateRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScreenX: e.screenX,
        startOffset: latestOffsetRef.current,
        generation: 0,
        isDragging: false,
        pointerId: e.pointerId,
        captureTarget,
        beginPromise: null,
        stepInFlight: false,
        queuedStep: false,
        cleanupListeners: () => {
          window.removeEventListener("pointermove", onWindowPointerMove);
          window.removeEventListener("pointerup", onWindowPointerUp);
          window.removeEventListener("pointercancel", onWindowPointerCancel);
          window.removeEventListener("blur", onWindowBlur);
        },
      };
    },
    [cancelGestureRef, clearLongPressRef, enqueueNativeDrag, finishDrag, targetWidthRef, updateHorizontalOffset]
  );

  const handlePointerUp = useCallback(() => {
    finishDrag(false);
  }, [finishDrag]);

  const handlePointerCancel = useCallback(() => {
    // pointercancel : annulation du drag sans persistance + reset des gestes.
    cancelGestureRef.current();
    finishDrag(true);
  }, [cancelGestureRef, finishDrag]);

  const isDraggingOrJustEnded = useCallback(
    () => Boolean(dragStateRef.current?.isDragging || dragJustEndedRef.current),
    []
  );

  const didDragJustEnd = useCallback(() => dragJustEndedRef.current, []);

  return {
    horizontalOffset,
    isDraggingOrJustEnded,
    didDragJustEnd,
    updateHorizontalOffset,
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
  };
}
