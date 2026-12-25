import { motion } from "motion/react";
import { useState, useCallback, useRef, useEffect } from "react";
import { useVolume } from "../../../../hooks/useVolume";

// Minimum delay between two set_system_volume IPC calls while dragging.
const VOLUME_IPC_THROTTLE_MS = 80;

export function VolumeInlineControl() {
  const { volume, setVolume, toggleMute } = useVolume(2000);
  const [localLevel, setLocalLevel] = useState(volume.level);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  // Mirror of isDragging: pointercancel/lostpointercapture can fire before
  // React re-renders, so state closures would be stale.
  const isDraggingRef = useRef(false);
  // IPC throttle state: pointermove can fire at display refresh rate, far
  // faster than the system volume IPC should be spammed.
  const lastSentLevelRef = useRef<number | null>(null);
  const lastSentAtRef = useRef(0);
  const pendingLevelRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDragging) {
      setLocalLevel(volume.level);
    }
  }, [volume.level, isDragging]);

  // Drop any scheduled trailing flush on unmount.
  useEffect(() => {
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, []);

  const flushPendingVolume = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const pending = pendingLevelRef.current;
    pendingLevelRef.current = null;
    if (pending !== null && pending !== lastSentLevelRef.current) {
      lastSentLevelRef.current = pending;
      lastSentAtRef.current = Date.now();
      // setVolume catches its own IPC rejections (see useVolume).
      void setVolume(pending);
    }
  }, [setVolume]);

  // Throttle with a trailing edge: at most one IPC per VOLUME_IPC_THROTTLE_MS,
  // and the final dragged value is always delivered.
  const queueVolume = useCallback(
    (next: number, immediate = false) => {
      pendingLevelRef.current = next;
      const elapsed = Date.now() - lastSentAtRef.current;
      if (immediate || elapsed >= VOLUME_IPC_THROTTLE_MS) {
        flushPendingVolume();
      } else if (flushTimerRef.current === null) {
        flushTimerRef.current = window.setTimeout(() => {
          flushTimerRef.current = null;
          flushPendingVolume();
        }, Math.max(0, VOLUME_IPC_THROTTLE_MS - elapsed));
      }
    },
    [flushPendingVolume]
  );

  const updateFromPointer = useCallback(
    (e: React.PointerEvent) => {
      if (!barRef.current) return;
      const rect = barRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const newVol = Math.round(ratio * 100);
      setLocalLevel(newVol);
      queueVolume(newVol);
    },
    [queueVolume]
  );

  const endDrag = useCallback((e: React.PointerEvent) => {
    isDraggingRef.current = false;
    setIsDragging(false);
    if (barRef.current?.hasPointerCapture(e.pointerId)) {
      barRef.current.releasePointerCapture(e.pointerId);
    }
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    isDraggingRef.current = true;
    setIsDragging(true);
    barRef.current?.setPointerCapture(e.pointerId);
    updateFromPointer(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    e.stopPropagation();
    updateFromPointer(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    e.stopPropagation();
    updateFromPointer(e);
    endDrag(e);
    // Deliver the final value immediately rather than waiting for the throttle.
    flushPendingVolume();
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    e.stopPropagation();
    endDrag(e);
    // Keep the system in sync with the last dragged value.
    flushPendingVolume();
  };

  const handleLostPointerCapture = () => {
    // Capture lost without pointerup/pointercancel (alt-tab, element removal):
    // end the drag so the slider cannot stay stuck.
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    flushPendingVolume();
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent) => {
    let next: number | null = null;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowUp":
        next = localLevel + 5;
        break;
      case "ArrowLeft":
      case "ArrowDown":
        next = localLevel - 5;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 100;
        break;
      default:
        return;
    }
    e.preventDefault();
    // Ne pas laisser le listener document de PillExpanded intercepter
    // arrows/Home/End pour changer d'onglet pendant un réglage clavier.
    e.stopPropagation();
    const clamped = Math.max(0, Math.min(100, next));
    setLocalLevel(clamped);
    queueVolume(clamped, true);
  };

  const showSlider = isHovered || isDragging;

  return (
    <div
      className="inline-flex items-center gap-1.5 mt-1 select-none cursor-pointer self-start rounded-full px-2 py-0.5 -ml-1 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] hover:border-white/[0.12] transition-all"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        if (!isDragging) setIsHovered(false);
      }}
      onWheel={(e) => {
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 3 : -3;
        const next = Math.max(0, Math.min(100, localLevel + delta));
        setLocalLevel(next);
        queueVolume(next);
      }}
      title="Volume du système (survolez pour afficher la réglette)"
      data-testid="volume-inline-root"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void toggleMute();
        }}
        className="w-4 h-4 flex items-center justify-center text-white/50 hover:text-white transition-colors cursor-pointer flex-shrink-0"
        aria-label={volume.isMuted ? "Activer le son" : "Couper le son"}
      >
        {volume.isMuted || localLevel === 0 ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="1" y1="1" x2="23" y2="23" />
            <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
            <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        ) : localLevel < 50 ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        )}
      </button>

      {/* Slide de volume : visible au survol/glissement, et dépliée au focus
          clavier pour rester utilisable sans souris. Toujours montée pour que
          le role="slider" reste atteignable au Tab. */}
      <motion.div
        key="volume-slider-bar"
        ref={barRef}
        data-testid="volume-inline-slider"
        role="slider"
        tabIndex={0}
        aria-label="Volume du système"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={volume.isMuted ? 0 : localLevel}
        aria-valuetext={volume.isMuted ? "Muet" : `${localLevel}%`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleSliderKeyDown}
        onFocus={() => setIsHovered(true)}
        onBlur={() => {
          if (!isDraggingRef.current) setIsHovered(false);
        }}
        initial={false}
        animate={{ opacity: showSlider ? 1 : 0, width: showSlider ? 84 : 0 }}
        transition={{ type: "spring", stiffness: 400, damping: 28 }}
        className="relative h-[4px] hover:h-[6px] bg-white/[0.14] rounded-full cursor-pointer overflow-hidden flex-shrink-0 group"
        style={{ pointerEvents: showSlider ? "auto" : "none" }}
      >
        <div
          className="h-full bg-white/85 group-hover:bg-white rounded-full transition-[width] duration-75"
          style={{ width: `${volume.isMuted ? 0 : localLevel}%` }}
        />
      </motion.div>

      {/* Pourcentage de volume : toujours visible */}
      <span className="text-[10.5px] font-medium text-white/60 tabular-nums select-none flex-shrink-0">
        {volume.isMuted ? "0%" : `${localLevel}%`}
      </span>
    </div>
  );
}
