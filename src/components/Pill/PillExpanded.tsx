import { useCallback, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { motion, AnimatePresence, useIsPresent } from "motion/react";
import { MediaExpanded } from "./modules/MediaModule";
import { isSpotifyMediaSource } from "./modules/media/getSourceLabel";
import { NotificationsList } from "./modules/NotificationModule";
import { createMicroInteractions, getPillDurations } from "./animations";
import { createFocusTrap } from "../../utils/focusTrap";
import { useSpotifyPlayer } from "../../hooks/useSpotifyPlayer";
import { tauriInvoke } from "../../lib/tauri";
import type {
  MediaInfo,
  MediaPlaybackInfo,
  MediaTimeline,
  TrackItem,
} from "../../hooks/useMediaSession";
import type { SystemNotification } from "../../hooks/useNotifications";

export type ExpandedTab = "media" | "notifications";

const TabIconMedia = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
  </svg>
);

const TabIconNotifs = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

const TabIconSettings = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const EXPANDED_TABS: Array<{
  id: ExpandedTab;
  label: string;
  icon: ReactNode;
  ariaLabel: string;
  hasBadge?: boolean;
}> = [
  { id: "media", label: "Musique", icon: <TabIconMedia />, ariaLabel: "Contrôles média" },
  { id: "notifications", label: "Notifs", icon: <TabIconNotifs />, ariaLabel: "Notifications", hasBadge: true },
];

export interface PillExpandedProps {
  activeTab: ExpandedTab;
  onTabChange: (tab: ExpandedTab) => void;
  onClose: () => void;
  mediaSession: {
    media: MediaInfo | null;
    recentSources: string[];
    timeline: MediaTimeline | null;
    playbackInfo: MediaPlaybackInfo | null;
    nextTrack: TrackItem | null;
    playPause: () => void;
    pause?: () => Promise<void>;
    next: () => void;
    previous: () => void;
    toggleRepeat?: () => void;
    toggleShuffle?: () => void;
    seekTo?: (ms: number) => void;
  };
  accentColor?: string;
  thumbnail?: string | null;
  notifications: SystemNotification[];
  hasNotificationAccess: boolean;
  onDismissNotification: (id: number) => void;
  onActivateNotification: (id: number) => void;
  onClearAllNotifications: () => void;
  time: string;
  dateStr: string;
  vinylCover?: boolean;
  reducedMotion?: boolean;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onDragStart?: (e: React.PointerEvent) => void;
  onOpenSettingsWindow?: () => void;
  /** Compact left-side animal card displayed alongside Musique/Notifications. */
  petSidebar?: ReactNode;
  /** Handlers de geste swipe à brancher sur la zone de contenu (data-swipe-zone). */
  swipeHandlers?: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: (e: React.PointerEvent) => void;
  };
}

export function PillExpanded({
  activeTab,
  onTabChange,
  onClose,
  mediaSession,
  accentColor = "#EC4899",
  thumbnail = null,
  notifications,
  hasNotificationAccess,
  onDismissNotification,
  onActivateNotification,
  onClearAllNotifications,
  time,
  dateStr,
  vinylCover = true,
  reducedMotion = false,
  restoreFocusRef,
  onDragStart,
  onOpenSettingsWindow,
  petSidebar,
  swipeHandlers,
}: PillExpandedProps) {
  const expandedContentRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<ExpandedTab, HTMLButtonElement | null>>>({});
  const selectTab = useCallback((tab: ExpandedTab, moveFocus = false) => {
    onTabChange(tab);
    if (moveFocus) tabRefs.current[tab]?.focus();
  }, [onTabChange]);
  const isPresent = useIsPresent();
  const interactions = useMemo(() => createMicroInteractions(reducedMotion), [reducedMotion]);
  const durations = useMemo(() => getPillDurations(reducedMotion), [reducedMotion]);
  const panelTransitionDuration = reducedMotion ? 0.08 : durations.fast;
  const spotifyTrackKey = `${mediaSession.media?.title ?? ""}|${mediaSession.media?.artist ?? ""}`;
  const spotify = useSpotifyPlayer({
    enabled: true,
    isExpanded: activeTab === "media",
    trackKey: spotifyTrackKey,
  });
  const useSpotifyWebControls =
    isSpotifyMediaSource(mediaSession.media?.appName) && spotify.state.connected;

  const handleOpenSettingsWindow = () => {
    if (onOpenSettingsWindow) {
      onOpenSettingsWindow();
      return;
    }
    void tauriInvoke("dispatch_workflow_action", {
      actionId: "open_settings_window",
    }).catch(() => {});
    onClose();
  };

  useEffect(() => {
    if (!expandedContentRef.current) return;
    return createFocusTrap({
      container: expandedContentRef.current,
      restoreFocus: restoreFocusRef?.current ?? undefined,
      initialFocus: true,
    });
  }, [restoreFocusRef]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Un contrôle interne (ex. SeekBar) a déjà traité l'événement.
      if (e.defaultPrevented) return;

      if (e.key === "Escape") {
        onClose();
        return;
      }

      const target = e.target as HTMLElement | null;
      // Ne pas voler les touches des champs de saisie ni des sliders (SeekBar…).
      const isInteractiveTarget = !!target?.closest(
        "input, textarea, select, [contenteditable], [role='slider']"
      );
      if (isInteractiveTarget) return;

      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const tabIds = EXPANDED_TABS.map((t) => t.id);
        const currentIndex = tabIds.indexOf(activeTab);
        const nextIndex =
          e.key === "ArrowLeft"
            ? currentIndex > 0
              ? currentIndex - 1
              : tabIds.length - 1
            : currentIndex < tabIds.length - 1
            ? currentIndex + 1
            : 0;
        selectTab(tabIds[nextIndex], true);
        return;
      }

      if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const tabIds = EXPANDED_TABS.map((t) => t.id);
        selectTab(e.key === "Home" ? tabIds[0] : tabIds[tabIds.length - 1], true);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, onClose, selectTab]);

  // Désambiguïsation swipe / drag de fenêtre : seul le contenu étendu
  // (data-swipe-zone) alimente le geste de swipe ; la top bar conserve le drag.
  // On ignore les presses initiées sur un contrôle interactif (bouton, slider,
  // carte cliquable…) pour ne pas déclencher de swipe pendant leurs manipulations.
  const handleSwipeZonePointerDown = (e: React.PointerEvent) => {
    if (!swipeHandlers) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        "button, a, input, select, textarea, [role='slider'], [role='button'], [data-no-swipe]"
      )
    ) {
      return;
    }
    swipeHandlers.onPointerDown(e);
  };

  return (
    <motion.div
      ref={expandedContentRef}
      key="expanded-pill-content"
      className={`sakura-light-panel absolute inset-0 flex flex-row gap-2.5 px-3 pt-2 pb-2 ${isPresent ? "" : "pointer-events-none"}`}
      role="region"
      aria-label="Sakura Island expanded content"
      onClick={(e) => {
        if (isPresent) e.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (isPresent) e.stopPropagation();
      }}
      style={{ transformOrigin: "top center", pointerEvents: isPresent ? "auto" : "none" }}
      initial={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scaleY: 0.75, scaleX: 0.9, y: -16, filter: "blur(8px)" }
      }
      animate={
        reducedMotion
          ? { opacity: 1 }
          : {
              opacity: 1,
              scaleY: 1,
              scaleX: 1,
              y: 0,
              filter: "blur(0px)",
              transition: {
                type: "spring",
                stiffness: 220,
                damping: 20,
                mass: 0.9,
                delay: 0.05,
              },
            }
      }
      exit={
        reducedMotion
          ? { opacity: 0 }
          : {
              opacity: 0,
              scaleY: 0.8,
              scaleX: 0.92,
              y: -12,
              filter: "blur(8px)",
              transition: {
                duration: 0.2,
                ease: [0.32, 0.72, 0, 1],
              },
            }
      }
    >
      {/* Optional Left Companion Mini-Window ("fenêtre animal à gauche petit") */}
      {petSidebar}

      {/* Right App Column: Drag Handle + Tabs + Media/Notifications */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Sleek Sakura Island Top Drag Handle */}
      <div
        className="group w-full flex items-center justify-center -mt-1 pt-1 pb-1.5 cursor-default select-none"
        onPointerDown={onDragStart}
        title="Glisser pour déplacer l'encoche de gauche à droite"
      >
        <div className="w-10 h-1 rounded-full bg-pink-300/70 group-hover:bg-pink-400 transition-colors" />
      </div>

      {/* Sleek Sakura Island Top Bar */}
      <div
        className="flex items-center justify-between gap-1.5 mb-2 flex-shrink-0 w-full min-w-0"
        onPointerDown={(e) => {
          if (!(e.target as HTMLElement).closest("button, [role='tab'], input, a")) {
            onDragStart?.(e);
          }
        }}
      >
        <div
          className="inline-flex items-center p-0.5 rounded-full flex-shrink-0 bg-pink-100/80 border border-pink-200/80"
          role="tablist"
          aria-label="Modules de l'Island"
        >
          {EXPANDED_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(node) => { tabRefs.current[tab.id] = node; }}
                id={`tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                aria-label={
                  tab.id === "notifications" && notifications.length > 0
                    ? `Notifications (${notifications.length} non lues)`
                    : tab.ariaLabel
                }
                tabIndex={isSelected ? 0 : -1}
                className={`relative px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors flex items-center gap-1 select-none whitespace-nowrap cursor-pointer ${
                  isSelected ? "text-white font-semibold" : "text-white/55 hover:text-white/85"
                }`}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectTab(tab.id, true);
                  }
                }}
              >
                {isSelected && (
                  <motion.div
                    layoutId="island-tab-indicator"
                    className="absolute inset-0 rounded-full"
                    style={{
                      background: "rgba(255, 255, 255, 0.14)",
                      border: "1px solid rgba(255, 255, 255, 0.16)",
                    }}
                    transition={{ type: "spring", stiffness: 480, damping: 34 }}
                  />
                )}
                <span className="relative z-10 flex-shrink-0" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="relative z-10">{tab.label}</span>
                {tab.hasBadge && notifications.length > 0 && (
                  <span
                    className="relative z-10 ml-0.5 px-1 min-w-[15px] h-[14px] bg-white/20 rounded-full text-[9.5px] text-white font-semibold flex items-center justify-center tabular-nums"
                    aria-label={`${notifications.length} notifications`}
                  >
                    {notifications.length > 99 ? "99+" : notifications.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right side: Contextual Action + Close Button */}
        <div className="flex items-center justify-end gap-1.5 min-w-0 flex-shrink-0">
          {activeTab === "notifications" && notifications.length > 0 ? (
            <motion.button
              type="button"
              className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-white/[0.08] text-white/75 hover:text-white hover:bg-white/[0.15] border border-white/[0.08] transition-colors select-none whitespace-nowrap cursor-pointer"
              onClick={onClearAllNotifications}
              {...interactions.button}
            >
              Effacer
            </motion.button>
          ) : (
            <span
              className="text-white/45 text-[11px] font-medium tabular-nums truncate select-none"
              title={`${dateStr} • ${time}`}
            >
              {time}
            </span>
          )}

          {/* Open Settings Window button */}
          <motion.button
            type="button"
            data-testid="pill-open-settings-btn"
            className="w-6 h-6 flex-shrink-0 rounded-full bg-white/[0.08] hover:bg-white/[0.18] active:scale-95 border border-white/[0.11] flex items-center justify-center text-white/65 hover:text-white transition-colors cursor-pointer select-none"
            aria-label="Ouvrir les réglages"
            title="Réglages (nouvelle fenêtre)"
            onClick={handleOpenSettingsWindow}
            {...interactions.button}
          >
            <TabIconSettings />
          </motion.button>

          {/* Close / Collapse button */}
          <motion.button
            type="button"
            className="w-6 h-6 flex-shrink-0 rounded-full bg-white/[0.08] hover:bg-white/[0.18] active:scale-95 border border-white/[0.11] flex items-center justify-center text-white/65 hover:text-white transition-colors cursor-pointer select-none"
            aria-label="Fermer l'Island"
            title="Fermer (Échap)"
            onClick={onClose}
            {...interactions.button}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </motion.button>
        </div>
      </div>

      {/* Main tab panel area — zone dédiée au swipe horizontal (changement d'onglet) */}
      <div
        className="flex-1 flex flex-col min-h-0 overflow-hidden w-full"
        data-swipe-zone="true"
        onPointerDown={handleSwipeZonePointerDown}
        onPointerMove={swipeHandlers?.onPointerMove}
        onPointerUp={swipeHandlers?.onPointerUp}
        onPointerCancel={swipeHandlers?.onPointerCancel}
      >
        <AnimatePresence mode="wait">
          {activeTab === "media" && (
            <motion.div
              key="media"
              id="panel-media"
              role="tabpanel"
              aria-labelledby="tab-media"
              className="flex flex-col flex-1 min-h-0 overflow-hidden"
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: panelTransitionDuration }}
            >
              <MediaExpanded
                media={mediaSession.media}
                recentSources={mediaSession.recentSources}
                timeline={mediaSession.timeline}
                playbackInfo={mediaSession.playbackInfo}
                nextTrack={mediaSession.nextTrack}
                spotifyState={spotify.state}
                accentColor={accentColor}
                thumbnail={thumbnail}
                vinylCover={vinylCover}
                reducedMotion={reducedMotion}
                onPlayPause={mediaSession.playPause}
                onPause={mediaSession.pause}
                onNext={mediaSession.next}
                onPrevious={mediaSession.previous}
                onToggleRepeat={
                  useSpotifyWebControls ? spotify.cycleRepeat : mediaSession.toggleRepeat
                }
                onToggleShuffle={
                  useSpotifyWebControls ? spotify.toggleShuffle : mediaSession.toggleShuffle
                }
                onSpotifyToggleLike={spotify.toggleLike}
                onSpotifySkipQueue={spotify.skipQueueSteps}
                onSpotifyOpenUri={spotify.openUri}
                onOpenSpotifySettings={onClose}
                onSeek={mediaSession.seekTo}
              />
            </motion.div>
          )}

          {activeTab === "notifications" && (
            <motion.div
              key="notifications"
              id="panel-notifications"
              role="tabpanel"
              aria-labelledby="tab-notifications"
              className="flex flex-col flex-1 min-h-0 overflow-hidden"
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 14 }}
              transition={{ duration: panelTransitionDuration }}
            >
              <NotificationsList
                notifications={notifications}
                hasAccess={hasNotificationAccess}
                onDismiss={onDismissNotification}
                onActivate={onActivateNotification}
                reducedMotion={reducedMotion}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </div>
    </motion.div>
  );
}
