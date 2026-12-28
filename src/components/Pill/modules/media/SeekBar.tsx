import { useState, useCallback, useRef, useEffect } from "react";
import type { MediaTimeline } from "../../../../hooks/useMediaSession";
import { gpuLayerHints } from "../../animations";
import { formatTime } from "./formatTime";

// =============================================================================
// Seekbar Component (Apple iOS Dynamic Island Inline Style)
// =============================================================================

interface SeekBarProps {
  timeline: MediaTimeline;
  isPlaying?: boolean;
  onSeek: (positionMs: number) => void;
}

export function SeekBar({ timeline, isPlaying = false, onSeek }: SeekBarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragPosition, setDragPosition] = useState(0);
  const [livePositionMs, setLivePositionMs] = useState(timeline.positionMs);
  const anchorRef = useRef({ baseMs: timeline.positionMs, wallMs: Date.now() });
  const barRef = useRef<HTMLDivElement>(null);
  // Mirror of isDragging for event handlers: pointercancel/lostpointercapture
  // can fire before React re-renders, so state closures would be stale.
  const isDraggingRef = useRef(false);

  useEffect(() => {
    anchorRef.current = { baseMs: timeline.positionMs, wallMs: Date.now() };
    setLivePositionMs(timeline.positionMs);
  }, [timeline]);

  const livePositionRef = useRef(livePositionMs);
  livePositionRef.current = livePositionMs;

  useEffect(() => {
    if (!isPlaying || isDragging || timeline.durationMs <= 0) return;
    anchorRef.current = { baseMs: livePositionRef.current, wallMs: Date.now() };
    const intervalId = window.setInterval(() => {
      const elapsed = Math.max(0, Date.now() - anchorRef.current.wallMs);
      const nextPos = Math.min(timeline.durationMs, anchorRef.current.baseMs + elapsed);
      setLivePositionMs(nextPos);
    }, 250);
    return () => window.clearInterval(intervalId);
  }, [isPlaying, isDragging, timeline.durationMs]);

  const progress = isDragging
    ? dragPosition
    : timeline.durationMs > 0
    ? Math.max(0, Math.min(1, livePositionMs / timeline.durationMs))
    : 0;

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!timeline.canSeek || !barRef.current) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const rect = barRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setDragPosition(pos);
      isDraggingRef.current = true;
      setIsDragging(true);
    },
    [timeline.canSeek]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current || !barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setDragPosition(pos);
  }, []);

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setIsDragging(false);
      if (barRef.current?.hasPointerCapture(e.pointerId)) {
        barRef.current.releasePointerCapture(e.pointerId);
      }
      const targetMs = dragPosition * timeline.durationMs;
      anchorRef.current = { baseMs: targetMs, wallMs: Date.now() };
      setLivePositionMs(targetMs);
      onSeek(targetMs);
    },
    [dragPosition, timeline.durationMs, onSeek]
  );

  // Gesture interrupted (OS gesture, palm rejection…): abort the drag and snap
  // back to the last live position without committing a seek.
  const handlePointerCancel = useCallback(
    (e: React.PointerEvent) => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;
      setIsDragging(false);
      if (barRef.current?.hasPointerCapture(e.pointerId)) {
        barRef.current.releasePointerCapture(e.pointerId);
      }
      anchorRef.current = { baseMs: livePositionMs, wallMs: Date.now() };
    },
    [livePositionMs]
  );

  // Capture lost without pointerup/pointercancel (window blur, element
  // removal): never leave the bar stuck in the dragging state.
  const handleLostPointerCapture = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
  }, []);

  const displayPosition = isDragging ? dragPosition * timeline.durationMs : livePositionMs;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!timeline.canSeek) return;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowRight":
        case "ArrowUp":
          next = livePositionMs + 5000;
          break;
        case "ArrowLeft":
        case "ArrowDown":
          next = livePositionMs - 5000;
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = timeline.durationMs;
          break;
        default:
          return;
      }
      e.preventDefault();
      // Ne pas laisser le listener document de PillExpanded intercepter
      // arrows/Home/End pour changer d'onglet pendant un seek clavier.
      e.stopPropagation();
      const clamped = Math.max(0, Math.min(timeline.durationMs, next));
      anchorRef.current = { baseMs: clamped, wallMs: Date.now() };
      setLivePositionMs(clamped);
      onSeek(clamped);
    },
    [timeline.canSeek, livePositionMs, timeline.durationMs, onSeek]
  );

  return (
    <div className="flex items-center gap-2.5 w-full px-0.5 select-none">
      <span className="text-[11px] font-medium text-white/45 tabular-nums w-8 text-left">
        {formatTime(displayPosition)}
      </span>

      <div
        ref={barRef}
        className="relative flex-1 h-[5px] bg-white/[0.14] hover:h-[7px] rounded-full cursor-pointer group transition-all"
        role="slider"
        aria-label="Position de lecture"
        aria-valuemin={0}
        aria-valuemax={timeline.durationMs}
        aria-valuenow={displayPosition}
        aria-valuetext={formatTime(displayPosition)}
        tabIndex={timeline.canSeek ? 0 : -1}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
        style={gpuLayerHints.transform}
      >
        <div
          className="absolute left-0 top-0 h-full bg-white/90 rounded-full transition-[width] duration-100"
          style={{
            width: `${progress * 100}%`,
          }}
        />
        {timeline.canSeek && (
          <div
            className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            style={{
              left: `calc(${progress * 100}% - 5px)`,
              opacity: isDragging ? 1 : undefined,
            }}
          />
        )}
      </div>

      <span className="text-[11px] font-medium text-white/45 tabular-nums w-8 text-right">
        {formatTime(timeline.durationMs)}
      </span>
    </div>
  );
}
