import { motion } from "motion/react";
import { platformApi } from "../../../../lib/platform";

export interface NextTrackCardProps {
  hasNextTrack: boolean;
  isFromSpotifyQueue: boolean;
  nextCover: string | null;
  nextTitle: string;
  nextArtist: string;
  spotifyQueueLength: number;
  showQueueDrawer: boolean;
  showSpotifyConnectCta: boolean;
  onActivateNextTrack: () => void;
  onToggleQueueDrawer: () => void;
  onOpenSpotifySettings?: () => void;
  onDismissSpotifyCta: () => void;
}

export function NextTrackCard({
  hasNextTrack,
  isFromSpotifyQueue,
  nextCover,
  nextTitle,
  nextArtist,
  spotifyQueueLength,
  showQueueDrawer,
  showSpotifyConnectCta,
  onActivateNextTrack,
  onToggleQueueDrawer,
  onOpenSpotifySettings,
  onDismissSpotifyCta,
}: NextTrackCardProps) {
  return (
    <motion.div
      data-testid={hasNextTrack ? "next-track-card" : "spotify-connect-card"}
      onClick={hasNextTrack ? onActivateNextTrack : undefined}
      role={hasNextTrack ? "button" : undefined}
      tabIndex={hasNextTrack ? 0 : undefined}
      onKeyDown={
        hasNextTrack
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onActivateNextTrack();
              }
            }
          : undefined
      }
      title={hasNextTrack ? "Cliquer pour lancer le morceau suivant" : undefined}
      className={`group flex items-center ${hasNextTrack ? "justify-between" : "justify-end"} gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] transition-all ${
        hasNextTrack
          ? "hover:bg-white/[0.09] active:bg-white/[0.13] hover:border-white/[0.14] cursor-pointer"
          : "cursor-default"
      }`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: 0.11, ease: "easeOut" }}
      whileHover={hasNextTrack ? { scale: 1.01 } : undefined}
      whileTap={hasNextTrack ? { scale: 0.98 } : undefined}
    >
      {hasNextTrack && (
        <div className="flex items-center gap-2 min-w-0 flex-1">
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
                {isFromSpotifyQueue ? "À suivre • Spotify" : "À suivre"}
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
      )}

      {/* Actions droite : file d'attente complète OU lien Spotify API */}
      <div className="flex items-center gap-1.5 flex-shrink-0">
        {spotifyQueueLength > 1 ? (
          <button
            type="button"
            data-testid="spotify-queue-toggle-btn"
            onClick={(e) => {
              e.stopPropagation();
              onToggleQueueDrawer();
            }}
            className="px-1.5 py-0.5 rounded-md bg-[#1ED760]/15 hover:bg-[#1ED760]/25 border border-[#1ED760]/35 text-[9.5px] font-medium text-[#1ED760] transition-colors cursor-pointer"
          >
            {showQueueDrawer ? "Fermer" : `File (${spotifyQueueLength})`}
          </button>
        ) : showSpotifyConnectCta ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="spotify-connect-cta-btn"
              onClick={(e) => {
                e.stopPropagation();
                void Promise.resolve(platformApi.openSettingsWindow("media")).catch(() => {});
                onOpenSpotifySettings?.();
              }}
              className="px-1.5 py-0.5 rounded-md bg-[#1ED760]/15 hover:bg-[#1ED760]/25 border border-[#1ED760]/35 text-[9.5px] font-medium text-[#1ED760] transition-colors cursor-pointer"
            >
              Lier API →
            </button>
            <button
              type="button"
              data-testid="dismiss-spotify-cta"
              title="Masquer ce bouton"
              aria-label="Masquer ce bouton"
              onClick={(e) => {
                e.stopPropagation();
                onDismissSpotifyCta();
              }}
              className="w-4 h-4 rounded-md bg-white/[0.05] hover:bg-white/[0.14] border border-white/[0.08] text-[9px] text-white/45 hover:text-white/85 flex items-center justify-center transition-colors cursor-pointer"
            >
              ✕
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 text-white/40 group-hover:text-white transition-colors pr-1">
            <span className="text-[10px] font-medium">Passer</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
              <path d="M5 18l9.2-6L5 6v12zm10.8-12v12H18V6h-2.2z" />
            </svg>
          </div>
        )}
      </div>
    </motion.div>
  );
}
