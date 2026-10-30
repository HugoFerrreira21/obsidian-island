import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { listen } from "@tauri-apps/api/event";
import { usePillState } from "../../hooks/usePillState";
import { useMediaSession } from "../../hooks/useMediaSession";
import { useNotifications } from "../../hooks/useNotifications";
import { useAppearance } from "../../hooks/useAppearance";
import { useSettings } from "../../hooks/useSettings";
import { useAdaptivePolling } from "../../hooks/useAdaptivePolling";
import { useScreenReader, useAnnounceListChange, ScreenReaderLiveRegions } from "../../hooks/useScreenReader";
import { useDesktopGestures } from "../../hooks/useDesktopGestures";
import { useWorkflowEvents } from "../../hooks/useWorkflowEvents";
import { NotificationToast, NotificationsList } from "./modules/NotificationModule";
import {
  springConfig,
  pillDimensions,
  bootAnimationDuration,
  getPillTargetStyle,
  type PillVisualState,
  PILL_DURATION_FAST,
  microInteractions,
} from "./animations";
import { MediaExpanded, MediaIndicator } from "./modules/MediaModule";
import { StateIndicators } from "./indicators/StateIndicators";
import { createFocusTrap } from "../../utils/focusTrap";
import { tauriInvoke } from "../../lib/tauri";
import { platformApi } from "../../lib/platform";
import type { WorkflowActionEnvelope } from "../../types/workflows";
import { createPillThemeTokens, resolveReducedMotion } from "./themeTokens";

function MascotEyes({ isHovering }: { isHovering?: boolean }) {
  const [blink, setBlink] = useState(false);
  const [glance, setGlance] = useState({ x: 0, y: 0 });

  useEffect(() => {
    let blinkTimer: ReturnType<typeof setTimeout>;
    let nextBlinkTimer: ReturnType<typeof setTimeout>;

    const runBlink = () => {
      setBlink(true);
      blinkTimer = setTimeout(() => setBlink(false), 130);
      const nextDelay = 3200 + Math.random() * 2800;
      nextBlinkTimer = setTimeout(runBlink, nextDelay);
    };
    nextBlinkTimer = setTimeout(runBlink, 2200);

    const glanceInterval = setInterval(() => {
      const positions = [
        { x: -1.5, y: 0 },
        { x: 1.5, y: 0 },
        { x: 0, y: -0.8 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ];
      setGlance(positions[Math.floor(Math.random() * positions.length)]);
    }, 2600);

    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(nextBlinkTimer);
      clearInterval(glanceInterval);
    };
  }, []);

  return (
    <div className="flex items-center gap-[5px] pl-0.5 select-none" title="Island Mascot">
      {isHovering ? (
        // Playful happy arch eyes on hover: ^ ^
        <div className="flex items-center gap-[6px] py-1">
          <div className="w-[8px] h-[5px] border-t-[2px] border-l-[1.5px] border-r-[1.5px] border-white rounded-t-full" />
          <div className="w-[8px] h-[5px] border-t-[2px] border-l-[1.5px] border-r-[1.5px] border-white rounded-t-full" />
        </div>
      ) : (
        // OLED Glass capsule eyes with shiny reflection
        <>
          <div
            className="w-[7px] h-[12px] bg-white rounded-full relative flex items-center justify-center transition-all duration-150"
            style={{
              transform: blink ? "scaleY(0.1)" : "scaleY(1)",
            }}
          >
            {!blink && (
              <div
                className="w-[3px] h-[3.5px] bg-[#0c0d12] rounded-full relative transition-transform duration-150"
                style={{ transform: `translate(${glance.x}px, ${glance.y}px)` }}
              >
                <span className="absolute top-[0.5px] right-[0.5px] w-[1px] h-[1px] bg-white rounded-full" />
              </div>
            )}
          </div>
          <div
            className="w-[7px] h-[12px] bg-white rounded-full relative flex items-center justify-center transition-all duration-150"
            style={{
              transform: blink ? "scaleY(0.1)" : "scaleY(1)",
            }}
          >
            {!blink && (
              <div
                className="w-[3px] h-[3.5px] bg-[#0c0d12] rounded-full relative transition-transform duration-150"
                style={{ transform: `translate(${glance.x}px, ${glance.y}px)` }}
              >
                <span className="absolute top-[0.5px] right-[0.5px] w-[1px] h-[1px] bg-white rounded-full" />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Crisp Apple-style SVG icons for tabs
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

// Tab type for expanded view (Musique & Notifs only)
type ExpandedTab = "media" | "notifications";
const EXPANDED_TAB_CONFIG: Array<{
  id: ExpandedTab;
  label: string;
  icon: React.ReactNode;
  ariaLabel: string;
  hasBadge?: boolean;
}> = [
  { id: "media", label: "Musique", icon: <TabIconMedia />, ariaLabel: "Contrôles média" },
  { id: "notifications", label: "Notifs", icon: <TabIconNotifs />, ariaLabel: "Notifications", hasBadge: true },
];

// Helper to get current time string
const getTimeString = () => {
  const now = new Date();
  return now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
};

const getDateString = () => {
  return new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
};

export function Pill() {
  const {
    isBooting,
    isIdle,
    isHovering,
    isExpanded,
    handleMouseEnter,
    handleMouseLeave,
    handleClick,
    handleClickOutside,
    expand: expandPill,
    collapse: collapsePill,
    toggle: togglePill,
    completeBootAnimation,
    backgroundStates,
  } = usePillState();

  // Adaptive polling for reduced CPU usage
  const { triggerActivity } = useAdaptivePolling({
    baseInterval: 5000,
    activeInterval: 1000,
    idleThreshold: 30000,
    deepSleepInterval: 15000,
    deepSleepThreshold: 300000,
  });

  // Screen reader support
  const { announce, politeAnnouncement, assertiveAnnouncement } = useScreenReader({
    defaultPriority: "polite",
    announcementDelay: 100,
    deduplicate: true,
    deduplicationWindow: 5000,
  });
  const announceListChange = useAnnounceListChange(announce);

  // Media session hook
  const {
    media,
    recentSources,
    timeline,
    playbackInfo,
    nextTrack,
    playPause,
    next: mediaNext,
    previous: mediaPrevious,
    toggleRepeat,
    toggleShuffle,
    seekTo,
    pauseOtherSessions,
    setTrackThumbnail,
  } = useMediaSession(1500);

  // Notifications hook
  const {
    notifications,
    hasAccess: hasNotificationAccess,
    latestNotification,
    notificationPhase,
    dismissNotification,
    clearLatest: clearLatestNotification,
    clearHistory: clearNotificationHistory,
  } = useNotifications();

  // Appearance settings (mode, opacity, accent color)
  const appearance = useAppearance();
  const isNotch = appearance.active.mode === "notch";

  // Centralized settings
  const { settings: appSettings } = useSettings();

  // Album art thumbnail polling
  const [albumThumbnail, setAlbumThumbnail] = useState<string | null>(null);
  useEffect(() => {
    if (!media) {
      setAlbumThumbnail(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const result = await tauriInvoke<{ r: number; g: number; b: number; thumbnail?: string }>("extract_accent_color");
        if (!cancelled && result) {
          const thumb = result.thumbnail ?? null;
          setAlbumThumbnail(thumb);
          if (thumb && media?.title && media?.artist) {
            setTrackThumbnail(media.title, media.artist, thumb);
          }
        }
      } catch {
        // extract_accent_color not available or failed — ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [media?.title, media?.artist]);

  // Wallpaper Engine electric indigo-violet (#452AD4 / #5839F2)
  const effectiveAccentColor = "#5839F2";

  // Auto-pause other sessions when a new session starts playing
  const prevMediaTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (!appSettings.behavior.pause_other_sessions || !media?.isPlaying) return;
    const currentTitle = media.title;
    if (prevMediaTitleRef.current !== null && prevMediaTitleRef.current !== currentTitle) {
      platformApi.pauseOtherSessions().catch(() => {});
    }
    prevMediaTitleRef.current = currentTitle;
  }, [media?.title, media?.isPlaying, appSettings.behavior.pause_other_sessions]);

  const themeTokens = createPillThemeTokens({ ...appearance.active, accentColor: effectiveAccentColor });
  const reducedMotion = resolveReducedMotion(appSettings.motion.reduced_motion_override);
  const safeTabs = EXPANDED_TAB_CONFIG;

  const containerRef = useRef<HTMLDivElement>(null);
  const expandedContentRef = useRef<HTMLDivElement>(null);
  const pillToggleRef = useRef<HTMLDivElement>(null);
  const [bootPhase, setBootPhase] = useState<"dot" | "morph" | "complete">("dot");
  const [activeTab, setActiveTab] = useState<ExpandedTab>("media");
  const [time, setTime] = useState(getTimeString);
  const [dateStr, setDateStr] = useState(getDateString);
  const panelTransitionDuration = reducedMotion ? 0.08 : PILL_DURATION_FAST;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--pillar-surface-primary", themeTokens.surfacePrimary);
    root.style.setProperty("--pillar-surface-secondary", themeTokens.surfaceSecondary);
    root.style.setProperty("--pillar-border", themeTokens.borderColor);
    root.style.setProperty("--pillar-text", themeTokens.textPrimary);
    root.style.setProperty("--pillar-text-muted", themeTokens.textMuted);
    root.style.setProperty("--pillar-accent", themeTokens.accent);
    root.style.setProperty("--pillar-shadow", themeTokens.shadow);
  }, [themeTokens]);

  const shouldTickClock = !isBooting;

  useEffect(() => {
    if (!shouldTickClock) return;

    const tick = () => {
      setTime(getTimeString());
      setDateStr(getDateString());
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [shouldTickClock]);

  useEffect(() => {
    if (!shouldTickClock) return;
    const onVisibilityChange = () => {
      if (!document.hidden) {
        setTime(getTimeString());
        setDateStr(getDateString());
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [shouldTickClock]);

  const hasMediaPlaying = media?.isPlaying ?? false;
  const showMediaInIdle = hasMediaPlaying && !isExpanded && appSettings.layout.idle_indicators.media;

  const collapsedAriaLabel = useMemo(() => {
    const parts = [`PILLAR. ${time}.`];
    if (notifications.length > 0) {
      parts.push(`${notifications.length} notification${notifications.length === 1 ? "" : "s"}.`);
    }
    return parts.join(" ");
  }, [time, notifications.length]);

  const goToTab = useCallback(
    (direction: -1 | 1) => {
      const ids = safeTabs.map((tab) => tab.id);
      const currentIndex = ids.indexOf(activeTab);
      const startIndex = currentIndex >= 0 ? currentIndex : 0;
      const nextIndex =
        direction === 1
          ? (startIndex + 1) % ids.length
          : (startIndex - 1 + ids.length) % ids.length;
      setActiveTab(ids[nextIndex]);
    },
    [activeTab, safeTabs]
  );

  const { handlers: gestureHandlers, contextMenu, closeContextMenu } = useDesktopGestures({
    enabled: true,
    reducedMotion,
    onSwipeLeft: () => {
      if (isExpanded) goToTab(1);
    },
    onSwipeRight: () => {
      if (isExpanded) goToTab(-1);
    },
    onLongPress: () => {
      if (!isExpanded && (isHovering || isIdle)) {
        handleClick();
      }
    },
  });

  const backdropFilter = "blur(28px) saturate(190%)";
  const boxShadow = "none";

  // Boot animation sequence
  useEffect(() => {
    if (!isBooting) return;

    if (reducedMotion) {
      setBootPhase("complete");
      completeBootAnimation();
      return;
    }

    const sequence = async () => {
      await new Promise((r) => setTimeout(r, bootAnimationDuration.dotAppear));
      setBootPhase("morph");
      await new Promise((r) => setTimeout(r, bootAnimationDuration.morphToPill));
      await new Promise((r) => setTimeout(r, 150));
      setBootPhase("complete");
      completeBootAnimation();
    };

    sequence();
  }, [isBooting, completeBootAnimation, reducedMotion]);

  // Direct Island morphing when a live notification arrives while collapsed
  const isShowingIncomingNotification =
    !isExpanded && !isBooting && notificationPhase === "incoming" && !!latestNotification;
  const isNotificationTransitioning =
    !isExpanded && !isBooting && (notificationPhase === "incoming" || notificationPhase === "absorbing") && !!latestNotification;

  const visualState: PillVisualState = isExpanded
    ? "expanded"
    : isShowingIncomingNotification
    ? "notification"
    : isHovering
    ? "hover"
    : "idle";

  // Compute smooth target style for Apple Dynamic Island animation
  const targetStyle = useMemo(() => {
    if (isBooting) {
      if (bootPhase === "dot") {
        return {
          width: pillDimensions.boot.width,
          height: pillDimensions.boot.height,
          borderRadius: pillDimensions.boot.borderRadius,
        };
      }
      return {
        width: pillDimensions.idle.width,
        height: pillDimensions.idle.height,
        borderRadius: pillDimensions.idle.borderRadius,
      };
    }

    return getPillTargetStyle(visualState, {
      hasMedia: showMediaInIdle,
      hasBattery: false,
      hasNotifications: false,
    });
  }, [isBooting, bootPhase, visualState, showMediaInIdle]);

  // Keep window always receiving clicks so the pill is clickable
  useEffect(() => {
    const setClickThrough = async (ignore: boolean) => {
      const ok = await tauriInvoke("set_click_through", { ignore });
      if (ok === null) {
        console.error("Failed to set click through");
      }
    };
    setClickThrough(false);
  }, []);

  // Compute window size for current state (expanded, morphing notification, or compact idle)
  const idlePillWidth = getPillTargetStyle("idle", {
    hasMedia: showMediaInIdle,
    hasBattery: false,
    hasNotifications: false,
  }).width;

  const resizeSeqRef = useRef<number>(0);
  const resizeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const seq = ++resizeSeqRef.current;

    if (resizeTimeoutRef.current) {
      clearTimeout(resizeTimeoutRef.current);
      resizeTimeoutRef.current = null;
    }

    const doResize = async () => {
      if (seq !== resizeSeqRef.current) return;

      const w = isExpanded
        ? pillDimensions.expanded.width + 60
        : isNotificationTransitioning
        ? pillDimensions.notification.width + 60
        : idlePillWidth + 60;
      const h = isExpanded
        ? pillDimensions.expanded.height + 100
        : isNotificationTransitioning
        ? pillDimensions.notification.height + 24
        : pillDimensions.hover.height + 20;

      const ok = await tauriInvoke("resize_and_center", { width: w, height: h });
      if (seq !== resizeSeqRef.current) return;
      if (ok === null) {
        console.error("Failed to resize/position window");
      }
    };

    if (isExpanded) {
      void doResize();
    } else {
      // Delay shrinking on collapse so the Apple spring animation finishes retracting cleanly
      resizeTimeoutRef.current = setTimeout(() => {
        void doResize();
      }, 420);
    }

    return () => {
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
        resizeTimeoutRef.current = null;
      }
    };
  }, [isExpanded, isNotificationTransitioning, idlePillWidth]);

  // Focus trap for expanded state
  useEffect(() => {
    if (!isExpanded || !expandedContentRef.current) return;

    const cleanup = createFocusTrap({
      container: expandedContentRef.current,
      restoreFocus: pillToggleRef.current,
      initialFocus: true,
    });

    return cleanup;
  }, [isExpanded]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isExpanded) {
        handleClickOutside();
        return;
      }

      if (e.key === " " && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
        if (isExpanded) {
          handleClickOutside();
        } else {
          expandPill();
        }
        triggerActivity();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditingText = !!target?.closest("input, textarea, [contenteditable]");

      if (isExpanded && !isEditingText && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const tabs = safeTabs.map((tab) => tab.id);
        const currentIndex = tabs.indexOf(activeTab);
        const nextIndex =
          e.key === "ArrowLeft"
            ? currentIndex > 0
              ? currentIndex - 1
              : tabs.length - 1
            : currentIndex < tabs.length - 1
            ? currentIndex + 1
            : 0;
        setActiveTab(tabs[nextIndex]);
        triggerActivity();
        return;
      }

      if (isExpanded && !isEditingText && (e.key === "Home" || e.key === "End")) {
        e.preventDefault();
        const tabs = safeTabs.map((tab) => tab.id);
        setActiveTab(e.key === "Home" ? tabs[0] : tabs[tabs.length - 1]);
        triggerActivity();
        return;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isExpanded, activeTab, handleClickOutside, expandPill, safeTabs, triggerActivity]);

  // Screen reader announcements for key state changes
  const prevMediaStateRef = useRef(media);
  const prevNotificationsRef = useRef(notifications);
  const prevActiveTabRef = useRef(activeTab);

  useEffect(() => {
    const prev = prevMediaStateRef.current;
    if (prev?.title !== media?.title && media?.title) {
      announce(`Now playing: ${media.title} by ${media.artist || "Unknown Artist"}`);
    }
    if (prev?.isPlaying !== media?.isPlaying) {
      if (media?.isPlaying) {
        announce("Media playing");
      } else {
        announce("Media paused");
      }
    }
    prevMediaStateRef.current = media;
  }, [media, announce]);

  useEffect(() => {
    const prev = prevNotificationsRef.current;
    announceListChange(notifications, prev, "notification", "notifications", "notifications");
    prevNotificationsRef.current = notifications;
  }, [notifications, announceListChange]);

  useEffect(() => {
    const prev = prevActiveTabRef.current;
    if (prev !== activeTab) {
      const tabNames: Record<ExpandedTab, string> = {
        media: "Musique",
        notifications: "Notifications",
      };
      announce(`Onglet ${tabNames[activeTab]}`);
    }
    prevActiveTabRef.current = activeTab;
  }, [activeTab, announce]);

  // Activate Windows app for a notification and dismiss it
  const handleActivateNotification = useCallback(
    async (id: number) => {
      try {
        const caps = await platformApi.getCapabilities();
        if (caps.notifications) {
          const notif =
            notifications.find((n) => n.id === id) ??
            (latestNotification?.id === id ? latestNotification : undefined);
          if (notif?.aumid) {
            await platformApi.activateAppByAumid(notif.aumid);
          } else {
            await platformApi.activateNotification(id);
          }
        }
      } catch {
        // Best-effort activation
      } finally {
        void dismissNotification(id);
        if (isExpanded) {
          handleClickOutside();
        }
      }
    },
    [notifications, latestNotification, dismissNotification, isExpanded, handleClickOutside]
  );

  const executeWorkflowAction = useCallback(
    (action: WorkflowActionEnvelope) => {
      const tabActionMap: Record<string, ExpandedTab> = {
        open_media_tab: "media",
        open_notifications_tab: "notifications",
      };

      if (action.id === "toggle_expand") {
        if (isExpanded) {
          handleClickOutside();
        } else {
          expandPill();
        }
        return;
      }

      const targetTab = tabActionMap[action.id];
      if (!targetTab) return;
      expandPill();
      setActiveTab(targetTab);
    },
    [expandPill, handleClickOutside, isExpanded]
  );

  useWorkflowEvents(executeWorkflowAction);

  const triggerWorkflowAction = useCallback(
    async (id: WorkflowActionEnvelope["id"], args?: Record<string, unknown>) => {
      const envelope: WorkflowActionEnvelope = {
        id,
        args,
        source: "ui",
        timestamp: Date.now(),
      };
      try {
        const dispatched = await platformApi.dispatchWorkflowAction(id, args);
        if (dispatched === null) {
          executeWorkflowAction(envelope);
        }
      } catch {
        executeWorkflowAction(envelope);
      }
    },
    [executeWorkflowAction]
  );

  // Handle click outside & window blur to collapse
  useEffect(() => {
    if (!isExpanded) return;

    let isSubscribed = true;
    let unlistenTauriBlur: (() => void) | undefined;

    const handleGlobalClick = (e: MouseEvent) => {
      if (!isSubscribed) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        collapsePill();
      }
    };

    const handleBlur = () => {
      if (!isSubscribed) return;
      collapsePill();
    };

    // 250ms grace period so transient focus events during window resize/mount don't prematurely collapse
    const timer = setTimeout(() => {
      if (!isSubscribed) return;

      document.addEventListener("click", handleGlobalClick);
      window.addEventListener("blur", handleBlur);

      listen("tauri://blur", () => {
        if (isSubscribed) collapsePill();
      })
        .then((unlisten) => {
          if (!isSubscribed) {
            unlisten();
          } else {
            unlistenTauriBlur = unlisten;
          }
        })
        .catch(() => {});
    }, 250);

    return () => {
      isSubscribed = false;
      clearTimeout(timer);
      document.removeEventListener("click", handleGlobalClick);
      window.removeEventListener("blur", handleBlur);
      unlistenTauriBlur?.();
    };
  }, [isExpanded, collapsePill]);

  return (
    <>
      <ScreenReaderLiveRegions polite={politeAnnouncement} assertive={assertiveAnnouncement} />
      <motion.div
        ref={containerRef}
        className="relative cursor-pointer"
        role={isExpanded ? "dialog" : "button"}
        aria-label={isExpanded ? "PILLAR Dynamic Island - Expanded" : collapsedAriaLabel}
        aria-modal={isExpanded ? "true" : undefined}
        aria-expanded={isExpanded ? "true" : "false"}
        tabIndex={isExpanded ? -1 : 0}
        style={{
          transformOrigin: "top center",
          backdropFilter,
          WebkitBackdropFilter: backdropFilter,
          boxShadow,
          overflow: "hidden",
          border: "1px solid rgba(255, 255, 255, 0.10)",
          borderTop: isNotch ? "none" : "1px solid rgba(255, 255, 255, 0.10)",
        }}
        initial={{ opacity: 0, scale: 0 }}
        animate={{
          opacity: 1,
          scale: 1,
          width: targetStyle.width,
          height: targetStyle.height,
          borderTopLeftRadius: isNotch ? 0 : targetStyle.borderRadius,
          borderTopRightRadius: isNotch ? 0 : targetStyle.borderRadius,
          borderBottomLeftRadius: targetStyle.borderRadius,
          borderBottomRightRadius: targetStyle.borderRadius,
          backgroundColor:
            isBooting && bootPhase === "dot"
              ? "radial-gradient(circle, rgba(124,92,255,0.85) 0%, rgba(69,42,212,0.65) 100%)"
              : isExpanded
              ? "rgba(10, 10, 16, 0.72)"
              : "rgba(10, 10, 16, 0.52)",
        }}
        transition={
          reducedMotion
            ? { duration: 0.1, ease: "easeOut" }
            : isBooting
            ? springConfig.snappy
            : isExpanded
            ? springConfig.appleExpand
            : springConfig.appleCollapse
        }
        whileTap={!isExpanded ? { scale: 0.965, transition: { duration: 0.08 } } : undefined}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onPointerDown={gestureHandlers.onPointerDown}
        onPointerMove={gestureHandlers.onPointerMove}
        onPointerUp={gestureHandlers.onPointerUp}
        onContextMenu={gestureHandlers.onContextMenu}
        onClick={() => {
          if (isShowingIncomingNotification) return;
          togglePill();
          triggerActivity();
        }}
        onKeyDown={(e) => {
          if (!isExpanded && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            togglePill();
            triggerActivity();
          }
        }}
      >
        {/* Top subtle frosted glass specular highlight */}
        <motion.div
          className="absolute inset-x-0 top-0 h-[52%] rounded-t-[inherit] pointer-events-none"
          animate={{
            opacity: isExpanded ? 0.75 : 1,
          }}
          transition={{ duration: 0.25 }}
          style={{
            background:
              "linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, transparent 100%)",
          }}
        />

        {/* Background state indicators */}
        {backgroundStates.length > 0 && !isExpanded && !isShowingIncomingNotification && (
          <StateIndicators states={backgroundStates} position="right" />
        )}

        {/* Collapsed / Morphing Notification Content */}
        <AnimatePresence mode="popLayout">
          {isShowingIncomingNotification && latestNotification ? (
            <NotificationToast
              key={`morph-notif-${latestNotification.id}`}
              notification={latestNotification}
              phase={notificationPhase}
              onDismiss={() => {
                const id = latestNotification.id;
                clearLatestNotification();
                void dismissNotification(id);
              }}
              onActivate={(id) => {
                clearLatestNotification();
                void handleActivateNotification(id);
              }}
            />
          ) : (
            !isBooting &&
            !isExpanded && (
              <motion.div
                key="idle-pill-content"
                ref={pillToggleRef}
                className="absolute inset-0 w-full h-full flex items-center justify-between pointer-events-none select-none px-3.5"
                style={{ transformOrigin: "top center" }}
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.75, y: -6, filter: "blur(4px)" }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 1,
                        scale: 1,
                        y: 0,
                        filter: "blur(0px)",
                        transition: {
                          type: "spring",
                          stiffness: 280,
                          damping: 22,
                          mass: 0.8,
                          delay: 0.18,
                        },
                      }
                }
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.75,
                        y: -4,
                        filter: "blur(4px)",
                        transition: {
                          duration: 0.14,
                          ease: [0.32, 0.72, 0, 1],
                        },
                      }
                }
              >
                {/* Left slot: Mascot Eyes (or Media waves if playing) */}
                <div className="flex items-center justify-start w-[32px] h-full flex-shrink-0">
                  {showMediaInIdle ? (
                    <MediaIndicator isPlaying={true} />
                  ) : (
                    <MascotEyes isHovering={isHovering} />
                  )}
                </div>

                {/* Center slot: Clean, crisp Apple Time */}
                <div className="flex items-center justify-center flex-1 h-full min-w-0">
                  <span
                    className="text-[13px] font-medium tracking-tight text-white/95 tabular-nums"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {time}
                  </span>
                </div>

                {/* Right slot: Clean symmetry without permanent notification badge */}
                <div className="flex items-center justify-end w-[32px] h-full flex-shrink-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor: "rgba(255, 255, 255, 0.25)",
                    }}
                  />
                </div>
              </motion.div>
            )
          )}
        </AnimatePresence>

        {/* Content area - only show when expanded */}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              ref={expandedContentRef}
              key="expanded-pill-content"
              className="absolute inset-0 flex flex-col px-3.5 pt-2 pb-2"
              role="region"
              aria-label="PILLAR expanded content"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              style={{ transformOrigin: "top center" }}
              initial={
                reducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scaleY: 0.75, scaleX: 0.90, y: -16, filter: "blur(8px)" }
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
                      scaleY: 0.80,
                      scaleX: 0.92,
                      y: -12,
                      filter: "blur(8px)",
                      transition: {
                        duration: 0.20,
                        ease: [0.32, 0.72, 0, 1],
                      },
                    }
              }
            >
              {/* Sleek Apple Dynamic Island Top Bar: Segmented Pill Switcher + Contextual Action */}
              <div className="flex items-center justify-between gap-2 mb-2 flex-shrink-0">
                <div
                  className="inline-flex items-center p-0.5 rounded-full"
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                  }}
                  role="tablist"
                  aria-label="Modules de l'Island"
                >
                  {safeTabs.map((tab) => {
                    const isSelected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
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
                        className={`relative px-3 py-1 rounded-full text-[11.5px] font-medium transition-colors flex items-center gap-1.5 select-none ${
                          isSelected ? "text-white font-semibold" : "text-white/55 hover:text-white/85"
                        }`}
                        onClick={() => setActiveTab(tab.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setActiveTab(tab.id);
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
                            className="relative z-10 ml-0.5 px-1.5 min-w-[16px] h-[15px] bg-white/20 rounded-full text-[10px] text-white font-semibold flex items-center justify-center tabular-nums"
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
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {activeTab === "notifications" && notifications.length > 0 ? (
                    <motion.button
                      type="button"
                      className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.08] text-white/70 hover:text-white hover:bg-white/[0.15] border border-white/[0.08] transition-colors select-none"
                      onClick={() => {
                        notifications.slice(0, 30).forEach((n) => {
                          void dismissNotification(n.id);
                        });
                        clearNotificationHistory();
                      }}
                      {...microInteractions.button}
                    >
                      Tout effacer
                    </motion.button>
                  ) : (
                    <span className="text-white/40 text-[11px] font-medium tabular-nums pr-0.5 select-none">
                      {dateStr} • {time}
                    </span>
                  )}

                  {/* Close / Collapse button */}
                  <motion.button
                    type="button"
                    className="w-6 h-6 rounded-full bg-white/[0.07] hover:bg-white/[0.18] active:scale-95 border border-white/[0.09] flex items-center justify-center text-white/50 hover:text-white transition-colors cursor-pointer select-none"
                    aria-label="Fermer l'Island"
                    title="Fermer (Échap)"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClickOutside();
                    }}
                    {...microInteractions.button}
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </motion.button>
                </div>
              </div>

              {/* Main content area - Tabbed modules */}
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden w-full">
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
                        media={media}
                        recentSources={recentSources}
                        timeline={timeline}
                        playbackInfo={playbackInfo}
                        nextTrack={nextTrack}
                        accentColor={effectiveAccentColor}
                        thumbnail={albumThumbnail}
                        onPlayPause={playPause}
                        onNext={mediaNext}
                        onPrevious={mediaPrevious}
                        onToggleRepeat={toggleRepeat}
                        onToggleShuffle={toggleShuffle}
                        onPauseOthers={pauseOtherSessions}
                        onSeek={seekTo}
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
                        onDismiss={dismissNotification}
                        onActivate={handleActivateNotification}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {contextMenu.isOpen && (
          <div
            className="fixed inset-0 z-[120]"
            onClick={closeContextMenu}
            onContextMenu={(e) => {
              e.preventDefault();
              closeContextMenu();
            }}
          >
            <div
              className="absolute min-w-[150px] rounded-xl border border-white/15 bg-black/85 backdrop-blur-md p-1.5"
              style={{ left: contextMenu.x, top: contextMenu.y }}
            >
              <button
                type="button"
                className="w-full text-left text-[11px] text-white/85 px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                onClick={() => {
                  void triggerWorkflowAction("toggle_expand");
                  closeContextMenu();
                }}
              >
                {isExpanded ? "Réduire" : "Déplier"}
              </button>
              {isExpanded && (
                <button
                  type="button"
                  className="w-full text-left text-[11px] text-white/85 px-2.5 py-1.5 rounded-lg hover:bg-white/10"
                  onClick={() => {
                    goToTab(1);
                    closeContextMenu();
                  }}
                >
                  Changer d'onglet
                </button>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </>
  );
}
