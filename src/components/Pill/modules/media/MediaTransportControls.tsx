import { motion } from "motion/react";
import { formatSleepTimerRemaining } from "../../../../hooks/useSleepTimer";
import { RepeatIcon, ShuffleIcon } from "./TransportIcons";

export interface MediaTransportControlsProps {
  isPlaying: boolean;
  isShuffleSupported: boolean;
  isShuffleActive: boolean;
  isRepeatSupported: boolean;
  repeatMode: "none" | "track" | "list";
  isRepeatActive: boolean;
  hasSleepTimer: boolean;
  sleepTimerActive: boolean;
  sleepTimerRemainingMs: number;
  showSleepTimer: boolean;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleShuffle?: () => void;
  onToggleRepeat?: () => void;
  onToggleSleepTimerPanel: () => void;
}

export function MediaTransportControls({
  isPlaying,
  isShuffleSupported,
  isShuffleActive,
  isRepeatSupported,
  repeatMode,
  isRepeatActive,
  hasSleepTimer,
  sleepTimerActive,
  sleepTimerRemainingMs,
  showSleepTimer,
  onPlayPause,
  onNext,
  onPrevious,
  onToggleShuffle,
  onToggleRepeat,
  onToggleSleepTimerPanel,
}: MediaTransportControlsProps) {
  return (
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
          data-testid="shuffle-btn"
          disabled={!isShuffleSupported}
          className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all ${
            isShuffleSupported ? "cursor-pointer" : "cursor-not-allowed opacity-35"
          } ${
            isShuffleSupported && isShuffleActive
              ? "text-[#1ED760] bg-[#1ED760]/20 border border-[#1ED760]/40 shadow-[0_0_12px_rgba(30,215,96,0.30)]"
              : isShuffleSupported
              ? "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
              : "text-white/40"
          }`}
          aria-label={
            !isShuffleSupported
              ? "Aléatoire indisponible pour cette source"
              : isShuffleActive
              ? "Aléatoire activé"
              : "Activer la lecture aléatoire"
          }
          title={
            !isShuffleSupported
              ? "Aléatoire non exposé par cette source"
              : isShuffleActive
              ? "Aléatoire : Activé"
              : "Aléatoire : Désactivé"
          }
          whileHover={isShuffleSupported ? { scale: 1.08 } : undefined}
          whileTap={isShuffleSupported ? { scale: 0.88 } : undefined}
          onClick={isShuffleSupported ? onToggleShuffle : undefined}
        >
          <ShuffleIcon />
          {isShuffleSupported && isShuffleActive && (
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
        aria-label={isPlaying ? "Pause" : "Lecture"}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.93 }}
        onClick={onPlayPause}
      >
        {isPlaying ? (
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
          data-testid="repeat-btn"
          disabled={!isRepeatSupported}
          className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all ${
            isRepeatSupported ? "cursor-pointer" : "cursor-not-allowed opacity-35"
          } ${
            isRepeatSupported && isRepeatActive
              ? "text-[#1ED760] bg-[#1ED760]/20 border border-[#1ED760]/40 shadow-[0_0_12px_rgba(30,215,96,0.30)]"
              : isRepeatSupported
              ? "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
              : "text-white/40"
          }`}
          aria-label={
            !isRepeatSupported
              ? "Boucle indisponible pour cette source"
              : `Répéter: ${
                  repeatMode === "track"
                    ? "Ce titre en boucle"
                    : repeatMode === "list"
                    ? "Toute la liste"
                    : "Désactivé"
                }`
          }
          title={
            !isRepeatSupported
              ? "Boucle non exposée par cette source"
              : `Répéter: ${
                  repeatMode === "track"
                    ? "Ce titre en boucle"
                    : repeatMode === "list"
                    ? "Toute la liste"
                    : "Désactivé"
                }`
          }
          whileHover={isRepeatSupported ? { scale: 1.08 } : undefined}
          whileTap={isRepeatSupported ? { scale: 0.88 } : undefined}
          onClick={isRepeatSupported ? onToggleRepeat : undefined}
        >
          <RepeatIcon mode={repeatMode} />
          {isRepeatSupported && isRepeatActive && (
            <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#1ED760] shadow-[0_0_4px_#1ED760]" />
          )}
        </motion.button>
      )}

      {/* Session-local sleep timer: dedicated pause, never a play/pause toggle. */}
      {hasSleepTimer && (
        <motion.button
          type="button"
          data-testid="sleep-timer-btn"
          disabled={!isPlaying && !sleepTimerActive}
          className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all ${
            sleepTimerActive
              ? "text-indigo-300 bg-indigo-500/20 border border-indigo-400/40"
              : "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
          } ${!isPlaying && !sleepTimerActive ? "opacity-35 cursor-not-allowed" : "cursor-pointer"}`}
          aria-label={
            sleepTimerActive
              ? `Minuteur de veille actif, ${formatSleepTimerRemaining(sleepTimerRemainingMs)} restantes`
              : "Minuteur de veille"
          }
          aria-pressed={sleepTimerActive}
          aria-expanded={showSleepTimer}
          title={
            !isPlaying && !sleepTimerActive
              ? "Lancez la lecture pour programmer une veille"
              : sleepTimerActive
              ? `Pause dans ${formatSleepTimerRemaining(sleepTimerRemainingMs)}`
              : "Mettre la musique en pause automatiquement"
          }
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          onClick={onToggleSleepTimerPanel}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
          {sleepTimerActive && (
            <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-indigo-300 shadow-[0_0_5px_#a5b4fc]" />
          )}
        </motion.button>
      )}
    </motion.div>
  );
}
