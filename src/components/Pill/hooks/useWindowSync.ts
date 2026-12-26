/**
 * Dynamic Island Native Window Sizing & Hit-Test Synchronization Hook
 *
 * Coordinates:
 * 1. Target dimension calculation (getPillTargetStyle) across boot, idle, notification, and expanded states.
 * 2. Instant expansion (0ms): Resizes window and expands hit-test shape before animation begins.
 * 3. Delayed collapse (360ms / 380ms): Delays window truncation until Apple spring retraction completes.
 * 4. Monotonic sequence counter to eliminate race conditions on rapid bounce interactions.
 * 5. Safe Tauri IPC communication with graceful browser/mock fallback.
 */

import { useEffect, useMemo, useRef, useCallback } from "react";
import { tauriInvoke } from "../../../lib/tauri";
import {
  pillDimensions,
  type PillVisualState as BasePillVisualState,
} from "../animations";

export interface HitTestShape {
  width: number;
  height: number;
  border_radius: number;
  top_offset: number;
}

export type PillVisualState = BasePillVisualState;
export type PillMode = "island" | "notch";

export interface PillTargetStyle {
  width: number;
  height: number;
  borderRadius: number;
  blur: number;
  shadow: number;
}

export interface PillDimensionOptions {
  hasMedia?: boolean;
  hasBattery?: boolean;
  hasNotifications?: boolean;
  hasPrivacy?: boolean;
  hasBothPrivacy?: boolean;
  hasDownload?: boolean;
  has12HourClock?: boolean;
  activeTab?: string;
  islandMode?: PillMode;
  customWidth?: number;
  customHeight?: number;
}

export const PILL_BASE_DIMENSIONS = pillDimensions;

/**
 * Computes exact target dimensions and styling tokens for a given visual state.
 * Fully compatible with test/simulation/framework/geometry-oracle.js and supports extended tab presets.
 */
export function getPillTargetStyle(
  state: PillVisualState | PillMode | string,
  options: PillDimensionOptions = {}
): PillTargetStyle {
  if (state === "peek") {
    const d = PILL_BASE_DIMENSIONS.peek;
    return {
      width: options.customWidth ?? d.width,
      height: options.customHeight ?? d.height,
      borderRadius: d.borderRadius,
      blur: 10,
      shadow: 0,
    };
  }

  if (state === "expanded") {
    if (options.activeTab === "pet_split") {
      const d = PILL_BASE_DIMENSIONS.expandedSplit;
      return {
        width: options.customWidth ?? d.width,
        height: options.customHeight ?? d.height,
        borderRadius: d.borderRadius,
        blur: 20,
        shadow: 0,
      };
    }
    if (options.activeTab === "pet_full") {
      const d = PILL_BASE_DIMENSIONS.expandedPet;
      return {
        width: options.customWidth ?? d.width,
        height: options.customHeight ?? d.height,
        borderRadius: d.borderRadius,
        blur: 20,
        shadow: 0,
      };
    }
    if (options.activeTab === "media_tall") {
      return { width: 420, height: 280, borderRadius: 28, blur: 20, shadow: 0 };
    }
    if (options.activeTab === "notifications_compact") {
      return { width: 420, height: 220, borderRadius: 28, blur: 20, shadow: 0 };
    }
    const d = PILL_BASE_DIMENSIONS.expanded;
    return {
      width: options.customWidth ?? d.width,
      height: options.customHeight ?? d.height,
      borderRadius: d.borderRadius,
      blur: 20,
      shadow: 0,
    };
  }

  if (state === "notification") {
    const d = PILL_BASE_DIMENSIONS.notification;
    return {
      width: options.customWidth ?? d.width,
      height: options.customHeight ?? d.height,
      borderRadius: d.borderRadius,
      blur: 18,
      shadow: 0,
    };
  }

  if (state === "bluetooth") {
    const d = PILL_BASE_DIMENSIONS.bluetoothToast;
    return {
      width: options.customWidth ?? d.width,
      height: options.customHeight ?? d.height,
      borderRadius: d.borderRadius,
      blur: 18,
      shadow: 0,
    };
  }

  if (state === "volume_hud") {
    const d = PILL_BASE_DIMENSIONS.volumeHud;
    return {
      width: options.customWidth ?? d.width,
      height: options.customHeight ?? d.height,
      borderRadius: d.borderRadius,
      blur: 16,
      shadow: 0,
    };
  }

  const base = PILL_BASE_DIMENSIONS.idle;
  let extraWidth = 0;

  if (options.hasMedia) extraWidth += 32;
  if (options.hasBattery) extraWidth += 28;
  if (options.hasNotifications) extraWidth += 50;
  if (options.hasBattery && options.hasNotifications) extraWidth -= 2;
  if (options.hasPrivacy) extraWidth += options.hasBothPrivacy ? 38 : 26;
  if (options.hasDownload) extraWidth += 46;
  if (options.has12HourClock) extraWidth += 28;

  return {
    width: options.customWidth ?? (base.width + extraWidth),
    height: options.customHeight ?? base.height,
    borderRadius: base.borderRadius,
    blur: 14,
    shadow: 0,
  };
}

export interface UseWindowSyncProps {
  isExpanded: boolean;
  isBooting?: boolean;
  bootPhase?: "dot" | "morph" | "complete";
  visualState?: PillVisualState;
  isHovering?: boolean;
  isNotch?: boolean;
  showMediaInIdle?: boolean;
  isNotificationTransitioning?: boolean;
  isShowingIncomingNotification?: boolean;
  hasNotifications?: boolean;
  hasBattery?: boolean;
  hasPrivacy?: boolean;
  hasBothPrivacy?: boolean;
  hasDownload?: boolean;
  has12HourClock?: boolean;
  activeTab?: string;
  topOffset?: number;
  reducedMotion?: boolean;
  autoSetClickThrough?: boolean;
  isHidden?: boolean;
  horizontalOffset?: number;
}

export interface UseWindowSyncReturn {
  targetStyle: PillTargetStyle;
  topOffset: number;
  idlePillWidth: number;
  isGrowing: boolean;
  syncHitTest: () => Promise<void>;
  resizeWindow: () => Promise<void>;
}

export function useWindowSync({
  isExpanded,
  isBooting = false,
  bootPhase = "complete",
  visualState: explicitVisualState,
  isHovering = false,
  isNotch = false,
  showMediaInIdle = false,
  isNotificationTransitioning = false,
  isShowingIncomingNotification = false,
  hasNotifications = false,
  hasBattery = false,
  hasPrivacy = false,
  hasBothPrivacy = false,
  hasDownload = false,
  has12HourClock = false,
  activeTab,
  topOffset: explicitTopOffset,
  reducedMotion = false,
  autoSetClickThrough = true,
  isHidden = false,
  horizontalOffset,
}: UseWindowSyncProps): UseWindowSyncReturn {
  const topOffset = explicitTopOffset ?? (isNotch ? 0 : 12);

  const visualState: PillVisualState =
    explicitVisualState ??
    (isExpanded
      ? "expanded"
      : isShowingIncomingNotification
      ? "notification"
      : isHovering
      ? "hover"
      : "idle");

  const targetStyle = useMemo<PillTargetStyle>(() => {
    if (isBooting) {
      if (bootPhase === "dot") {
        return {
          width: PILL_BASE_DIMENSIONS.boot.width,
          height: PILL_BASE_DIMENSIONS.boot.height,
          borderRadius: PILL_BASE_DIMENSIONS.boot.borderRadius,
          blur: 0,
          shadow: 0,
        };
      }
      return {
        width: PILL_BASE_DIMENSIONS.idle.width,
        height: PILL_BASE_DIMENSIONS.idle.height,
        borderRadius: PILL_BASE_DIMENSIONS.idle.borderRadius,
        blur: 14,
        shadow: 0,
      };
    }

    return getPillTargetStyle(visualState, {
      hasMedia: showMediaInIdle,
      hasBattery,
      hasNotifications,
      hasPrivacy,
      hasBothPrivacy,
      hasDownload,
      has12HourClock,
      activeTab,
      islandMode: isNotch ? "notch" : "island",
    });
  }, [isBooting, bootPhase, visualState, showMediaInIdle, hasBattery, hasNotifications, hasPrivacy, hasBothPrivacy, hasDownload, has12HourClock, activeTab, isNotch]);

  const idlePillWidth = useMemo(() => {
    return getPillTargetStyle("idle", {
      hasMedia: showMediaInIdle,
      hasBattery,
      hasNotifications,
      hasPrivacy,
      hasBothPrivacy,
      hasDownload,
      has12HourClock,
      islandMode: isNotch ? "notch" : "island",
    }).width;
  }, [showMediaInIdle, hasBattery, hasNotifications, hasPrivacy, hasBothPrivacy, hasDownload, has12HourClock, isNotch]);

  const prevWidthRef = useRef<number>(targetStyle.width);
  const isGrowing = targetStyle.width > prevWidthRef.current || isExpanded;
  const hitTestSeqRef = useRef<number>(0);

  const executeHitTestSync = useCallback(async () => {
    const seq = ++hitTestSeqRef.current;
    if (isHidden) {
      try {
        await tauriInvoke("set_hit_test_shape", {
          shape: { width: 0, height: 0, border_radius: 0, top_offset: 0 },
        });
      } catch {
        // Best effort IPC
      }
      return;
    }

    const hitWidth = visualState === "peek" ? Math.max(128, targetStyle.width) : targetStyle.width;
    const hitHeight = visualState === "peek" ? Math.max(16, targetStyle.height) : targetStyle.height;
    const shape: HitTestShape = {
      width: Math.max(0, hitWidth),
      height: Math.max(0, hitHeight),
      border_radius: Math.max(
        0,
        Math.min(
          visualState === "peek" ? 8 : targetStyle.borderRadius,
          Math.min(hitWidth, hitHeight) / 2
        )
      ),
      top_offset: topOffset,
    };
    try {
      if (seq !== hitTestSeqRef.current) return;
      await tauriInvoke("set_hit_test_shape", { shape });
    } catch {
      // Best effort IPC
    }
  }, [isHidden, targetStyle.width, targetStyle.height, targetStyle.borderRadius, topOffset, visualState]);

  const executeHitTestSyncRef = useRef(executeHitTestSync);
  executeHitTestSyncRef.current = executeHitTestSync;

  useEffect(() => {
    if (!autoSetClickThrough) return;
    const seq = ++hitTestSeqRef.current;

    if (isHidden) {
      void (async () => {
        try {
          await tauriInvoke("set_click_through", { ignore: true });
          if (seq !== hitTestSeqRef.current) return;
          await tauriInvoke("set_hit_test_shape", {
            shape: { width: 0, height: 0, border_radius: 0, top_offset: 0 },
          });
        } catch {
          // Best effort IPC
        }
      })();
    } else {
      void (async () => {
        try {
          await tauriInvoke("set_click_through", { ignore: false });
          if (seq !== hitTestSeqRef.current) return;
          await executeHitTestSyncRef.current();
        } catch {
          // Best effort IPC
        }
      })();
    }
  }, [autoSetClickThrough, isHidden]);

  useEffect(() => {
    if (isHidden) return;

    const growing = targetStyle.width > prevWidthRef.current || isExpanded;
    prevWidthRef.current = targetStyle.width;

    if (growing || reducedMotion) {
      void executeHitTestSync();
      return;
    }

    const timer = setTimeout(() => {
      void executeHitTestSync();
    }, 360);

    return () => clearTimeout(timer);
  }, [
    isHidden,
    targetStyle.width,
    targetStyle.height,
    targetStyle.borderRadius,
    topOffset,
    isExpanded,
    reducedMotion,
    executeHitTestSync,
  ]);

  const resizeSeqRef = useRef<number>(0);
  const resizeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInitialMountRef = useRef<boolean>(true);
  const horizontalOffsetRef = useRef<number | undefined>(horizontalOffset);
  horizontalOffsetRef.current = horizontalOffset;

  const executeWindowResize = useCallback(
    async (seq: number) => {
      if (isHidden || seq !== resizeSeqRef.current) return;

      const minW = PILL_BASE_DIMENSIONS.idle.width;
      const minH = PILL_BASE_DIMENSIONS.idle.height + topOffset;
      const w = Math.max(minW, targetStyle.width);
      const h = Math.max(minH, targetStyle.height + topOffset);

      try {
        await tauriInvoke("resize_and_center", {
          width: w,
          height: h,
          x_offset: horizontalOffsetRef.current,
        });
      } catch (err) {
        console.error("IPC resize_and_center error:", err);
      }
    },
    [isHidden, targetStyle.width, targetStyle.height, topOffset]
  );

  useEffect(() => {
    if (isHidden) {
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
        resizeTimeoutRef.current = null;
      }
      return;
    }

    const seq = ++resizeSeqRef.current;

    if (resizeTimeoutRef.current) {
      clearTimeout(resizeTimeoutRef.current);
      resizeTimeoutRef.current = null;
    }

    const isInitial = isInitialMountRef.current;
    isInitialMountRef.current = false;

    if (
      isInitial ||
      isExpanded ||
      isNotificationTransitioning ||
      targetStyle.width > idlePillWidth ||
      reducedMotion
    ) {
      void executeWindowResize(seq);
    } else {
      resizeTimeoutRef.current = setTimeout(() => {
        void executeWindowResize(seq);
      }, 380);
    }

    return () => {
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
        resizeTimeoutRef.current = null;
      }
    };
  }, [
    isHidden,
    targetStyle.width,
    targetStyle.height,
    topOffset,
    isExpanded,
    isNotificationTransitioning,
    idlePillWidth,
    reducedMotion,
    executeWindowResize,
  ]);

  return {
    targetStyle,
    topOffset,
    idlePillWidth,
    isGrowing,
    syncHitTest: executeHitTestSync,
    resizeWindow: () => executeWindowResize(resizeSeqRef.current),
  };
}
