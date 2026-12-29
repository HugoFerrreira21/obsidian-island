import { motion } from "motion/react";
import { useState, useCallback, useEffect, useMemo } from "react";
import { platformApi } from "../../../lib/platform";
import type { MediaInfo, MediaTimeline, MediaPlaybackInfo, TrackItem } from "../../../hooks/useMediaSession";
import type { SpotifyRichState } from "../../../hooks/useSpotifyPlayer";
import { formatTime } from "./media/formatTime";
import { SeekBar } from "./media/SeekBar";
import { getSourceLabel, isSpotifyMediaSource } from "./media/getSourceLabel";
import { VolumeInlineControl } from "./media/VolumeInlineControl";
import { MediaCoverArt } from "./media/MediaCoverArt";
import { MediaTransportControls } from "./media/MediaTransportControls";
import { NextTrackCard } from "./media/NextTrackCard";
import { SleepTimerOverlay, SpotifyQueueDrawer } from "./media/MediaOverlays";
import { useSleepTimer } from "../../../hooks/useSleepTimer";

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

  const handleDismissSpotifyCta = useCallback(() => {
    try {
      localStorage.setItem("obsidian_hide_spotify_link_cta", "1");
    } catch {}
    setHideSpotifyCta(true);
  }, []);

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
        <MediaCoverArt
          title={media.title}
          thumbnail={thumbnail}
          accentColor={accentColor}
          vinylCover={vinylCover}
          isPlaying={media.isPlaying}
          reducedMotion={reducedMotion}
          onFocusApp={handleFocusMediaApp}
          onFocusAppKeyDown={handleFocusMediaAppKeyDown}
        />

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
      <MediaTransportControls
        isPlaying={media.isPlaying}
        isShuffleSupported={isShuffleSupported}
        isShuffleActive={isShuffleActive}
        isRepeatSupported={isRepeatSupported}
        repeatMode={repeatMode}
        isRepeatActive={isRepeatActive}
        hasSleepTimer={Boolean(onPause)}
        sleepTimerActive={sleepTimer.isActive}
        sleepTimerRemainingMs={sleepTimer.remainingMs}
        showSleepTimer={showSleepTimer}
        onPlayPause={onPlayPause}
        onNext={onNext}
        onPrevious={onPrevious}
        onToggleShuffle={onToggleShuffle}
        onToggleRepeat={onToggleRepeat}
        onToggleSleepTimerPanel={() => setShowSleepTimer((visible) => !visible)}
      />

      {/* Row 4: vrai prochain titre, ou simple CTA Spotify sans faux prochain son */}
      {showNextCard && (
        <NextTrackCard
          hasNextTrack={hasNextTrack}
          isFromSpotifyQueue={Boolean(firstQueued)}
          nextCover={nextCover}
          nextTitle={nextTitle}
          nextArtist={nextArtist}
          spotifyQueueLength={spotifyQueue.length}
          showQueueDrawer={showQueueDrawer}
          showSpotifyConnectCta={showSpotifyConnectCta}
          onActivateNextTrack={handleNextCardActivate}
          onToggleQueueDrawer={() => setShowQueueDrawer((v) => !v)}
          onOpenSpotifySettings={onOpenSpotifySettings}
          onDismissSpotifyCta={handleDismissSpotifyCta}
        />
      )}

      {/* Sleep timer overlay: kept inside the existing expanded geometry. */}
      <SleepTimerOverlay
        visible={showSleepTimer}
        isPlaying={media.isPlaying}
        isActive={sleepTimer.isActive}
        remainingMs={sleepTimer.remainingMs}
        error={sleepTimer.error}
        reducedMotion={reducedMotion}
        onStart={sleepTimer.start}
        onCancel={sleepTimer.cancel}
        onClose={() => setShowSleepTimer(false)}
      />

      {/* Drawer overlay File d'attente Spotify */}
      <SpotifyQueueDrawer
        visible={showQueueDrawer}
        queue={spotifyQueue}
        context={spotifyContext}
        onSelectTrack={(steps) => {
          if (onSpotifySkipQueue) {
            onSpotifySkipQueue(steps);
          }
        }}
        onClose={() => setShowQueueDrawer(false)}
      />
    </div>
  );
}

export const MediaModule = MediaExpanded;
export default MediaExpanded;
