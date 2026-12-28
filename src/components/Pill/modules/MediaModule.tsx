import { motion, AnimatePresence } from "motion/react";
import { useState, useCallback, useEffect, useMemo } from "react";
import { platformApi } from "../../../lib/platform";
import type { MediaInfo, MediaTimeline, MediaPlaybackInfo, TrackItem } from "../../../hooks/useMediaSession";
import type { SpotifyRichState } from "../../../hooks/useSpotifyPlayer";
import { hexToRgba } from "../../../lib/albumAmbilight";
import { formatTime } from "./media/formatTime";
import { SeekBar } from "./media/SeekBar";
import { RepeatIcon, ShuffleIcon } from "./media/TransportIcons";
import { getSourceLabel, isSpotifyMediaSource } from "./media/getSourceLabel";
import { VolumeInlineControl } from "./media/VolumeInlineControl";
import {
  formatSleepTimerRemaining,
  SLEEP_TIMER_PRESETS_MINUTES,
  useSleepTimer,
} from "../../../hooks/useSleepTimer";

// Barrel public : ré-exporte les extraits feuilles depuis leur chemin historique
// ("./modules/MediaModule") afin de préserver tous les imports existants.
export { formatTime };
export { MediaIndicator, computeReactiveBarHeight } from "./media/MediaIndicator";

const NOOP_PAUSE = async () => {};

// =============================================================================
// Media Expanded View (Obsidian Island Now Playing)
// =============================================================================

interface MediaExpandedProps {
  media: (MediaInfo & { source_app?: string; app_name?: string; source_app_id?: string }) | null;
  recentSources?: string[];
  timeline?: MediaTimeline | null;
  playbackInfo?: MediaPlaybackInfo | null;
  nextTrack?: TrackItem | null;
  spotifyState?: SpotifyRichState | null;
  accentColor?: string;
  thumbnail?: string | null;
  vinylCover?: boolean;
  reducedMotion?: boolean;
  onPlayPause?: () => void;
  onPause?: () => Promise<void>;
  onNext?: () => void;
  onPrevious?: () => void;
  onToggleRepeat?: () => void;
  onToggleShuffle?: () => void;
  onSpotifyToggleLike?: (trackId: string) => void;
  onSpotifySkipQueue?: (steps: number) => void;
  onSpotifyOpenUri?: (url: string) => void;
  onOpenSpotifySettings?: () => void;
  onSeek?: (positionMs: number) => void;
}

export function MediaExpanded({
  media,
  recentSources,
  timeline,
  playbackInfo,
  nextTrack,
  spotifyState = null,
  accentColor = "#EB0028",
  thumbnail,
  vinylCover = true,
  reducedMotion = false,
  onPlayPause = () => {},
  onPause,
  onNext = () => {},
  onPrevious = () => {},
  onToggleRepeat,
  onToggleShuffle,
  onSpotifyToggleLike,
  onSpotifySkipQueue,
  onSpotifyOpenUri,
  onOpenSpotifySettings,
  onSeek,
}: MediaExpandedProps) {
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const sleepTimer = useSleepTimer({
    isPlaying: media?.isPlaying ?? false,
    onPause: onPause ?? NOOP_PAUSE,
  });
  const [hideSpotifyCta, setHideSpotifyCta] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem("obsidian_hide_spotify_link_cta") === "1" ||
        localStorage.getItem("pillar_hide_spotify_link_cta") === "1"
      );
    } catch {
      return false;
    }
  });

  const rawSourceApp = media?.source_app || media?.appName || media?.app_name;
  // AUMID brut exposé par le backend (source_app_id) : l'activation doit
  // utiliser l'identifiant complet, jamais le nom d'affichage dérivé — un nom
  // d'affichage dans shell:AppsFolder ne résout pas les apps Store/legacy GUID.
  const rawSourceAppId = media?.sourceAppId || media?.source_app_id || null;
  // Repli sur la source la plus récente si la session n'expose aucun identifiant.
  const activationTarget =
    rawSourceAppId || rawSourceApp || recentSources?.[0] || "Spotify";

  const sourceLabel = useMemo(() => {
    if (!media) return null;
    return getSourceLabel(rawSourceApp);
  }, [media, rawSourceApp]);

  useEffect(() => {
    if (!showSleepTimer && !showQueueDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (showSleepTimer) setShowSleepTimer(false);
        else if (showQueueDrawer) setShowQueueDrawer(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [showQueueDrawer, showSleepTimer]);

  const focusMediaApp = useCallback(() => {
    const fallback = rawSourceApp && rawSourceApp !== activationTarget ? rawSourceApp : null;
    void Promise.resolve(platformApi.activateAppByAumid(activationTarget)).catch(() => {
      // Compat : anciens payloads sans AUMID brut (ou AUMID en forme de chemin
      // refusé par la validation) retombent sur l'ancien comportement.
      if (fallback) {
        return Promise.resolve(platformApi.activateAppByAumid(fallback)).catch(() => {});
      }
    });
  }, [activationTarget, rawSourceApp]);

  const handleFocusMediaApp = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      focusMediaApp();
    },
    [focusMediaApp]
  );

  // La pochette est un div cliquable : on rend le focus média accessible au clavier.
  const handleFocusMediaAppKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      focusMediaApp();
    },
    [focusMediaApp]
  );

  // Spotify Web API data only applies when the displayed GSMTC session is Spotify.
  // A connected account must not replace Chrome/YouTube Music queue or transport state.
  const isSpotifyConnected =
    isSpotifyMediaSource(rawSourceApp) && Boolean(spotifyState?.connected);
  const spotifyQueue = isSpotifyConnected ? spotifyState?.queue ?? [] : [];
  const spotifyContext = isSpotifyConnected ? spotifyState?.context ?? null : null;

  const isShuffleActive =
    isSpotifyConnected && spotifyState?.shuffleState !== null && spotifyState?.shuffleState !== undefined
      ? spotifyState.shuffleState
      : Boolean(playbackInfo?.isShuffle);

  const repeatMode: "none" | "track" | "list" =
    isSpotifyConnected && spotifyState?.repeatState
      ? spotifyState.repeatState
      : playbackInfo?.repeatMode ?? "none";
  const isRepeatActive = repeatMode !== "none";
  const isShuffleSupported =
    (isSpotifyConnected && spotifyState?.shuffleState !== null && spotifyState?.shuffleState !== undefined) ||
    playbackInfo?.shuffleSupported === true;
  const isRepeatSupported =
    (isSpotifyConnected && Boolean(spotifyState?.repeatState)) ||
    playbackInfo?.repeatSupported === true;

  // N'afficher un prochain titre que si une file réelle ou une navigation
  // précédente en connaît un. L'album courant n'est pas une file d'attente.
  const firstQueued = spotifyQueue.length > 0 ? spotifyQueue[0] : null;
  const hasNextTrack = Boolean(firstQueued || nextTrack);
  const showSpotifyConnectCta =
    (!sourceLabel || sourceLabel === "Spotify") && !isSpotifyConnected && !hideSpotifyCta;
  const showNextCard = hasNextTrack || showSpotifyConnectCta;
  const nextCover = firstQueued?.thumbnail ?? nextTrack?.thumbnail ?? null;
  const nextTitle = firstQueued?.title ?? nextTrack?.title ?? "";
  const nextArtist = firstQueued?.artist ?? nextTrack?.artist ?? "";

  // Action unique de la carte « prochain son » : identique au clic et au clavier
  // (Entrée/Espace) — dépile la file Spotify si firstQueued, sinon onNext.
  const handleNextCardActivate = () => {
    if (firstQueued && onSpotifySkipQueue) {
      onSpotifySkipQueue(1);
    } else {
      onNext();
    }
  };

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
        {/* Cover en GRAND (66x66px) : Disque Vinyle rotatif ou Pochette arrondie + halo Ambilight */}
        <motion.div
          data-testid="focus-media-app-btn"
          title="Ouvrir l'application musicale"
          role="button"
          tabIndex={0}
          aria-label="Ouvrir l'application musicale"
          onClick={handleFocusMediaApp}
          onKeyDown={handleFocusMediaAppKeyDown}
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
              data-spinning={media.isPlaying && !reducedMotion ? "running" : "paused"}
              className={`relative w-[66px] h-[66px] rounded-full flex items-center justify-center shadow-[0_6px_18px_rgba(0,0,0,0.65)] ${
                reducedMotion ? "" : "obsidian-vinyl-spin"
              }`}
              style={{
                animationPlayState: media.isPlaying && !reducedMotion ? "running" : "paused",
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
                    alt={media.title || "Pochette"}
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
            </div>
          )}
        </motion.div>

        {/* Titre, Artiste, Playlist/J'aime Spotify & Contrôle Volume */}
        <div className="flex flex-col min-w-0 flex-1 justify-center">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span
              className="text-white font-semibold truncate text-[13.5px] tracking-tight leading-tight"
              title={media.title || undefined}
            >
              {media.title || "Titre inconnu"}
            </span>
            <div className="flex items-center gap-1 flex-shrink-0">
              {isSpotifyConnected && spotifyState?.currentTrackId && onSpotifyToggleLike && (
                <button
                  type="button"
                  data-testid="spotify-like-btn"
                  onClick={() => onSpotifyToggleLike(spotifyState.currentTrackId!)}
                  aria-label={spotifyState.isLiked ? "Retirer des Titres likés" : "Ajouter aux Titres likés"}
                  title={spotifyState.isLiked ? "Aimé sur Spotify" : "Ajouter aux Titres likés"}
                  className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    spotifyState.isLiked
                      ? "text-[#1ED760] bg-[#1ED760]/15 border border-[#1ED760]/40"
                      : "text-white/45 hover:text-white bg-white/[0.05] border border-white/[0.08]"
                  }`}
                >
                  <svg width="10" height="10" viewBox="0 0 24 24" fill={spotifyState.isLiked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.3">
                    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                  </svg>
                </button>
              )}
              {spotifyContext ? (
                <button
                  type="button"
                  data-testid="spotify-context-pill"
                  onClick={() => {
                    const target = spotifyContext.externalUrl || spotifyContext.uri;
                    if (target && onSpotifyOpenUri) onSpotifyOpenUri(target);
                  }}
                  title={
                    spotifyState?.deviceName
                      ? `${spotifyContext.name} • Appareil: ${spotifyState.deviceName}`
                      : spotifyContext.name
                  }
                  className="max-w-[116px] inline-flex items-center gap-1 text-[9.5px] font-medium text-[#1ED760] px-1.5 py-0.5 rounded-full bg-[#1ED760]/15 hover:bg-[#1ED760]/25 border border-[#1ED760]/35 truncate cursor-pointer transition-colors"
                >
                  <span className="truncate">{spotifyContext.name}</span>
                </button>
              ) : sourceLabel ? (
                <button
                  type="button"
                  onClick={handleFocusMediaApp}
                  title={`Ouvrir ${sourceLabel}`}
                  className="text-[9.5px] font-medium text-white/45 hover:text-white/75 px-1.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-colors cursor-pointer"
                >
                  {sourceLabel}
                </button>
              ) : null}
            </div>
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
          <SeekBar timeline={timeline} isPlaying={media.isPlaying} onSeek={onSeek} />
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
        {onPause && (
          <motion.button
            type="button"
            data-testid="sleep-timer-btn"
            disabled={!media.isPlaying && !sleepTimer.isActive}
            className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all ${
              sleepTimer.isActive
                ? "text-indigo-300 bg-indigo-500/20 border border-indigo-400/40"
                : "text-white/40 hover:text-white/85 hover:bg-white/[0.08]"
            } ${!media.isPlaying && !sleepTimer.isActive ? "opacity-35 cursor-not-allowed" : "cursor-pointer"}`}
            aria-label={
              sleepTimer.isActive
                ? `Minuteur de veille actif, ${formatSleepTimerRemaining(sleepTimer.remainingMs)} restantes`
                : "Minuteur de veille"
            }
            aria-pressed={sleepTimer.isActive}
            aria-expanded={showSleepTimer}
            title={
              !media.isPlaying && !sleepTimer.isActive
                ? "Lancez la lecture pour programmer une veille"
                : sleepTimer.isActive
                ? `Pause dans ${formatSleepTimerRemaining(sleepTimer.remainingMs)}`
                : "Mettre la musique en pause automatiquement"
            }
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => setShowSleepTimer((visible) => !visible)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
            {sleepTimer.isActive && (
              <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-indigo-300 shadow-[0_0_5px_#a5b4fc]" />
            )}
          </motion.button>
        )}
      </motion.div>

      {/* Row 4: vrai prochain titre, ou simple CTA Spotify sans faux prochain son */}
      {showNextCard && (
        <motion.div
          data-testid={hasNextTrack ? "next-track-card" : "spotify-connect-card"}
          onClick={hasNextTrack ? handleNextCardActivate : undefined}
          role={hasNextTrack ? "button" : undefined}
          tabIndex={hasNextTrack ? 0 : undefined}
          onKeyDown={hasNextTrack ? (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleNextCardActivate();
            }
          } : undefined}
          title={hasNextTrack ? "Cliquer pour lancer le morceau suivant" : undefined}
          className={`group flex items-center ${hasNextTrack ? "justify-between" : "justify-end"} gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.07] transition-all ${hasNextTrack ? "hover:bg-white/[0.09] active:bg-white/[0.13] hover:border-white/[0.14] cursor-pointer" : "cursor-default"}`}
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
                {firstQueued ? "À suivre • Spotify" : "À suivre"}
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
          {spotifyQueue.length > 1 ? (
            <button
              type="button"
              data-testid="spotify-queue-toggle-btn"
              onClick={(e) => {
                e.stopPropagation();
                setShowQueueDrawer((v) => !v);
              }}
              className="px-1.5 py-0.5 rounded-md bg-[#1ED760]/15 hover:bg-[#1ED760]/25 border border-[#1ED760]/35 text-[9.5px] font-medium text-[#1ED760] transition-colors cursor-pointer"
            >
              {showQueueDrawer ? "Fermer" : `File (${spotifyQueue.length})`}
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
                  try {
                    localStorage.setItem("obsidian_hide_spotify_link_cta", "1");
                  } catch {}
                  setHideSpotifyCta(true);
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
      )}

      {/* Sleep timer overlay: kept inside the existing expanded geometry. */}
      <AnimatePresence>
        {showSleepTimer && (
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
                onClick={() => setShowSleepTimer(false)}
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
                  disabled={!media.isPlaying}
                  onClick={() => sleepTimer.start(minutes)}
                  className="py-1.5 rounded-lg bg-white/[0.06] hover:bg-indigo-500/20 border border-white/[0.09] hover:border-indigo-400/40 text-[10.5px] font-medium text-white/75 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {minutes} min
                </button>
              ))}
            </div>

            {sleepTimer.isActive && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-500/10 border border-indigo-400/20 px-2.5 py-2">
                <span data-testid="sleep-timer-status" role="status" className="text-[11px] text-indigo-200 tabular-nums">
                  Pause dans {formatSleepTimerRemaining(sleepTimer.remainingMs)}
                </span>
                <button
                  type="button"
                  data-testid="sleep-timer-cancel"
                  onClick={sleepTimer.cancel}
                  className="text-[10px] text-white/60 hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            )}

            {sleepTimer.error && (
              <div role="alert" className="rounded-lg bg-rose-500/10 border border-rose-400/25 px-2.5 py-2 text-[10px] text-rose-200">
                {sleepTimer.error}
              </div>
            )}

            <span className="mt-auto text-[9px] text-white/35">
              Valable tant que Obsidian Island reste ouvert. La fermeture de l'application annule le minuteur.
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drawer overlay File d'attente Spotify */}
      <AnimatePresence>
        {showQueueDrawer && spotifyQueue.length > 0 && (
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
                  File d'attente Spotify{spotifyContext ? ` • ${spotifyContext.name}` : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowQueueDrawer(false)}
                className="px-1.5 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.16] text-[10px] text-white/75 hover:text-white cursor-pointer"
              >
                Fermer
              </button>
            </div>
            <div className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex flex-col gap-1">
              {spotifyQueue.map((item, idx) => (
                <button
                  key={`${item.id || item.uri}-${idx}`}
                  type="button"
                  data-testid={`spotify-queue-item-${idx}`}
                  onClick={() => {
                    if (onSpotifySkipQueue) {
                      onSpotifySkipQueue(idx + 1);
                    }
                    setShowQueueDrawer(false);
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
    </div>
  );
}

export const MediaModule = MediaExpanded;
export default MediaExpanded;
