import { motion, AnimatePresence } from "motion/react";
import type { SpotifyContextInfo, SpotifyQueueTrack } from "../../../../hooks/useSpotifyPlayer";
import {
  formatSleepTimerRemaining,
  SLEEP_TIMER_PRESETS_MINUTES,
} from "../../../../hooks/useSleepTimer";
import { formatTime } from "./formatTime";

export interface SleepTimerOverlayProps {
  visible: boolean;
  isPlaying: boolean;
  isActive: boolean;
  remainingMs: number;
  error: string | null;
  reducedMotion: boolean;
  onStart: (minutes: number) => void;
  onCancel: () => void;
  onClose: () => void;
}

export function SleepTimerOverlay({
  visible,
  isPlaying,
  isActive,
  remainingMs,
  error,
  reducedMotion,
  onStart,
  onCancel,
  onClose,
}: SleepTimerOverlayProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          data-testid="sleep-timer-panel"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: reducedMotion ? 0.05 : 0.16 }}
          className="absolute inset-0 z-30 rounded-2xl bg-[#0b0b11]/95 backdrop-blur-xl border border-white/[0.12] p-3 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-white">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-300">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
              Minuteur de veille
            </div>
            <button
              type="button"
              aria-label="Fermer le minuteur de veille"
              onClick={onClose}
              className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.16] text-[10px] text-white/75 hover:text-white cursor-pointer"
            >
              Fermer
            </button>
          </div>

          <span className="text-[10.5px] text-white/50">
            Mettre la lecture en pause automatiquement, sans jamais la relancer.
          </span>

          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Durée du minuteur">
            {SLEEP_TIMER_PRESETS_MINUTES.map((minutes) => (
              <button
                key={minutes}
                type="button"
                data-testid={`sleep-preset-${minutes}`}
                disabled={!isPlaying}
                onClick={() => onStart(minutes)}
                className="py-1.5 rounded-lg bg-white/[0.06] hover:bg-indigo-500/20 border border-white/[0.09] hover:border-indigo-400/40 text-[10.5px] font-medium text-white/75 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                {minutes} min
              </button>
            ))}
          </div>

          {isActive && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-500/10 border border-indigo-400/20 px-2.5 py-2">
              <span data-testid="sleep-timer-status" role="status" className="text-[11px] text-indigo-200 tabular-nums">
                Pause dans {formatSleepTimerRemaining(remainingMs)}
              </span>
              <button
                type="button"
                data-testid="sleep-timer-cancel"
                onClick={onCancel}
                className="text-[10px] text-white/60 hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Annuler
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg bg-rose-500/10 border border-rose-400/25 px-2.5 py-2 text-[10px] text-rose-200">
              {error}
            </div>
          )}

          <span className="mt-auto text-[9px] text-white/35">
            Valable tant que Obsidian Island reste ouvert. La fermeture de l'application annule le minuteur.
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export interface SpotifyQueueDrawerProps {
  visible: boolean;
  queue: SpotifyQueueTrack[];
  context: SpotifyContextInfo | null;
  onSelectTrack: (steps: number) => void;
  onClose: () => void;
}

export function SpotifyQueueDrawer({
  visible,
  queue,
  context,
  onSelectTrack,
  onClose,
}: SpotifyQueueDrawerProps) {
  return (
    <AnimatePresence>
      {visible && queue.length > 0 && (
        <motion.div
          data-testid="spotify-queue-drawer"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.16 }}
          className="absolute inset-0 z-20 rounded-2xl bg-[#0b0b11]/95 backdrop-blur-xl border border-white/[0.12] p-2.5 flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between pb-1 border-b border-white/[0.08]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1ED760]" />
              <span className="text-[11px] font-semibold text-white truncate">
                File d'attente Spotify{context ? ` • ${context.name}` : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-1.5 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.16] text-[10px] text-white/75 hover:text-white cursor-pointer"
            >
              Fermer
            </button>
          </div>
          <div className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex flex-col gap-1">
            {queue.map((item, idx) => (
              <button
                key={`${item.id || item.uri}-${idx}`}
                type="button"
                data-testid={`spotify-queue-item-${idx}`}
                onClick={() => {
                  onSelectTrack(idx + 1);
                  onClose();
                }}
                className="flex items-center gap-2 p-1 rounded-lg bg-white/[0.03] hover:bg-white/[0.1] border border-transparent hover:border-white/[0.1] text-left transition-colors cursor-pointer"
              >
                <span className="text-[10px] font-medium text-white/35 tabular-nums w-3.5 text-center">
                  {idx + 1}
                </span>
                <div className="w-6 h-6 rounded overflow-hidden bg-white/[0.07] flex-shrink-0">
                  {item.thumbnail ? (
                    <img src={item.thumbnail} alt={item.title} className="w-full h-full object-cover" draggable={false} />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-white/90 truncate">{item.title}</div>
                  <div className="text-[9.5px] text-white/50 truncate">{item.artist}</div>
                </div>
                <span className="text-[9.5px] text-white/40 tabular-nums flex-shrink-0">
                  {formatTime(item.durationMs)}
                </span>
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
