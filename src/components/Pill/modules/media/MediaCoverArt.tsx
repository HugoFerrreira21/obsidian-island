import { motion } from "motion/react";
import type { KeyboardEvent, MouseEvent } from "react";
import { hexToRgba } from "../../../../lib/albumAmbilight";

export interface MediaCoverArtProps {
  title?: string | null;
  thumbnail?: string | null;
  accentColor: string;
  vinylCover: boolean;
  isPlaying: boolean;
  reducedMotion: boolean;
  onFocusApp: (e: MouseEvent) => void;
  onFocusAppKeyDown: (e: KeyboardEvent) => void;
}

export function MediaCoverArt({
  title,
  thumbnail,
  accentColor,
  vinylCover,
  isPlaying,
  reducedMotion,
  onFocusApp,
  onFocusAppKeyDown,
}: MediaCoverArtProps) {
  return (
    <motion.div
      data-testid="focus-media-app-btn"
      title="Ouvrir l'application musicale"
      role="button"
      tabIndex={0}
      aria-label="Ouvrir l'application musicale"
      onClick={onFocusApp}
      onKeyDown={onFocusAppKeyDown}
      className="relative w-[68px] h-[68px] flex-shrink-0 flex items-center justify-center cursor-pointer"
      initial={{ scale: 0.88, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 360, damping: 25, delay: 0.04 }}
    >
      {/* Ambilight Halo */}
      <div
        data-testid="media-ambilight-glow"
        className="absolute -inset-2 rounded-full pointer-events-none blur-md transition-colors duration-500"
        style={{
          background: `radial-gradient(circle, ${hexToRgba(accentColor, 0.38)} 0%, transparent 72%)`,
        }}
      />

      {vinylCover ? (
        <div
          data-testid="media-vinyl-disc"
          data-spinning={isPlaying && !reducedMotion ? "running" : "paused"}
          className={`relative w-[66px] h-[66px] rounded-full flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.65)] ${
            reducedMotion ? "" : "obsidian-vinyl-spin"
          }`}
          style={{
            animationPlayState: isPlaying && !reducedMotion ? "running" : "paused",
            background:
              "repeating-radial-gradient(circle at center, #141418 0px, #141418 2px, #202028 2.6px, #121216 3.5px)",
            border: "1px solid rgba(255,255,255,0.14)",
          }}
        >
          {/* Subtle vinyl specular sheen */}
          <div
            className="absolute inset-0 rounded-full pointer-events-none"
            style={{
              background:
                "conic-gradient(from 35deg, rgba(255,255,255,0.14) 0deg, transparent 42deg, transparent 175deg, rgba(255,255,255,0.1) 215deg, transparent 260deg)",
            }}
          />
          {/* Circular album artwork center label */}
          <div className="relative w-[38px] h-[38px] rounded-full overflow-hidden border border-white/20 bg-white/[0.06] flex items-center justify-center">
            {thumbnail ? (
              <img
                src={thumbnail}
                alt={title || "Pochette"}
                className="w-full h-full object-cover"
                draggable={false}
              />
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-white/55">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            )}
          </div>
          {/* Vinyl spindle center hole */}
          <div className="absolute w-[6px] h-[6px] rounded-full bg-[#09090d] border border-white/25" />
        </div>
      ) : (
        <div
          data-testid="media-square-cover"
          className="relative w-[66px] h-[66px] rounded-[16px] overflow-hidden flex items-center justify-center bg-white/[0.06] border border-white/[0.12] shadow-sm"
        >
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={title || "Pochette"}
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-white/45">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          )}
        </div>
      )}
    </motion.div>
  );
}
