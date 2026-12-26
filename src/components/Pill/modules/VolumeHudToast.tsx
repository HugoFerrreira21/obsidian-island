import { motion } from "motion/react";
import type { VolumeHudPayload } from "../../../hooks/useLiveActivities";

export interface VolumeHudToastProps {
  volume: VolumeHudPayload;
  accentColor?: string;
}

export function VolumeHudToast({ volume, accentColor = "#EC4899" }: VolumeHudToastProps) {
  const isMuted = volume.is_muted || volume.level === 0;
  const pct = Math.max(0, Math.min(100, Math.round(volume.level)));

  return (
    <motion.div
      data-testid="live-volume-hud"
      className="w-full h-full flex items-center gap-2.5 px-3.5 select-none pointer-events-none"
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={{ type: "spring", stiffness: 320, damping: 26 }}
      aria-live="polite"
      aria-label={isMuted ? "Son coupé" : `Volume système ${pct}%`}
    >
      {/* Speaker / Mute glyph */}
      <div className="w-4 h-4 flex items-center justify-center flex-shrink-0">
        {isMuted ? (
          <svg viewBox="0 0 16 16" className="w-4 h-4 text-rose-500" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3.2L4.8 5.8H2.5v4.4h2.3L8 12.8V3.2z" fill="currentColor" stroke="none" />
            <path d="M11 6l3 4m0-4l-3 4" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="w-4 h-4 text-[#2A1823]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7.6 3.2L4.6 5.8H2.4v4.4h2.2l3 2.6V3.2z" fill="currentColor" stroke="none" />
            {pct > 15 && <path d="M10.4 5.9a3 3 0 010 4.2" />}
            {pct > 55 && <path d="M12.3 4.1a5.6 5.6 0 010 7.8" />}
          </svg>
        )}
      </div>

      {/* Sakura Volume Progress Bar */}
      <div className="flex-1 h-[6px] rounded-full bg-pink-200/70 overflow-hidden">
        <div
          className="h-full rounded-full transition-[width] duration-75 ease-out"
          style={{
            width: `${isMuted ? 0 : pct}%`,
            backgroundColor: isMuted ? "#FB7185" : accentColor,
            boxShadow: isMuted ? "none" : `0 0 8px ${accentColor}66`,
          }}
        />
      </div>

      {/* Percentage or Muted text */}
      <span
        className={`text-[11px] font-semibold tabular-nums min-w-[30px] text-right ${
          isMuted ? "text-rose-600" : "text-[#2A1823]"
        }`}
      >
        {isMuted ? "Muet" : `${pct}%`}
      </span>
    </motion.div>
  );
}
