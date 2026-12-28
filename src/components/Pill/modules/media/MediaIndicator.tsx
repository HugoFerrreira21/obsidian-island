import { motion } from "motion/react";
import { gpuLayerHints } from "../../animations";

// =============================================================================
// Media Playing Indicator (animated waveform bars for idle & expanded)
// =============================================================================

interface MediaIndicatorProps {
  isPlaying: boolean;
  color?: string;
  audioLevel?: number;
}

export function computeReactiveBarHeight(barIndex: number, audioLevel: number): number {
  const weights = [0.72, 1.0, 0.85, 0.62];
  const weight = weights[barIndex % weights.length];
  const clamped = Math.max(0, Math.min(1, audioLevel));
  return Math.round((3 + clamped * 11 * weight) * 10) / 10;
}

const MAX_BAR_HEIGHT = 14;

export function MediaIndicator({ isPlaying, color = "#EB0028", audioLevel }: MediaIndicatorProps) {
  const isLiveAudioReactive =
    isPlaying && typeof audioLevel === "number" && Number.isFinite(audioLevel) && audioLevel > 0.01;

  return (
    <div
      data-testid="media-indicator"
      data-audio-reactive={isLiveAudioReactive ? "true" : "false"}
      className="flex items-end gap-[2.5px] h-[14px] px-0.5"
      style={gpuLayerHints.transform}
    >
      {[0, 1, 2, 3].map((i) => (
        <motion.div
          key={i}
          className="w-[2.5px] h-[14px] rounded-full origin-bottom"
          style={{
            backgroundColor: color,
            ...gpuLayerHints.transform,
          }}
          animate={{
            scaleY: isLiveAudioReactive
              ? computeReactiveBarHeight(i, audioLevel!) / MAX_BAR_HEIGHT
              : isPlaying
              ? [
                  (4 + (i % 2) * 3) / MAX_BAR_HEIGHT,
                  (13 - (i % 3) * 2) / MAX_BAR_HEIGHT,
                  (6 + (i % 2) * 4) / MAX_BAR_HEIGHT,
                  (14 - (i % 2) * 3) / MAX_BAR_HEIGHT,
                  (4 + (i % 2) * 3) / MAX_BAR_HEIGHT,
                ]
              : 3 / MAX_BAR_HEIGHT,
          }}
          transition={
            isLiveAudioReactive
              ? { duration: 0.09, ease: "easeOut" }
              : {
                  duration: 0.75 + i * 0.1,
                  repeat: isPlaying ? Infinity : 0,
                  delay: i * 0.12,
                  ease: "easeInOut",
                }
          }
        />
      ))}
    </div>
  );
}
