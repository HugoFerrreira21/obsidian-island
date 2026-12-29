import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { usePillState } from "../../hooks/usePillState";
import { useMediaSession } from "../../hooks/useMediaSession";
import { usePauseOtherSessions } from "../../hooks/usePauseOtherSessions";
import { useNotifications } from "../../hooks/useNotifications";
import { useSettings } from "../../hooks/useSettings";
import { useScreenReader, ScreenReaderLiveRegions } from "../../hooks/useScreenReader";
import { useDesktopGestures } from "../../hooks/useDesktopGestures";
import { useWorkflowEvents } from "../../hooks/useWorkflowEvents";
import { useFullscreenDetection } from "../../hooks/useFullscreenDetection";
import { useLiveActivities } from "../../hooks/useLiveActivities";
import { hexToRgba } from "../../lib/albumAmbilight";
import { platformApi } from "../../lib/platform";
import { playMorphSound } from "../../lib/sound";
import { isTauriAvailable, tauriInvoke } from "../../lib/tauri";
import { createPillThemeTokens, useReducedMotionPreference } from "./themeTokens";
import {
  sanitizeAnimationSpeed,
  scaleDuration,
  scaleSpringForSpeed,
  springConfig,
} from "./animations";
import { NotificationToast } from "./modules/NotificationModule";
import { VolumeHudToast } from "./modules/VolumeHudToast";
import { BluetoothToast } from "./modules/BluetoothToast";
import { PillCollapsed } from "./PillCollapsed";
import { PillExpanded, type ExpandedTab } from "./PillExpanded";
import { useWindowSync, type HitTestShape } from "./hooks/useWindowSync";
import { usePillDrag } from "./hooks/usePillDrag";
import { formatClockDate, formatClockTime, formatShortClockDate } from "../../utils/clock";
import { createLogger } from "../../lib/logger";

const logger = createLogger("Pill");

export type { HitTestShape };
const EXP_TABS: ExpandedTab[] = ["media", "notifications"];
const AUTO_PEEK_DELAY_MS = 2500;
const MASCOT_NAP_DELAY_MS = 180_000;

export function Pill() {
  const { isBooting, isHovering, isExpanded, handleMouseEnter, handleMouseLeave, handleClickOutside, expand: expandPill, collapse: collapsePill, toggle: togglePill, completeBootAnimation } = usePillState();
  const { announce, politeAnnouncement, assertiveAnnouncement } = useScreenReader({ defaultPriority: "polite", announcementDelay: 100, deduplicate: true, deduplicationWindow: 5000 });
  const mediaSession = useMediaSession(5000);
  const { notifications, hasAccess, latestNotification, notificationPhase, dismissNotification, clearLatest, clearHistory } = useNotifications();
  const { settings: appSettings, isLoaded: isSettingsLoaded, updateSettings } = useSettings();
  usePauseOtherSessions(
    isSettingsLoaded && appSettings.behavior.pause_other_sessions,
    mediaSession.media,
    mediaSession.pauseOtherSessions
  );
  const isNotch = appSettings.appearance.mode === "notch";
  const reducedMotion = useReducedMotionPreference(appSettings.motion.reduced_motion_override);
  const animationSpeed = sanitizeAnimationSpeed(appSettings.motion.animation_speed);
  const expandSpring = useMemo(() => scaleSpringForSpeed(springConfig.appleExpand, animationSpeed), [animationSpeed]);
  const collapseSpring = useMemo(() => scaleSpringForSpeed(springConfig.appleCollapse, animationSpeed), [animationSpeed]);
  const snappySpring = useMemo(() => scaleSpringForSpeed(springConfig.snappy, animationSpeed), [animationSpeed]);
  const autoHide = appSettings.behavior.auto_hide_fullscreen !== false, { isForegroundFullscreen } = useFullscreenDetection({ enabled: autoHide });
  const isFullscreenPeek = isForegroundFullscreen && autoHide;
  const useAlbumAccent = appSettings.appearance.use_album_accent !== false;
  const thumbnail = mediaSession.thumbnail;
  const albumAccent = mediaSession.accentColor;
  const effectiveAccent =
    useAlbumAccent && albumAccent
      ? albumAccent
      : appSettings.appearance.accent_color || "#EB0028";
  const themeTokens = useMemo(() => createPillThemeTokens({ opacity: appSettings.appearance.opacity ?? 94, accentColor: effectiveAccent }), [appSettings.appearance.opacity, effectiveAccent]);
  const [bootPhase, setBootPhase] = useState<"dot" | "morph" | "complete">("dot"), [activeTab, setActiveTab] = useState<ExpandedTab>("media");
  const clockFormat = appSettings.layout.idle_indicators.clock_format === "12h" ? "12h" : "24h";
  const showIdleClock = appSettings.layout.idle_indicators.clock !== false;
  const showIdleClockDate = appSettings.layout.idle_indicators.clock_date === true;
  const [clockNow, setClockNow] = useState(() => new Date());
  const time = useMemo(() => formatClockTime(clockNow, clockFormat), [clockNow, clockFormat]);
  const dateStr = useMemo(() => formatClockDate(clockNow), [clockNow]);
  const shortDateStr = useMemo(() => formatShortClockDate(clockNow), [clockNow]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPeekRetracted, setIsPeekRetracted] = useState(false);
  const [isMascotSleeping, setIsMascotSleeping] = useState(false);

  const targetWidthRef = useRef<number>(140);
  const clearLongPressRef = useRef<() => void>(() => {});
  const cancelGestureRef = useRef<() => void>(() => {});
  const persistFallbackOffset = useCallback(
    (clampedOffset: number) => updateSettings({ window: { x_offset: clampedOffset } }),
    [updateSettings]
  );

  const {
    horizontalOffset,
    isDraggingOrJustEnded,
    didDragJustEnd,
    updateHorizontalOffset,
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
  } = usePillDrag({
    savedXOffset: appSettings.window?.x_offset,
    isSettingsLoaded,
    targetWidthRef,
    onPersistFallbackOffset: persistFallbackOffset,
    clearLongPressRef,
    cancelGestureRef,
  });

  useEffect(() => {
    const s = document.documentElement.style, t = themeTokens;
    s.setProperty("--obsidian-surface-primary", t.surfacePrimary); s.setProperty("--obsidian-surface-secondary", t.surfaceSecondary);
    s.setProperty("--obsidian-border", t.borderColor); s.setProperty("--obsidian-text", t.textPrimary);
    s.setProperty("--obsidian-text-muted", t.textMuted); s.setProperty("--obsidian-accent", t.accent); s.setProperty("--obsidian-shadow", t.shadow);
  }, [themeTokens]);

  useEffect(() => {
    if (isBooting) return;
    const tick = () => {
      setClockNow(new Date());
    };
    tick();
    // L'horloge n'affiche que hh:mm : on se recalage sur la minute suivante
    // puis on ne met à jour qu'une fois par minute (au lieu de chaque seconde).
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const timeoutId = setTimeout(() => {
      tick();
      intervalId = setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
    };
  }, [isBooting]);

  useEffect(() => {
    if (!isBooting) return;
    if (reducedMotion) { setBootPhase("complete"); completeBootAnimation(); return; }
    const t1 = setTimeout(() => setBootPhase("morph"), 200), t2 = setTimeout(() => { setBootPhase("complete"); completeBootAnimation(); }, 950);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [isBooting, completeBootAnimation, reducedMotion]);

  const shouldShowFullscreenPeek = isFullscreenPeek && !isExpanded && !isHovering && !isBooting;
  const hasMediaPlaying = mediaSession.media?.isPlaying ?? false, showMediaInIdle = hasMediaPlaying && !isExpanded && appSettings.layout.idle_indicators.media;
  // L'abonnement aux events audio est porté par PillCollapsed (audioLevelEnabled)
  // pour que les events « audio-level » ne re-rendent plus tout Pill.
  const audioLevelEnabled = Boolean(!shouldShowFullscreenPeek && !isExpanded && !isBooting && hasMediaPlaying);
  const {
    volumeHud,
    bluetoothToast,
    privacy: livePrivacy,
    downloads: liveDownloads,
    adjustVolumeByDelta,
    toggleMicMute,
    openDownloadTarget,
    dismissBluetoothToast,
  } = useLiveActivities(appSettings.live_activities, { isBooting, isExpanded });

  const isIncoming = !isExpanded && !isBooting && notificationPhase === "incoming" && !!latestNotification;
  const isBluetoothActive = !isExpanded && !isBooting && !isIncoming && !!bluetoothToast;
  const isVolumeActive = !isExpanded && !isBooting && !isIncoming && !isBluetoothActive && !!volumeHud;
  const isTransitioning = !isExpanded && !isBooting && (notificationPhase === "incoming" || notificationPhase === "absorbing") && !!latestNotification;
  const hasPrivacy = !isExpanded && (livePrivacy.mic_active || livePrivacy.cam_active);
  const hasBothPrivacy = livePrivacy.mic_active && livePrivacy.cam_active;
  const hasDownload = !isExpanded && liveDownloads.length > 0;
  const autoPeekEnabled = Boolean(appSettings.behavior?.auto_peek);

  useEffect(() => {
    const canRetract =
      autoPeekEnabled &&
      !isExpanded &&
      !isHovering &&
      !isIncoming &&
      !isBluetoothActive &&
      !isVolumeActive &&
      !hasPrivacy &&
      !hasDownload &&
      !isBooting &&
      !isFullscreenPeek;
    if (!canRetract) {
      setIsPeekRetracted(false);
      return;
    }
    const timer = setTimeout(() => setIsPeekRetracted(true), AUTO_PEEK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    autoPeekEnabled,
    isExpanded,
    isHovering,
    isIncoming,
    isBluetoothActive,
    isVolumeActive,
    hasPrivacy,
    hasDownload,
    isBooting,
    isFullscreenPeek,
  ]);

  useEffect(() => {
    const isActiveInteraction =
      isExpanded ||
      isHovering ||
      isIncoming ||
      isBluetoothActive ||
      isVolumeActive ||
      hasMediaPlaying ||
      isBooting;
    if (isActiveInteraction) {
      setIsMascotSleeping(false);
      return;
    }
    const timer = setTimeout(() => setIsMascotSleeping(true), MASCOT_NAP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    isExpanded,
    isHovering,
    isIncoming,
    isBluetoothActive,
    isVolumeActive,
    hasMediaPlaying,
    isBooting,
  ]);

  const showIncomingToast = isIncoming && !shouldShowFullscreenPeek;
  const showBluetoothToast = isBluetoothActive && !shouldShowFullscreenPeek;
  const showVolumeToast = isVolumeActive && !shouldShowFullscreenPeek;

  const visualState = isExpanded
    ? "expanded"
    : shouldShowFullscreenPeek
    ? "peek"
    : showIncomingToast
    ? "notification"
    : showBluetoothToast
    ? "bluetooth"
    : showVolumeToast
    ? "volume_hud"
    : isPeekRetracted
    ? "peek"
    : isHovering
    ? "hover"
    : "idle";
  const rawYOffset = Number.isFinite(appSettings.window?.y_offset) ? appSettings.window.y_offset : 0;
  const clampedYOffset = Math.max(0, Math.min(40, Math.round(rawYOffset)));
  const pillTopOffset = (isNotch ? 0 : 8) + clampedYOffset;

  const { targetStyle } = useWindowSync({
    isBooting, bootPhase, visualState, showMediaInIdle, isExpanded,
    isNotificationTransitioning: (isTransitioning || isBluetoothActive || isVolumeActive) && !shouldShowFullscreenPeek,
    hasPrivacy,
    hasBothPrivacy,
    hasDownload,
    has12HourClock: showIdleClock && clockFormat === "12h",
    topOffset: pillTopOffset, reducedMotion, animationSpeed,
    horizontalOffset,
  });
  targetWidthRef.current = targetStyle.width;

  useEffect(() => {
    if (!isTauriAvailable()) return;
    void tauriInvoke("notify_window_width", { width: targetStyle.width }).catch(() => {});
  }, [targetStyle.width]);

  const lastWheelTsRef = useRef<number>(0);
  const handleCollapsedWheel = useCallback(
    (e: React.WheelEvent) => {
      if (isExpanded || isBooting) return;
      if (Math.abs(e.deltaY) < 1) return;
      const now = performance.now();
      if (now - lastWheelTsRef.current < 45) return;
      lastWheelTsRef.current = now;
      const delta = e.deltaY < 0 ? 4 : -4;
      void adjustVolumeByDelta(delta);
    },
    [adjustVolumeByDelta, isBooting, isExpanded]
  );

  const prevExpandedRef = useRef<boolean>(isExpanded);
  const prevIncomingRef = useRef<boolean>(isIncoming);

  useEffect(() => {
    if (isBooting) {
      prevExpandedRef.current = isExpanded;
      prevIncomingRef.current = showIncomingToast;
      return;
    }
    const isSoundEnabled = appSettings.behavior?.sound_on_morph !== false;
    if (prevExpandedRef.current !== isExpanded) {
      playMorphSound(isExpanded ? "expand" : "collapse", isSoundEnabled);
      prevExpandedRef.current = isExpanded;
    }
    if (!prevIncomingRef.current && showIncomingToast) {
      playMorphSound("notification", isSoundEnabled);
    }
    prevIncomingRef.current = showIncomingToast;
  }, [appSettings.behavior?.sound_on_morph, isBooting, isExpanded, showIncomingToast]);

  // Annonces lecteur d'écran : changements d'état utiles, sans spam au montage
  // (les refs sont initialisées au premier passage / pendant le boot).
  const prevAnnounceUiRef = useRef<{ expanded: boolean; tab: ExpandedTab } | null>(null);
  useEffect(() => {
    if (isBooting) {
      prevAnnounceUiRef.current = { expanded: isExpanded, tab: activeTab };
      return;
    }
    const prev = prevAnnounceUiRef.current;
    if (prev) {
      if (prev.expanded !== isExpanded) {
        announce(isExpanded ? "Obsidian Island dépliée" : "Obsidian Island repliée");
      } else if (isExpanded && prev.tab !== activeTab) {
        announce(activeTab === "media" ? "Onglet Musique" : "Onglet Notifications");
      }
    }
    prevAnnounceUiRef.current = { expanded: isExpanded, tab: activeTab };
  }, [isBooting, isExpanded, activeTab, announce]);

  const prevLatestNotificationIdRef = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    const id = latestNotification?.id ?? null;
    if (prevLatestNotificationIdRef.current === undefined || isBooting) {
      prevLatestNotificationIdRef.current = id;
      return;
    }
    if (id !== null && id !== prevLatestNotificationIdRef.current && latestNotification) {
      announce(
        `Notification de ${latestNotification.appName || "Application"} : ${latestNotification.title || "nouvelle notification"}`
      );
    }
    prevLatestNotificationIdRef.current = id;
  }, [isBooting, latestNotification, announce]);

  const { handlers: gestureHandlers, contextMenu, closeContextMenu, clearLongPress, cancelGesture } = useDesktopGestures({
    enabled: true, reducedMotion,
    // Un swipe ne change d'onglet que si aucun drag de fenêtre volontaire
    // n'est en cours ou ne vient de se terminer.
    onSwipeLeft: () => {
      if (!isExpanded || isDraggingOrJustEnded()) return;
      setActiveTab((t) => EXP_TABS[(EXP_TABS.indexOf(t) + 1) % EXP_TABS.length]);
    },
    onSwipeRight: () => {
      if (!isExpanded || isDraggingOrJustEnded()) return;
      setActiveTab((t) => EXP_TABS[(EXP_TABS.indexOf(t) + EXP_TABS.length - 1) % EXP_TABS.length]);
    },
  });
  clearLongPressRef.current = clearLongPress;
  cancelGestureRef.current = cancelGesture;

  const openSettingsWindow = useCallback(() => {
    void platformApi.openSettingsWindow().catch(() => {});
    collapsePill();
  }, [collapsePill]);

  // Bounded sequential dismissal: no IPC burst and no history wipe when an
  // item failed or when more than 30 notifications remain outside the batch.
  const handleClearAllNotifications = useCallback(async () => {
    const targets = notifications.slice(0, 30);
    try {
      for (const notification of targets) {
        const dismissed = await dismissNotification(notification.id);
        if (!dismissed) return;
      }
      if (targets.length === notifications.length) clearHistory();
    } catch {
      // dismissNotification already reports expected IPC failures. Keep any
      // unexpected failure from becoming a global unhandled rejection.
    }
  }, [notifications, dismissNotification, clearHistory]);

  const handleActivateNotification = useCallback(async (id: number) => {
    clearLatest();
    try {
      await platformApi.activateNotification(id);
      await dismissNotification(id);
      handleClickOutside();
    } catch (error) {
      logger.warn("Failed to activate notification", error);
    }
  }, [clearLatest, dismissNotification, handleClickOutside]);

  useWorkflowEvents(useCallback((action) => {
    if (action.id === "toggle_expand") { isExpanded ? handleClickOutside() : expandPill(); return; }
    if (action.id === "open_media_tab") { expandPill(); setActiveTab("media"); }
    if (action.id === "open_notifications_tab") { expandPill(); setActiveTab("notifications"); }
    if (action.id === "open_settings_tab") { openSettingsWindow(); }
  }, [expandPill, handleClickOutside, isExpanded, openSettingsWindow]));

  useEffect(() => {
    if (!isExpanded) return;
    const onDocClick = (e: MouseEvent) => { if (containerRef.current && !containerRef.current.contains(e.target as Node)) collapsePill(); };
    const timer = setTimeout(() => { document.addEventListener("click", onDocClick); window.addEventListener("blur", collapsePill); }, 250);
    return () => { clearTimeout(timer); document.removeEventListener("click", onDocClick); window.removeEventListener("blur", collapsePill); };
  }, [isExpanded, collapsePill]);

  const collapsedAriaLabel = `Obsidian Island. ${time}.${notifications.length > 0 ? ` ${notifications.length} notification${notifications.length === 1 ? "" : "s"}.` : ""}`;
  const rawOpacity = (appSettings.appearance.opacity ?? 94) / 100;
  const userAlpha = Math.max(0.15, Math.min(1, rawOpacity));
  const borderAlpha = Math.max(0.08, Math.min(0.16, userAlpha * 0.16)).toFixed(2);
  const surfaceBg = isBooting && bootPhase === "dot"
    ? "rgba(235, 0, 40, 0.96)"
    : isExpanded
    ? `rgba(10, 10, 16, ${Math.min(0.96, userAlpha + 0.05).toFixed(2)})`
    : `rgba(6, 6, 10, ${userAlpha.toFixed(2)})`;

  return (
    <MotionConfig reducedMotion={reducedMotion ? "always" : "user"}>
      <ScreenReaderLiveRegions polite={politeAnnouncement} assertive={assertiveAnnouncement} />
      <motion.div
        ref={containerRef}
        className={`relative select-none ${isExpanded ? "cursor-default" : "cursor-pointer"}`}
        role={isExpanded ? "dialog" : "button"}
        tabIndex={isExpanded ? -1 : 0} aria-modal={isExpanded ? "true" : undefined} aria-expanded={isExpanded}
        aria-label={isExpanded ? "Obsidian Island - Expanded" : collapsedAriaLabel}
        title={isExpanded ? undefined : "Cliquer pour ouvrir • Glisser horizontalement pour déplacer"}
        style={{
          marginTop: pillTopOffset,
          transformOrigin: "top center",
          overflow: "hidden",
          backgroundColor: surfaceBg,
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          borderTop: isNotch ? "none" : `1px solid rgba(255, 255, 255, ${borderAlpha})`,
          borderLeft: `1px solid rgba(255, 255, 255, ${borderAlpha})`,
          borderRight: `1px solid rgba(255, 255, 255, ${borderAlpha})`,
          borderBottom: `1px solid rgba(255, 255, 255, ${borderAlpha})`,
          // Pas d’ombre extérieure : elle créait un halo noir dans les coins
          // transparents. Les liserés inset conservent le relief sans ce défaut.
          boxShadow: visualState === "peek"
            ? "none"
            : isExpanded
            ? (isNotch
                ? "inset 0 -1px 0 0 rgba(255, 255, 255, 0.10)"
                : "inset 0 1px 0 0 rgba(255, 255, 255, 0.14)")
            : (isNotch
                ? "inset 0 -1px 0 0 rgba(255, 255, 255, 0.08)"
                : "inset 0 1px 0 0 rgba(255, 255, 255, 0.13)"),
          pointerEvents: "auto",
        }}
        initial={{ opacity: 0, scale: 0 }}
        animate={{
          opacity: 1,
          scale: 1,
          width: targetStyle.width,
          height: targetStyle.height,
          borderRadius: isNotch
            ? `0px 0px ${targetStyle.borderRadius}px ${targetStyle.borderRadius}px`
            : `${targetStyle.borderRadius}px`,
          backgroundColor: surfaceBg,
        }}
        transition={reducedMotion ? { duration: 0.1 } : isBooting ? snappySpring : isExpanded ? expandSpring : collapseSpring}
        whileTap={!isExpanded ? { scale: 0.965, originY: 0, transition: { duration: scaleDuration(0.08, animationSpeed) } } : undefined}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onWheel={handleCollapsedWheel}
        onMouseDown={(e) => {
          if (e.button === 1 && !isExpanded && Boolean(mediaSession.media?.title)) {
            e.preventDefault();
            e.stopPropagation();
            void platformApi.mediaPlayPause().catch(() => {});
          }
        }}
        onClick={() => {
          if (didDragJustEnd()) return;
          if (!showIncomingToast && !showBluetoothToast && !showVolumeToast) {
            togglePill();
          }
        }}
        onKeyDown={(e) => {
          // Pill repliée (role=button) : Entrée/Espace déclenchent la MÊME action
          // que le clic. On ignore les events remontant des contrôles internes.
          if (isExpanded || e.target !== e.currentTarget) return;
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          if (didDragJustEnd()) return;
          if (!showIncomingToast && !showBluetoothToast && !showVolumeToast) {
            togglePill();
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={gestureHandlers.onContextMenu}
      >
        <div
          data-testid="pill-ambilight-overlay"
          className="absolute inset-0 pointer-events-none transition-all duration-500"
          style={{
            background: isExpanded
              ? `radial-gradient(120% 90% at 18% 0%, ${hexToRgba(effectiveAccent, useAlbumAccent && albumAccent ? 0.18 : 0.11)} 0%, rgba(255, 255, 255, 0.02) 45%, transparent 75%)`
              : hasMediaPlaying && useAlbumAccent && albumAccent
              ? `radial-gradient(100% 100% at 30% 50%, ${hexToRgba(effectiveAccent, 0.15)} 0%, transparent 72%)`
              : "radial-gradient(100% 100% at 50% 0%, rgba(255, 255, 255, 0.04) 0%, transparent 70%)",
          }}
        />
        {!isNotch && visualState !== "peek" && (
          <div className="absolute inset-x-4 top-0 h-[1px] pointer-events-none" style={{ background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%)" }} />
        )}
        <AnimatePresence initial={false}>
          {showIncomingToast && latestNotification ? (
            <NotificationToast key={`toast-${latestNotification.id}`} notification={latestNotification} phase={notificationPhase} reducedMotion={reducedMotion} onDismiss={() => { clearLatest(); dismissNotification(latestNotification.id); }} onActivate={handleActivateNotification} />
          ) : showBluetoothToast && bluetoothToast ? (
            <BluetoothToast key={`bt-${bluetoothToast.id}`} device={bluetoothToast} onDismiss={dismissBluetoothToast} />
          ) : showVolumeToast && volumeHud ? (
            <VolumeHudToast key="live-volume-hud" volume={volumeHud} accentColor={effectiveAccent} />
          ) : !isBooting && !isExpanded ? (
            <PillCollapsed
              key="pill-collapsed"
              time={time}
              date={showIdleClockDate ? shortDateStr : null}
              showClock={showIdleClock}
              isHovering={isHovering}
              isPeeking={visualState === "peek"}
              isSleeping={isMascotSleeping}
              audioLevelEnabled={audioLevelEnabled}
              accentColor={effectiveAccent}
              hasMediaPlaying={hasMediaPlaying}
              isPlaying={hasMediaPlaying}
              showMediaInIdle={showMediaInIdle}
              mediaTitle={mediaSession.media?.title}
              showMediaIndicator={appSettings.layout.idle_indicators.media}
              showNotificationIndicator={appSettings.layout.idle_indicators.notifications}
              unreadCount={notifications.length}
              privacy={livePrivacy}
              downloads={liveDownloads}
              onToggleMicMute={() => { void toggleMicMute(); }}
              onOpenDownload={(fullPath) => { void openDownloadTarget(fullPath); }}
              reducedMotion={reducedMotion}
            />
          ) : null}
        </AnimatePresence>
        <AnimatePresence>
          {isExpanded && (
            <PillExpanded
              key="pill-expanded"
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onClose={handleClickOutside}
              mediaSession={mediaSession}
              accentColor={effectiveAccent}
              thumbnail={thumbnail}
              notifications={notifications}
              hasNotificationAccess={hasAccess}
              onDismissNotification={dismissNotification}
              onActivateNotification={handleActivateNotification}
              onClearAllNotifications={handleClearAllNotifications}
              time={time}
              dateStr={dateStr}
              vinylCover={appSettings.appearance?.vinyl_cover !== false}
              reducedMotion={reducedMotion}
              restoreFocusRef={containerRef}
              onDragStart={handlePointerDown}
              onOpenSettingsWindow={openSettingsWindow}
              swipeHandlers={gestureHandlers}
            />
          )}
        </AnimatePresence>
      </motion.div>
      {contextMenu.isOpen && typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[120]" onClick={closeContextMenu}>
            <div
              className="absolute min-w-[150px] rounded-xl border border-white/15 bg-black/85 backdrop-blur-md p-1.5"
              style={{ left: contextMenu.x, top: contextMenu.y }}
            >
              <button className="w-full text-left text-[11px] text-white/85 px-2.5 py-1.5 rounded-lg hover:bg-white/10" onClick={() => { togglePill(); closeContextMenu(); }}>{isExpanded ? "Réduire" : "Déplier"}</button>
              <button className="w-full text-left text-[11px] text-white/85 px-2.5 py-1.5 rounded-lg hover:bg-white/10" onClick={() => { openSettingsWindow(); closeContextMenu(); }}>Réglages...</button>
              {Math.abs(horizontalOffset) > 2 && (
                <button className="w-full text-left text-[11px] text-indigo-300 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-white/10" onClick={() => { updateHorizontalOffset(0, true); closeContextMenu(); }}>Recentrer au milieu</button>
              )}
            </div>
          </div>,
          document.body
        )}
    </MotionConfig>
  );
}
