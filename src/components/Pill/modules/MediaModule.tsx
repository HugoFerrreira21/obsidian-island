import { motion, AnimatePresence } from "motion/react";
import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import type { MediaInfo, MediaTimeline, MediaPlaybackInfo, TrackItem } from "../../../hooks/useMediaSession";
import { useVolume } from "../../../hooks/useVolume";
import { gpuLayerHints } from "../animations";

// =============================================================================
// Media Playing Indicator (animated waveform bars for idle & expanded)
// =============================================================================

interface MediaIndicatorProps {
  isPlaying: boolean;
  color?: string;
}

export function MediaIndicator({ isPlaying, color = "#5839F2" }: MediaIndicatorProps) {
  return (
    <div className="flex items-end gap-[2.5px] h-[14px] px-0.5" style={gpuLayerHints.transform}>
      {[0, 1, 2, 3].map((i) => (
        <motion.div
          key={i}
          className="w-[2.5px] rounded-full"
          style={{
            backgroundColor: color,
            ...gpuLayerHints.transform,
          }}
          animate={{
            height: isPlaying
              ? [
                  `${4 + (i % 2) * 3}px`,
                  `${13 - (i % 3) * 2}px`,
                  `${6 + (i % 2) * 4}px`,
                  `${14 - (i % 2) * 3}px`,
                  `${4 + (i % 2) * 3}px`,
                ]
              : "3px",
          }}
          transition={{
            duration: 0.75 + i * 0.1,
            repeat: isPlaying ? Infinity : 0,
            delay: i * 0.12,
            ease: "easeInOut",
          }}
        />
      ))}
    </div>
  );
}

// =============================================================================
// Media Compact View (for idle/hover state)
// =============================================================================

interface MediaCompactProps {
  media: MediaInfo;
  onPlayPause?: () => void;
}

export function MediaCompact({ media, onPlayPause }: MediaCompactProps) {
  return (
    <div className="flex items-center gap-2 px-1 cursor-pointer" onClick={onPlayPause}>
      <MediaIndicator isPlaying={media.isPlaying} />
      <span className="text-[12px] text-white/90 truncate max-w-[80px]">
        {media.title || "Inconnu"}
      </span>
    </div>
  );
}

// =============================================================================
// Seekbar Component (Apple iOS Dynamic Island Inline Style)
// =============================================================================

const timeCache = new Map<number, string>();
const MAX_TIME_CACHE_SIZE = 100;

function formatTime(ms: number): string {
  const cached = timeCache.get(ms);
  if (cached) return cached;

  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const result = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  if (timeCache.size > MAX_TIME_CACHE_SIZE) {
    timeCache.clear();
  }
  timeCache.set(ms, result);
  return result;
}

interface SeekBarProps {
  timeline: MediaTimeline;
  onSeek: (positionMs: number) => void;
}

function SeekBar({ timeline, onSeek }: SeekBarProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragPosition, setDragPosition] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  const progress = isDragging
    ? dragPosition
    : timeline.durationMs > 0
    ? Math.max(0, Math.min(1, timeline.positionMs / timeline.durationMs))
    : 0;

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!timeline.canSeek || !barRef.current) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      const rect = barRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setDragPosition(pos);
      setIsDragging(true);
    },
    [timeline.canSeek]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDragging || !barRef.current) return;
      const rect = barRef.current.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setDragPosition(pos);
    },
    [isDragging]
  );

  const handlePointerUp = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    onSeek(dragPosition * timeline.durationMs);
  }, [isDragging, dragPosition, timeline.durationMs, onSeek]);

  const displayPosition = isDragging ? dragPosition * timeline.durationMs : timeline.positionMs;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!timeline.canSeek) return;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowRight":
        case "ArrowUp":
          next = timeline.positionMs + 5000;
          break;
        case "ArrowLeft":
        case "ArrowDown":
          next = timeline.positionMs - 5000;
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
      onSeek(Math.max(0, Math.min(timeline.durationMs, next)));
    },
    [timeline.canSeek, timeline.positionMs, timeline.durationMs, onSeek]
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
            className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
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

// =============================================================================
// Crisp Apple-style Transport Icons
// =============================================================================

function RepeatIcon({ mode }: { mode: "none" | "track" | "list" }) {
  return (
    <div className="relative flex items-center justify-center">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="17 1 21 5 17 9" />
        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
        <polyline points="7 23 3 19 7 15" />
        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      </svg>
      {mode === "track" && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[11px] h-[11px] px-0.5 rounded-full bg-[#1ED760] text-black font-extrabold text-[7.5px] leading-none flex items-center justify-center shadow-sm">
          1
        </span>
      )}
    </div>
  );
}

function ShuffleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 3 21 3 21 8" />
      <line x1="4" y1="20" x2="21" y2="3" />
      <polyline points="21 16 21 21 16 21" />
      <line x1="15" y1="15" x2="21" y2="21" />
      <line x1="4" y1="4" x2="9" y2="9" />
    </svg>
  );
}

// =============================================================================
// Media Expanded View (Apple Dynamic Island Now Playing)
// =============================================================================

const sourceLabelCache = new Map<string, string | null>();

function getSourceLabel(appName: string | undefined): string | null {
  if (!appName?.trim()) return null;
  const cached = sourceLabelCache.get(appName);
  if (cached !== undefined) return cached;

  const lower = appName.toLowerCase();
  let result: string | null;
  if (lower.includes("youtube")) result = "YouTube";
  else if (lower.includes("spotify")) result = "Spotify";
  else if (lower.includes("apple") || lower.includes("itunes")) result = "Apple Music";
  else if (lower.includes("chrome")) result = "Chrome";
  else if (lower.includes("firefox")) result = "Firefox";
  else if (lower.includes("edge")) result = "Edge";
  else if (lower.includes("vlc")) result = "VLC";
  else result = appName.length > 16 ? `${appName.slice(0, 16)}…` : appName;

  if (sourceLabelCache.size > 50) sourceLabelCache.clear();
  sourceLabelCache.set(appName, result);
  return result;
}

interface MediaExpandedProps {
  media: MediaInfo | null;
  recentSources?: string[];
  timeline?: MediaTimeline | null;
  playbackInfo?: MediaPlaybackInfo | null;
  nextTrack?: TrackItem | null;
  accentColor?: string;
  thumbnail?: string | null;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleRepeat?: () => void;
  onToggleShuffle?: () => void;
  onPauseOthers?: () => void;
  onSeek?: (positionMs: number) => void;
}

function VolumeInlineControl() {
  const { volume, setVolume, toggleMute } = useVolume(2000);
  const [localLevel, setLocalLevel] = useState(volume.level);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDragging) {
      setLocalLevel(volume.level);
    }
  }, [volume.level, isDragging]);

  const updateFromPointer = useCallback((e: React.PointerEvent) => {
    if (!barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const newVol = Math.round(ratio * 100);
    setLocalLevel(newVol);
    void setVolume(newVol);
  }, [setVolume]);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    setIsDragging(true);
    barRef.current?.setPointerCapture(e.pointerId);
    updateFromPointer(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    e.stopPropagation();
    updateFromPointer(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    e.stopPropagation();
    setIsDragging(false);
    barRef.current?.releasePointerCapture(e.pointerId);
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
        void setVolume(next);
      }}
      title="Volume du système (survolez pour afficher la réglette)"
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

      {/* Slide de volume : visible uniquement au survol ou pendant le glissement */}
      <AnimatePresence>
        {showSlider && (
          <motion.div
            key="volume-slider-bar"
            ref={barRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: 84 }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 28 }}
            className="relative h-[4px] hover:h-[6px] bg-white/[0.14] rounded-full cursor-pointer overflow-hidden flex-shrink-0 group"
          >
            <div
              className="h-full bg-white/85 group-hover:bg-white rounded-full transition-[width] duration-75"
              style={{ width: `${volume.isMuted ? 0 : localLevel}%` }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pourcentage de volume : toujours visible */}
      <span className="text-[10.5px] font-medium text-white/60 tabular-nums select-none flex-shrink-0">
        {volume.isMuted ? "0%" : `${localLevel}%`}
      </span>
    </div>
  );
}

export function MediaExpanded({
  media,
  timeline,
  playbackInfo,
  nextTrack,
  thumbnail,
  onPlayPause,
  onNext,
  onPrevious,
  onToggleRepeat,
  onToggleShuffle,
  onSeek,
}: MediaExpandedProps) {
  const sourceLabel = useMemo(() => {
    if (!media) return null;
    return getSourceLabel(media.appName);
  }, [media?.appName]);

  const isShuffleActive = Boolean(playbackInfo?.isShuffle);
  const isRepeatActive = Boolean(playbackInfo?.repeatMode && playbackInfo.repeatMode !== "none");
  const repeatMode = playbackInfo?.repeatMode ?? "none";

  // Prochain titre : cover, titre et artiste
  const nextCover = nextTrack?.thumbnail || (media?.album ? thumbnail : null);
  const nextTitle = nextTrack?.title || (media?.album ? `Album • ${media.album}` : "Morceau suivant");
  const nextArtist = nextTrack?.artist || media?.artist || "À suivre";

  if (!media) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-4 text-center select-none">
        <div className="w-10 h-10 rounded-2xl bg-white/[0.06] border border-white/[0.09] flex items-center justify-center text-white/45 mb-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        </div>
        <span className="text-white/85 text-[12.5px] font-medium">Aucune lecture en cours</span>
        <span className="text-white/45 text-[10.5px] mt-0.5">
          Lancez un titre sur Spotify, YouTube ou votre lecteur
        </span>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col justify-between h-full select-none pt-0.5">
      {/* Row 1: Grand Album Cover + Metadata + Contrôle du son */}
      <motion.div
        className="flex items-center gap-3"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
      >
        {/* Cover en GRAND (66x66px) avec spring d'éclosion */}
        <motion.div
          className="w-[66px] h-[66px] rounded-[16px] overflow-hidden flex-shrink-0 flex items-center justify-center bg-white/[0.06] border border-white/[0.12] shadow-sm"
          initial={{ scale: 0.88, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 360, damping: 25, delay: 0.04 }}
        >
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={media.title || "Pochette"}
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
        </motion.div>

        {/* Titre, Artiste & Contrôle Volume */}
        <div className="flex flex-col min-w-0 flex-1 justify-center">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span
              className="text-white font-semibold truncate text-[13.5px] tracking-tight leading-tight"
              title={media.title || undefined}
            >
              {media.title || "Titre inconnu"}
            </span>
            {sourceLabel && (
              <span className="text-[9.5px] font-medium text-white/45 px-1.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] flex-shrink-0">
                {sourceLabel}
              </span>
            )}
          </div>

          <span
            className="text-white/60 text-[11.5px] font-medium truncate mt-0.5"
            title={media.artist || undefined}
          >
            {media.artist || "Artiste inconnu"}
          </span>

          {/* Volume slider inline */}
          <VolumeInlineControl />
        </div>
      </motion.div>

      {/* Row 2: Slide bar de durée */}
      <motion.div
        className="relative my-0.5"
        initial={{ opacity: 0, scaleX: 0.96 }}
        animate={{ opacity: 1, scaleX: 1 }}
        transition={{ duration: 0.24, delay: 0.05, ease: "easeOut" }}
      >
        {timeline && timeline.durationMs > 0 && onSeek ? (
          <SeekBar timeline={timeline} onSeek={onSeek} />
        ) : (
          <div className="h-[4px] w-full bg-white/10 rounded-full" />
        )}
      </motion.div>

      {/* Row 3: Contrôles de lecture transport */}
      <motion.div
        className="flex items-center justify-center gap-3.5 pt-0.5"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, delay: 0.08, ease: "easeOut" }}
      >
        {/* Shuffle */}
        {onToggleShuffle && (
          <motion.button
            type="button"
            className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              isShuffleActive
                ? "text-[#1ED760] bg-[#1ED760]/20 border border-[#1ED760]/40 shadow-[0_0_12px_rgba(30,215,96,0.30)]"
                : "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
            }`}
            aria-label={isShuffleActive ? "Aléatoire activé" : "Activer la lecture aléatoire"}
            title={isShuffleActive ? "Aléatoire : Activé" : "Aléatoire : Désactivé"}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.88 }}
            onClick={onToggleShuffle}
          >
            <ShuffleIcon />
            {isShuffleActive && (
              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#1ED760] shadow-[0_0_4px_#1ED760]" />
            )}
          </motion.button>
        )}

        {/* Previous */}
        <motion.button
          type="button"
          className="w-8 h-8 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          aria-label="Titre précédent"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          onClick={onPrevious}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2.2v12H6V6zm3.8 6 9.2 6V6l-9.2 6z" />
          </svg>
        </motion.button>

        {/* Play / Pause */}
        <motion.button
          type="button"
          className="w-10 h-10 rounded-full bg-white text-[#0a0a0e] flex items-center justify-center cursor-pointer hover:bg-white/90 transition-colors shadow-sm"
          aria-label={media.isPlaying ? "Pause" : "Lecture"}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.93 }}
          onClick={onPlayPause}
        >
          {media.isPlaying ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="5" width="4" height="14" rx="1.2" />
              <rect x="14" y="5" width="4" height="14" rx="1.2" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" className="ml-0.5">
              <path d="M7.5 5.2v13.6c0 .8.9 1.3 1.5.9l10.6-6.8c.6-.4.6-1.4 0-1.8L9 4.3c-.6-.4-1.5.1-1.5.9z" />
            </svg>
          )}
        </motion.button>

        {/* Next */}
        <motion.button
          type="button"
          className="w-8 h-8 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          aria-label="Titre suivant"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          onClick={onNext}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M5 18l9.2-6L5 6v12zm10.8-12v12H18V6h-2.2z" />
          </svg>
        </motion.button>

        {/* Repeat */}
        {onToggleRepeat && (
          <motion.button
            type="button"
            className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              isRepeatActive
                ? "text-[#1ED760] bg-[#1ED760]/20 border border-[#1ED760]/40 shadow-[0_0_12px_rgba(30,215,96,0.30)]"
                : "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
            }`}
            aria-label={`Répéter: ${
              repeatMode === "track"
                ? "Ce titre en boucle"
                : repeatMode === "list"
                ? "Toute la liste"
                : "Désactivé"
            }`}
            title={`Répéter: ${
              repeatMode === "track"
                ? "Ce titre en boucle"
                : repeatMode === "list"
                ? "Toute la liste"
                : "Désactivé"
            }`}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.88 }}
            onClick={onToggleRepeat}
          >
            <RepeatIcon mode={repeatMode} />
            {isRepeatActive && (
              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#1ED760] shadow-[0_0_4px_#1ED760]" />
            )}
          </motion.button>
        )}
      </motion.div>

      {/* Row 4: Carte interactive Prochain son (avec cover + titre) */}
      <motion.div
        onClick={onNext}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onNext();
          }
        }}
        title="Cliquer pour lancer le morceau suivant"
        className="group flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] active:bg-white/[0.13] border border-white/[0.07] hover:border-white/[0.14] transition-all cursor-pointer"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: 0.11, ease: "easeOut" }}
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.98 }}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {/* Cover du prochain son */}
          <div className="relative w-7 h-7 rounded-[7px] overflow-hidden bg-white/[0.08] border border-white/[0.12] flex items-center justify-center flex-shrink-0 shadow-sm">
            {nextCover ? (
              <img
                src={nextCover}
                alt={nextTitle}
                className="w-full h-full object-cover"
                draggable={false}
              />
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-white/45">
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            )}
            <div className="absolute inset-0 bg-black/15 group-hover:bg-transparent transition-colors" />
          </div>

          {/* Titre et artiste du prochain son */}
          <div className="flex flex-col min-w-0 flex-1 justify-center">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] uppercase tracking-wider font-semibold text-white/40 group-hover:text-white/60 transition-colors">
                À suivre
              </span>
            </div>
            <span
              className="text-[11.5px] font-medium text-white/90 group-hover:text-white truncate leading-tight transition-colors"
              title={`${nextTitle} • ${nextArtist}`}
            >
              {nextTitle}
            </span>
          </div>
        </div>

        {/* Action passer avec chevron */}
        <div className="flex items-center gap-1 text-white/40 group-hover:text-white transition-colors flex-shrink-0 pr-1">
          <span className="text-[10px] font-medium">Passer</span>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
            <path d="M5 18l9.2-6L5 6v12zm10.8-12v12H18V6h-2.2z" />
          </svg>
        </div>
      </motion.div>
    </div>
  );
}
