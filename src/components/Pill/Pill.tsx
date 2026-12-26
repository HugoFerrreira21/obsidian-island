import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { emit, listen } from "@tauri-apps/api/event";
import { usePillState } from "../../hooks/usePillState";
import { useMediaSession } from "../../hooks/useMediaSession";
import { usePauseOtherSessions } from "../../hooks/usePauseOtherSessions";
import { useNotifications } from "../../hooks/useNotifications";
import { useSettings } from "../../hooks/useSettings";
import { usePetStore } from "../../hooks/usePetStore";
import { useGlobalCursorGlance } from "../../hooks/useGlobalCursorGlance";
import { useScreenReader, ScreenReaderLiveRegions } from "../../hooks/useScreenReader";
import { useDesktopGestures } from "../../hooks/useDesktopGestures";
import { useWorkflowEvents } from "../../hooks/useWorkflowEvents";
import { useFullscreenDetection } from "../../hooks/useFullscreenDetection";
import { useLiveActivities } from "../../hooks/useLiveActivities";
import { hexToRgba } from "../../lib/albumAmbilight";
import { platformApi } from "../../lib/platform";
import { playMorphSound } from "../../lib/sound";
import {
  playPetInteractionSound,
  playSpeciesVoice,
  type PetSoundOptions,
} from "../../lib/pet/petSound";
import { pickExpeditionItem } from "../../lib/pet/inventory";
import { isTauriAvailable, tauriInvoke } from "../../lib/tauri";
import { createPillThemeTokens, resolveReducedMotion } from "./themeTokens";
import { springConfig } from "./animations";
import { NotificationToast } from "./modules/NotificationModule";
import { VolumeHudToast } from "./modules/VolumeHudToast";
import { BluetoothToast } from "./modules/BluetoothToast";
import { PillCollapsed } from "./PillCollapsed";
import { PillExpanded, type ExpandedTab } from "./PillExpanded";
import { PetMiniCard } from "../Pet/PetMiniCard";
import { PetStudioView } from "../Pet/PetStudioView";
import { useWindowSync, type HitTestShape } from "./hooks/useWindowSync";
import { clampHorizontalOffset, computeMaxHorizontalOffset } from "../../utils/geometry";
import { createSerialTaskQueue } from "../../utils/serialTaskQueue";
import { formatClockDate, formatClockTime, formatShortClockDate } from "../../utils/clock";
import type {
  DesktopPetCommand,
  DesktopPetRuntimeState,
  InventoryItem,
  PetMood,
} from "../../types/pet";

export type { HitTestShape };
export type ExpandedViewMode = "app_with_pet_sidebar" | "pet_only";
const EXP_TABS: ExpandedTab[] = ["media", "notifications"];
const AUTO_PEEK_DELAY_MS = 2500;
const MASCOT_NAP_DELAY_MS = 180_000;

export function Pill() {
  const { isBooting, isHovering, isExpanded, handleMouseEnter, handleMouseLeave, handleClickOutside, expand: expandPill, collapse: collapsePill, toggle: togglePill, completeBootAnimation } = usePillState();
  const { announce, politeAnnouncement, assertiveAnnouncement } = useScreenReader({ defaultPriority: "polite", announcementDelay: 100, deduplicate: true, deduplicationWindow: 5000 });
  const mediaSession = useMediaSession(5000);
  const { notifications, hasAccess, latestNotification, notificationPhase, dismissNotification, clearLatest, clearHistory } = useNotifications();
  const { settings: appSettings, isLoaded: isSettingsLoaded, updateSettings } = useSettings();
  const petStore = usePetStore();
  const [expandedViewMode, setExpandedViewMode] = useState<ExpandedViewMode>("app_with_pet_sidebar");
  const [miniPetMood, setMiniPetMood] = useState<PetMood>("idle");
  const [desktopState, setDesktopState] = useState<DesktopPetRuntimeState>({
    isOutside: false,
    monitorIndex: 0,
    expedition: null,
    lastFoundItemName: null,
  });
  const browserExpeditionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onboardedOnceRef = useRef(false);

  const petSoundOptions: PetSoundOptions = useMemo(
    () => ({
      enabled: appSettings.behavior?.pet_sound_enabled !== false,
      volume: appSettings.behavior?.pet_sound_volume ?? 65,
    }),
    [appSettings.behavior?.pet_sound_enabled, appSettings.behavior?.pet_sound_volume]
  );

  usePauseOtherSessions(
    isSettingsLoaded && appSettings.behavior.pause_other_sessions,
    mediaSession.media,
    mediaSession.pauseOtherSessions
  );
  const isNotch = appSettings.appearance.mode === "notch", reducedMotion = resolveReducedMotion(appSettings.motion.reduced_motion_override);
  const autoHide = appSettings.behavior.auto_hide_fullscreen !== false, { isForegroundFullscreen } = useFullscreenDetection({ enabled: autoHide });
  const isFullscreenPeek = isForegroundFullscreen && autoHide;
  const useAlbumAccent = appSettings.appearance.use_album_accent !== false;
  const thumbnail = mediaSession.thumbnail;
  const albumAccent = mediaSession.accentColor;
  const effectiveAccent =
    useAlbumAccent && albumAccent
      ? albumAccent
      : appSettings.appearance.accent_color || "#EC4899";
  const themeTokens = useMemo(() => createPillThemeTokens({ opacity: appSettings.appearance.opacity ?? 94, accentColor: effectiveAccent }), [appSettings.appearance.opacity, effectiveAccent]);
  const [bootPhase, setBootPhase] = useState<"dot" | "morph" | "complete">("dot"), [activeTab, setActiveTab] = useState<ExpandedTab>("media");
  const clockFormat = appSettings.layout.idle_indicators.clock_format === "12h" ? "12h" : "24h";
  const showIdleClock = appSettings.layout.idle_indicators.clock !== false;
  const showIdleClockDate = appSettings.layout.idle_indicators.clock_date === true;
  const [clockNow, setClockNow] = useState(() => new Date());
  const time = useMemo(() => formatClockTime(clockNow, clockFormat), [clockNow, clockFormat]);
  const dateStr = useMemo(() => formatClockDate(clockNow), [clockNow]);
  const shortDateStr = useMemo(() => formatShortClockDate(clockNow), [clockNow]);
  const containerRef = useRef<HTMLDivElement>(null), pillToggleRef = useRef<HTMLDivElement>(null);
  const [isPeekRetracted, setIsPeekRetracted] = useState(false);
  const [isMascotSleeping, setIsMascotSleeping] = useState(false);

  const [horizontalOffset, setHorizontalOffset] = useState<number>(() => appSettings.window?.x_offset ?? 0);
  const dragStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startScreenX: number;
    startOffset: number;
    generation: number;
    isDragging: boolean;
    pointerId: number;
    captureTarget: HTMLElement | null;
    beginPromise: Promise<number | null> | null;
    stepInFlight: boolean;
    queuedStep: boolean;
    cleanupListeners?: () => void;
  } | null>(null);
  const dragJustEndedRef = useRef(false);
  const dragResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragGenerationRef = useRef(0);
  const nativeDragQueueRef = useRef<ReturnType<typeof createSerialTaskQueue> | null>(null);
  if (nativeDragQueueRef.current === null) {
    nativeDragQueueRef.current = createSerialTaskQueue();
  }
  const enqueueNativeDrag = useCallback(<T,>(command: string, args?: Record<string, unknown>) => {
    const queue = nativeDragQueueRef.current;
    return queue
      ? queue(() => tauriInvoke<T>(command, args, { timeoutMs: 0 }))
      : Promise.resolve(null);
  }, []);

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

  const eyeTrackingActive = !isBooting && !shouldShowFullscreenPeek && !isPeekRetracted;
  const cursorGlance = useGlobalCursorGlance(eyeTrackingActive);

  // First-launch onboarding: open adoption screen once when no pet exists yet
  // (never interrupting a fullscreen game/video).
  useEffect(() => {
    if (isBooting || isFullscreenPeek || !petStore.needsOnboarding || onboardedOnceRef.current) {
      return;
    }
    onboardedOnceRef.current = true;
    setExpandedViewMode("pet_only");
    expandPill();
  }, [expandPill, isBooting, isFullscreenPeek, petStore.needsOnboarding]);

  // Listen to desktop overlay state updates from `pet_overlay` window
  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<DesktopPetRuntimeState>("sakura://desktop_pet_state", (event) => {
      if (cancelled || !event.payload) return;
      setDesktopState(event.payload);
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (browserExpeditionTimerRef.current) {
        clearTimeout(browserExpeditionTimerRef.current);
      }
    };
  }, []);

  const sendDesktopPetCommand = useCallback((cmd: DesktopPetCommand) => {
    if (isTauriAvailable()) {
      void emit("sakura://pet_command", cmd).catch(() => {});
    }
  }, []);

  const handleToggleDesktopMode = useCallback(() => {
    if (!petStore.activePet) {
      setExpandedViewMode("pet_only");
      expandPill();
      return;
    }
    if (desktopState.isOutside) {
      if (browserExpeditionTimerRef.current) {
        clearTimeout(browserExpeditionTimerRef.current);
        browserExpeditionTimerRef.current = null;
      }
      playPetInteractionSound("return_app", petSoundOptions);
      sendDesktopPetCommand({ type: "recall_to_app" });
      if (isTauriAvailable()) {
        void tauriInvoke("close_pet_overlay").catch(() => {});
      }
      setDesktopState((prev) => ({
        ...prev,
        isOutside: false,
        expedition: null,
      }));
    } else {
      playPetInteractionSound("enter_desktop", petSoundOptions);
      playSpeciesVoice(petStore.activePet.species, petStore.activePet.gender, petSoundOptions);
      if (isTauriAvailable()) {
        void tauriInvoke("open_pet_overlay").catch(() => {});
      }
      setDesktopState((prev) => ({
        ...prev,
        isOutside: true,
        expedition: null,
      }));
    }
  }, [desktopState.isOutside, expandPill, petSoundOptions, petStore.activePet, sendDesktopPetCommand]);

  const handleStartExpedition = useCallback(() => {
    const pet = petStore.activePet;
    if (!pet) return;
    if (isTauriAvailable()) {
      if (!desktopState.isOutside) {
        void tauriInvoke("open_pet_overlay").catch(() => {});
        setDesktopState((prev) => ({ ...prev, isOutside: true }));
      }
      setTimeout(() => {
        sendDesktopPetCommand({ type: "start_expedition" });
      }, desktopState.isOutside ? 0 : 280);
      return;
    }
    // Browser/test fallback short expedition (8-12s, cancelable anytime)
    const now = Date.now();
    const durationMs = 9500;
    setDesktopState((prev) => ({
      ...prev,
      expedition: {
        active: true,
        startedAtMs: now,
        endsAtMs: now + durationMs,
        edge: "right",
      },
    }));
    if (browserExpeditionTimerRef.current) clearTimeout(browserExpeditionTimerRef.current);
    browserExpeditionTimerRef.current = setTimeout(() => {
      browserExpeditionTimerRef.current = null;
      const loot = pickExpeditionItem(pet.species);
      if (loot) {
        void petStore.addExpeditionLoot(loot);
        playPetInteractionSound("item_found", petSoundOptions);
      }
      setDesktopState((prev) => ({
        ...prev,
        expedition: null,
        lastFoundItemName: loot?.name ?? null,
      }));
    }, durationMs);
  }, [desktopState.isOutside, petSoundOptions, petStore, sendDesktopPetCommand]);

  const handleCancelExpedition = useCallback(() => {
    if (browserExpeditionTimerRef.current) {
      clearTimeout(browserExpeditionTimerRef.current);
      browserExpeditionTimerRef.current = null;
    }
    sendDesktopPetCommand({ type: "cancel_expedition" });
    setDesktopState((prev) => ({ ...prev, expedition: null }));
    playPetInteractionSound("return_app", petSoundOptions);
  }, [petSoundOptions, sendDesktopPetCommand]);

  const handleThrowItemOnDesktop = useCallback(
    (item: InventoryItem) => {
      sendDesktopPetCommand({ type: "throw_item", item });
    },
    [sendDesktopPetCommand]
  );

  const handleOpenPetFullView = useCallback(() => {
    setExpandedViewMode("pet_only");
    expandPill();
  }, [expandPill]);

  const handleOpenAppWithSidebar = useCallback(() => {
    setExpandedViewMode("app_with_pet_sidebar");
    expandPill();
  }, [expandPill]);

  const handleMiniCardPet = useCallback(() => {
    setMiniPetMood("petted");
    playPetInteractionSound("pet", petSoundOptions);
    void petStore.recordPetting();
    setTimeout(() => setMiniPetMood("idle"), 1600);
  }, [petSoundOptions, petStore]);

  const handleTogglePetSoundMute = useCallback(() => {
    const next = appSettings.behavior?.pet_sound_enabled === false;
    void updateSettings({ behavior: { pet_sound_enabled: next } });
  }, [appSettings.behavior?.pet_sound_enabled, updateSettings]);

  const expandedWindowPreset =
    expandedViewMode === "pet_only" ? "pet_full" : "pet_split";

  const { targetStyle } = useWindowSync({
    isBooting, bootPhase, visualState, showMediaInIdle, isExpanded,
    activeTab: isExpanded ? expandedWindowPreset : undefined,
    isNotificationTransitioning: (isTransitioning || isBluetoothActive || isVolumeActive) && !shouldShowFullscreenPeek,
    hasPrivacy,
    hasBothPrivacy,
    hasDownload,
    has12HourClock: showIdleClock && clockFormat === "12h",
    topOffset: pillTopOffset, reducedMotion,
    horizontalOffset,
  });

  useEffect(() => {
    if (!isTauriAvailable()) return;
    void emit("obsidian://window_width_updated", targetStyle.width).catch(() => {});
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

  const rafIdRef = useRef<number | null>(null);
  const latestOffsetRef = useRef<number>(horizontalOffset);
  const prevExpandedRef = useRef<boolean>(isExpanded);
  const prevIncomingRef = useRef<boolean>(isIncoming);

  useEffect(() => {
    if (!isSettingsLoaded || dragStateRef.current?.isDragging) return;
    const savedOffset = Number.isFinite(appSettings.window?.x_offset) ? appSettings.window.x_offset : 0;
    latestOffsetRef.current = savedOffset;
    setHorizontalOffset(savedOffset);
  }, [isSettingsLoaded, appSettings.window?.x_offset]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    listen<{ profileKey: string; xOffset: number; monitorName: string | null }>(
      "monitor-profile-changed",
      (event) => {
        if (cancelled || dragStateRef.current?.isDragging) return;
        const nextOffset = Number.isFinite(event.payload?.xOffset) ? event.payload.xOffset : 0;
        latestOffsetRef.current = nextOffset;
        setHorizontalOffset(nextOffset);
      }
    )
      .then((fn) => {
        if (cancelled) fn();
        else unlistenFn = fn;
      })
      .catch(() => {});
    let unlistenOffsetFn: (() => void) | null = null;
    listen<number>("obsidian://x_offset_updated", (event) => {
      if (cancelled || dragStateRef.current?.isDragging) return;
      if (typeof event.payload === "number" && Number.isFinite(event.payload)) {
        latestOffsetRef.current = event.payload;
        setHorizontalOffset(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenOffsetFn = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
      if (unlistenOffsetFn) unlistenOffsetFn();
    };
  }, []);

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

  const applyOffset = useCallback((offset: number, persist: boolean = false) => {
    const screenW = typeof window !== "undefined" ? (window.screen?.availWidth || 1920) : 1920;
    const maxOffset = computeMaxHorizontalOffset(screenW, targetStyle.width);
    const clamped = clampHorizontalOffset(offset, maxOffset);
    latestOffsetRef.current = clamped;
    setHorizontalOffset(clamped);

    if (persist && !isTauriAvailable()) {
      // Native set_x_offset persists and broadcasts the authoritative settings.
      // Only the plain-browser fallback needs a separate frontend save.
      void updateSettings({ window: { x_offset: clamped } }).catch(() => {});
    }

    void tauriInvoke("set_x_offset", {
      x_offset: clamped,
      persist,
      width: targetStyle.width,
    }).catch(() => {});
  }, [targetStyle.width, updateSettings]);

  const updateHorizontalOffset = useCallback((offset: number, persist: boolean = false) => {
    if (persist) {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      applyOffset(offset, true);
      return;
    }

    latestOffsetRef.current = offset;
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        applyOffset(latestOffsetRef.current, false);
      });
    }
  }, [applyOffset]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
      if (dragResetTimerRef.current !== null) {
        clearTimeout(dragResetTimerRef.current);
      }
      dragStateRef.current?.cleanupListeners?.();
    };
  }, []);

  const { handlers: gestureHandlers, contextMenu, closeContextMenu, clearLongPress, cancelGesture } = useDesktopGestures({
    enabled: true, reducedMotion,
    // Un swipe ne change d'onglet que si aucun drag de fenêtre volontaire
    // n'est en cours ou ne vient de se terminer.
    onSwipeLeft: () => {
      if (!isExpanded || dragStateRef.current?.isDragging || dragJustEndedRef.current) return;
      setActiveTab((t) => EXP_TABS[(EXP_TABS.indexOf(t) + 1) % EXP_TABS.length]);
    },
    onSwipeRight: () => {
      if (!isExpanded || dragStateRef.current?.isDragging || dragJustEndedRef.current) return;
      setActiveTab((t) => EXP_TABS[(EXP_TABS.indexOf(t) + EXP_TABS.length - 1) % EXP_TABS.length]);
    },
  });

  const finishDrag = useCallback((cancelled = false) => {
    const state = dragStateRef.current;
    if (!state) return;
    const generation = state.generation;
    state.cleanupListeners?.();
    dragStateRef.current = null;

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (state.captureTarget) {
      try {
        if (state.captureTarget.hasPointerCapture(state.pointerId)) {
          state.captureTarget.releasePointerCapture(state.pointerId);
        }
      } catch {}
    }

    if (state.isDragging) {
      if (!cancelled) {
        dragJustEndedRef.current = true;
        if (dragResetTimerRef.current !== null) {
          clearTimeout(dragResetTimerRef.current);
        }
        dragResetTimerRef.current = setTimeout(() => {
          dragResetTimerRef.current = null;
          dragJustEndedRef.current = false;
        }, 120);
      }
      clearLongPress();

      if (cancelled) {
        // pointercancel : on annule le drag SANS le persister — restauration de
        // la position de départ locale et fin de session backend (cancel: true),
        // sans updateSettings ni persistance de l'offset.
        latestOffsetRef.current = state.startOffset;
        setHorizontalOffset(state.startOffset);
        if (isTauriAvailable()) {
          void (async () => {
            try {
              const restoredOffset = await enqueueNativeDrag<number>("end_x_drag", { cancel: true });
              if (generation !== dragGenerationRef.current) return;
              if (typeof restoredOffset === "number" && Number.isFinite(restoredOffset)) {
                latestOffsetRef.current = restoredOffset;
                setHorizontalOffset(restoredOffset);
              }
            } catch {}
          })();
        }
        return;
      }

      if (isTauriAvailable()) {
        void (async () => {
          try {
            const finalOffset = await enqueueNativeDrag<number>("end_x_drag", { cancel: false });
            if (generation !== dragGenerationRef.current) return;
            if (typeof finalOffset === "number" && Number.isFinite(finalOffset)) {
              latestOffsetRef.current = finalOffset;
              setHorizontalOffset(finalOffset);
            }
          } catch {}
        })();
      } else {
        updateHorizontalOffset(latestOffsetRef.current, true);
      }
    }
  }, [clearLongPress, updateHorizontalOffset, enqueueNativeDrag]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    dragStateRef.current?.cleanupListeners?.();
    dragJustEndedRef.current = false;
    if (dragResetTimerRef.current !== null) {
      clearTimeout(dragResetTimerRef.current);
      dragResetTimerRef.current = null;
    }

    const captureTarget = e.currentTarget as HTMLElement | null;

    const scheduleDragStep = () => {
      const state = dragStateRef.current;
      if (!state || !state.isDragging) return;

      if (isTauriAvailable()) {
        if (state.stepInFlight) {
          state.queuedStep = true;
          return;
        }
        if (rafIdRef.current === null) {
          rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = null;
            const active = dragStateRef.current;
            if (!active || !active.isDragging || active.stepInFlight) return;
            active.stepInFlight = true;
            active.queuedStep = false;
            void (async () => {
              try {
                await active.beginPromise;
                if (dragStateRef.current !== active || !active.isDragging) return;
                const next = await enqueueNativeDrag<number | null>("step_x_drag", { persist: false });
                if (dragStateRef.current !== active || !active.isDragging) return;
                if (typeof next === "number" && Number.isFinite(next)) {
                  latestOffsetRef.current = next;
                  setHorizontalOffset(next);
                }
              } catch {
              } finally {
                active.stepInFlight = false;
                if (active.queuedStep && dragStateRef.current === active && active.isDragging) {
                  active.queuedStep = false;
                  scheduleDragStep();
                }
              }
            })();
          });
        }
      }
    };

    const onWindowPointerMove = (ev: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state || ev.pointerId !== state.pointerId) return;
      if (!state.isDragging) {
        const deltaClientX = ev.clientX - state.startClientX;
        const deltaClientY = ev.clientY - state.startClientY;
        if (Math.abs(deltaClientX) >= 6 && Math.abs(deltaClientX) >= Math.abs(deltaClientY)) {
          state.isDragging = true;
          state.generation = ++dragGenerationRef.current;
          clearLongPress();
          try {
            state.captureTarget?.setPointerCapture(state.pointerId);
          } catch {}
          if (isTauriAvailable()) {
            state.beginPromise = enqueueNativeDrag<number>("begin_x_drag", {
              width: targetStyle.width,
            }).catch(() => null);
          }
        }
      }
      if (state.isDragging) {
        clearLongPress();
        if (isTauriAvailable()) {
          scheduleDragStep();
        } else {
          updateHorizontalOffset(state.startOffset + (ev.screenX - state.startScreenX), false);
        }
      }
    };

    const onWindowPointerUp = (ev: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state || ev.pointerId !== state.pointerId) return;
      if (state.isDragging && !isTauriAvailable()) {
        latestOffsetRef.current = state.startOffset + (ev.screenX - state.startScreenX);
      }
      finishDrag(false);
    };

    const onWindowPointerCancel = (ev: PointerEvent) => {
      // Annule le drag SANS le persister et réinitialise aussi l'état du hook de gestes.
      cancelGesture();
      const state = dragStateRef.current;
      if (!state || ev.pointerId !== state.pointerId) return;
      finishDrag(true);
    };

    const onWindowBlur = () => {
      cancelGesture();
      finishDrag(false);
    };

    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowBlur);

    dragStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScreenX: e.screenX,
      startOffset: latestOffsetRef.current,
      generation: 0,
      isDragging: false,
      pointerId: e.pointerId,
      captureTarget,
      beginPromise: null,
      stepInFlight: false,
      queuedStep: false,
      cleanupListeners: () => {
        window.removeEventListener("pointermove", onWindowPointerMove);
        window.removeEventListener("pointerup", onWindowPointerUp);
        window.removeEventListener("pointercancel", onWindowPointerCancel);
        window.removeEventListener("blur", onWindowBlur);
      },
    };

    // Le geste de swipe n'est volontairement PAS armé ici : il est branché sur
    // la zone dédiée (data-swipe-zone) de PillExpanded, ce qui désambiguïse le
    // swipe du drag de fenêtre (top bar / pill repliée).
  }, [cancelGesture, clearLongPress, finishDrag, targetStyle.width, updateHorizontalOffset, enqueueNativeDrag]);

  const handlePointerUp = useCallback(() => {
    finishDrag(false);
  }, [finishDrag]);

  const handlePointerCancel = useCallback(() => {
    // pointercancel : annulation du drag sans persistance + reset des gestes.
    cancelGesture();
    finishDrag(true);
  }, [cancelGesture, finishDrag]);

  const openSettingsWindow = useCallback(() => {
    void tauriInvoke("dispatch_workflow_action", {
      actionId: "open_settings_window",
    }).catch(() => {});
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
      console.warn("[Pill] Failed to activate notification", error);
    }
  }, [clearLatest, dismissNotification, handleClickOutside]);

  useWorkflowEvents(useCallback((action) => {
    if (action.id === "toggle_expand") {
      if (isExpanded) {
        handleClickOutside();
      } else {
        setExpandedViewMode("app_with_pet_sidebar");
        expandPill();
      }
      return;
    }
    if (action.id === "open_media_tab") {
      setExpandedViewMode("app_with_pet_sidebar");
      expandPill();
      setActiveTab("media");
      return;
    }
    if (action.id === "open_notifications_tab") {
      setExpandedViewMode("app_with_pet_sidebar");
      expandPill();
      setActiveTab("notifications");
      return;
    }
    if (action.id === "open_pet_tab") {
      setExpandedViewMode("pet_only");
      expandPill();
      return;
    }
    if (action.id === "toggle_desktop_pet") {
      handleToggleDesktopMode();
      return;
    }
    if (action.id === "open_settings_tab") { collapsePill(); }
  }, [collapsePill, expandPill, handleClickOutside, handleToggleDesktopMode, isExpanded]));

  useEffect(() => {
    if (!isExpanded) return;
    const onDocClick = (e: MouseEvent) => { if (containerRef.current && !containerRef.current.contains(e.target as Node)) collapsePill(); };
    const timer = setTimeout(() => { document.addEventListener("click", onDocClick); window.addEventListener("blur", collapsePill); }, 250);
    return () => { clearTimeout(timer); document.removeEventListener("click", onDocClick); window.removeEventListener("blur", collapsePill); };
  }, [isExpanded, collapsePill]);

  const collapsedAriaLabel = `Sakura Island. ${time}.${notifications.length > 0 ? ` ${notifications.length} notification${notifications.length === 1 ? "" : "s"}.` : ""}`;
  const rawOpacity = (appSettings.appearance.opacity ?? 94) / 100;
  const userAlpha = Math.max(0.25, Math.min(1, rawOpacity));
  const borderAlpha = Math.max(0.18, Math.min(0.42, userAlpha * 0.36)).toFixed(2);
  const surfaceBg = isBooting && bootPhase === "dot"
    ? "rgba(236, 72, 153, 0.96)"
    : isExpanded
    ? `rgba(255, 250, 253, ${Math.min(0.98, userAlpha + 0.03).toFixed(2)})`
    : `rgba(255, 251, 253, ${Math.min(0.96, userAlpha).toFixed(2)})`;

  return (
    <>
      <ScreenReaderLiveRegions polite={politeAnnouncement} assertive={assertiveAnnouncement} />
      <motion.div
        ref={containerRef}
        className={`relative select-none ${isExpanded ? "cursor-default" : "cursor-pointer"}`}
        role={isExpanded ? "dialog" : "button"}
        tabIndex={isExpanded ? -1 : 0} aria-modal={isExpanded ? "true" : undefined} aria-expanded={isExpanded}
        aria-label={isExpanded ? "Sakura Island - Expanded" : collapsedAriaLabel}
        title={isExpanded ? undefined : "Cliquer pour ouvrir • Cliquer sur les yeux pour ton compagnon"}
        style={{
          marginTop: pillTopOffset,
          transformOrigin: "top center",
          overflow: "hidden",
          backgroundColor: surfaceBg,
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          borderTop: isNotch ? "none" : `1px solid rgba(236, 72, 153, ${borderAlpha})`,
          borderLeft: `1px solid rgba(236, 72, 153, ${borderAlpha})`,
          borderRight: `1px solid rgba(236, 72, 153, ${borderAlpha})`,
          borderBottom: `1px solid rgba(236, 72, 153, ${borderAlpha})`,
          boxShadow: visualState === "peek"
            ? "none"
            : isExpanded
            ? (isNotch
                ? "inset 0 -1px 0 0 rgba(255, 255, 255, 0.85)"
                : "inset 0 1px 0 0 rgba(255, 255, 255, 0.92)")
            : (isNotch
                ? "inset 0 -1px 0 0 rgba(255, 255, 255, 0.78)"
                : "inset 0 1px 0 0 rgba(255, 255, 255, 0.88)"),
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
        transition={reducedMotion ? { duration: 0.1 } : isBooting ? springConfig.snappy : isExpanded ? springConfig.appleExpand : springConfig.appleCollapse}
        whileTap={!isExpanded ? { scale: 0.965, originY: 0, transition: { duration: 0.08 } } : undefined}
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
          if (dragJustEndedRef.current) return;
          if (!showIncomingToast && !showBluetoothToast && !showVolumeToast) {
            if (!isExpanded) {
              setExpandedViewMode("app_with_pet_sidebar");
            }
            togglePill();
          }
        }}
        onKeyDown={(e) => {
          // Pill repliée (role=button) : Entrée/Espace déclenchent la MÊME action
          // que le clic. On ignore les events remontant des contrôles internes.
          if (isExpanded || e.target !== e.currentTarget) return;
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          if (dragJustEndedRef.current) return;
          if (!showIncomingToast && !showBluetoothToast && !showVolumeToast) {
            setExpandedViewMode("app_with_pet_sidebar");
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
              ? `radial-gradient(120% 90% at 18% 0%, ${hexToRgba(effectiveAccent, useAlbumAccent && albumAccent ? 0.16 : 0.12)} 0%, rgba(252, 231, 243, 0.35) 50%, transparent 80%)`
              : hasMediaPlaying && useAlbumAccent && albumAccent
              ? `radial-gradient(100% 100% at 30% 50%, ${hexToRgba(effectiveAccent, 0.14)} 0%, transparent 72%)`
              : "radial-gradient(100% 100% at 50% 0%, rgba(244, 114, 182, 0.12) 0%, transparent 72%)",
          }}
        />
        {!isNotch && visualState !== "peek" && (
          <div className="absolute inset-x-4 top-0 h-[1px] pointer-events-none" style={{ background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.95) 50%, transparent 100%)" }} />
        )}
        <AnimatePresence initial={false}>
          {showIncomingToast && latestNotification ? (
            <div className="sakura-light-panel absolute inset-0">
              <NotificationToast key={`toast-${latestNotification.id}`} notification={latestNotification} phase={notificationPhase} reducedMotion={reducedMotion} onDismiss={() => { clearLatest(); dismissNotification(latestNotification.id); }} onActivate={handleActivateNotification} />
            </div>
          ) : showBluetoothToast && bluetoothToast ? (
            <BluetoothToast key={`bt-${bluetoothToast.id}`} device={bluetoothToast} onDismiss={dismissBluetoothToast} />
          ) : showVolumeToast && volumeHud ? (
            <VolumeHudToast key="live-volume-hud" volume={volumeHud} accentColor={effectiveAccent} />
          ) : !isBooting && !isExpanded ? (
            <PillCollapsed
              key="pill-collapsed"
              toggleRef={pillToggleRef}
              time={time}
              date={showIdleClockDate ? shortDateStr : null}
              showClock={showIdleClock}
              isHovering={isHovering}
              isPeeking={visualState === "peek"}
              isSleeping={isMascotSleeping}
              petSpecies={petStore.activePet?.species ?? "cat"}
              petName={petStore.activePet?.name ?? null}
              eyeGlance={cursorGlance}
              isPetOutside={desktopState.isOutside}
              isPetExploring={Boolean(desktopState.expedition?.active)}
              onEyesClick={handleOpenPetFullView}
              onRecallPet={
                desktopState.expedition?.active
                  ? handleCancelExpedition
                  : handleToggleDesktopMode
              }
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
          {isExpanded && expandedViewMode === "pet_only" && (
            <motion.div
              key="pet-full-studio-wrapper"
              className="absolute inset-0 flex flex-col px-3.5 pt-2 pb-2.5"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -8 }}
              transition={{ duration: reducedMotion ? 0.08 : 0.18 }}
            >
              <PetStudioView
                store={petStore.store}
                activePet={petStore.activePet}
                refugePets={petStore.refugePets}
                lastUnlocks={petStore.lastUnlocks}
                onClearLastUnlocks={petStore.clearLastUnlocks}
                desktopState={desktopState}
                glance={cursorGlance}
                currentTrack={mediaSession.media}
                soundOptions={petSoundOptions}
                reducedMotion={reducedMotion}
                onToggleSoundMute={handleTogglePetSoundMute}
                onBackToApp={handleOpenAppWithSidebar}
                onClose={handleClickOutside}
                onDragStart={handlePointerDown}
                onAdoptPet={petStore.adoptPet}
                onSelectFromRefuge={petStore.selectPetFromRefuge}
                onSendToRefuge={petStore.sendActivePetToRefuge}
                onRenamePet={petStore.renamePet}
                onUpdatePetGender={petStore.updatePetGender}
                onUpdateRoom={petStore.updateActivePetRoom}
                onFeedPet={petStore.feedActivePet}
                onPetAction={petStore.recordPetting}
                onPlayAction={petStore.recordPlay}
                onDiscardInventoryItem={petStore.removeInventoryItem}
                onToggleDesktopMode={handleToggleDesktopMode}
                onStartExpedition={handleStartExpedition}
                onCancelExpedition={handleCancelExpedition}
                onThrowItemOnDesktop={handleThrowItemOnDesktop}
              />
            </motion.div>
          )}
          {isExpanded && expandedViewMode === "app_with_pet_sidebar" && (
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
              restoreFocusRef={pillToggleRef}
              onDragStart={handlePointerDown}
              onOpenSettingsWindow={openSettingsWindow}
              swipeHandlers={gestureHandlers}
              petSidebar={
                <PetMiniCard
                  pet={petStore.activePet}
                  mood={miniPetMood}
                  glance={cursorGlance}
                  isOutside={desktopState.isOutside}
                  isExploring={Boolean(desktopState.expedition?.active)}
                  reducedMotion={reducedMotion}
                  onOpenFullPetView={handleOpenPetFullView}
                  onToggleDesktopMode={handleToggleDesktopMode}
                  onPet={handleMiniCardPet}
                />
              }
            />
          )}
        </AnimatePresence>
        {contextMenu.isOpen && (
          <div className="fixed inset-0 z-[120]" onClick={closeContextMenu}>
            <div className="absolute min-w-[168px] rounded-2xl border border-pink-300/60 bg-white/95 backdrop-blur-md p-1.5 shadow-lg" style={{ left: contextMenu.x, top: contextMenu.y }}>
              <button className="w-full text-left text-[11px] font-medium text-[#2A1823] px-2.5 py-1.5 rounded-xl hover:bg-pink-100/80" onClick={() => { handleOpenPetFullView(); closeContextMenu(); }}>🌸 Mon Compagnon</button>
              <button className="w-full text-left text-[11px] font-medium text-[#2A1823] px-2.5 py-1.5 rounded-xl hover:bg-pink-100/80" onClick={() => { handleToggleDesktopMode(); closeContextMenu(); }}>{desktopState.isOutside ? "🏠 Rentrer l'animal" : "🖥️ Sortir sur l'écran"}</button>
              <button className="w-full text-left text-[11px] font-medium text-[#2A1823] px-2.5 py-1.5 rounded-xl hover:bg-pink-100/80" onClick={() => { if (!isExpanded) setExpandedViewMode("app_with_pet_sidebar"); togglePill(); closeContextMenu(); }}>{isExpanded ? "Réduire" : "Déplier l'app"}</button>
              <button className="w-full text-left text-[11px] font-medium text-[#2A1823] px-2.5 py-1.5 rounded-xl hover:bg-pink-100/80" onClick={() => { openSettingsWindow(); closeContextMenu(); }}>Réglages...</button>
              {Math.abs(horizontalOffset) > 2 && (
                <button className="w-full text-left text-[11px] font-semibold text-pink-600 hover:text-pink-700 px-2.5 py-1.5 rounded-xl hover:bg-pink-100/80" onClick={() => { updateHorizontalOffset(0, true); closeContextMenu(); }}>Recentrer au milieu</button>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </>
  );
}
