import { useState, useEffect, useCallback, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { platformApi } from "../lib/platform";
import { useAdaptivePolling } from "./useAdaptivePolling";
import { useGracefulDegradation } from "./useGracefulDegradation";

// =============================================================================
// Types
// =============================================================================

export interface SystemNotification {
  id: number;
  appName: string;
  title: string;
  body: string;
  timestamp: number;  // Unix timestamp in milliseconds
  aumid?: string;     // App User Model ID for direct activation
  icon?: string;      // Native PNG data URI; undefined uses the app-initial fallback
}

interface NotificationEventPayload {
  id: number;
  app_name: string;
  title: string;
  body: string;
  timestamp: number;
  aumid: string | null;
  icon: string | null;
}

function mapNotificationPayload(n: NotificationEventPayload): SystemNotification {
  return {
    id: n.id,
    appName: n.app_name,
    title: n.title,
    body: n.body,
    timestamp: n.timestamp,
    aumid: n.aumid ?? undefined,
    icon: n.icon ?? undefined,
  };
}

// Animation phase for notification flow
export type NotificationPhase = "idle" | "incoming" | "absorbing" | "showing";

interface UseNotificationsReturn {
  notifications: SystemNotification[];
  history: SystemNotification[];
  hasAccess: boolean;
  isLoading: boolean;
  latestNotification: SystemNotification | null;
  notificationPhase: NotificationPhase;
  isNewNotification: boolean;  // True when a new notification just arrived (for pulse animation)
  dismissNotification: (id: number) => Promise<boolean>;
  refresh: () => Promise<void>;
  clearLatest: () => void;
  clearHistory: () => void;
}

// =============================================================================
// Hook
// =============================================================================

/** Fallback poll interval (ms) when not using real-time events; only used if backend doesn't emit notification-changed. */
const FALLBACK_POLL_MS = 3_000;
const NOTIFICATION_HISTORY_KEY = "obsidian_notification_history_v1";
const LEGACY_NOTIFICATION_HISTORY_KEY = "pillar_notification_history_v1";
const MAX_NOTIFICATION_HISTORY = 200;
const MAX_TRACKED_NOTIFICATION_IDS = 1024;
/**
 * Conservative byte budget for the persisted history, well under the usual
 * localStorage quota. Native icon data URIs dominate the byte cost, so they
 * are stripped oldest-first before any history entry is dropped.
 */
export const MAX_HISTORY_PERSIST_BYTES = 1024 * 1024;

interface BoundedIdCache {
  members: Set<number>;
  order: number[];
}

function hasBoundedId(cache: BoundedIdCache, id: number): boolean {
  return cache.members.has(id);
}

function addBoundedId(cache: BoundedIdCache, id: number): boolean {
  if (cache.members.has(id)) return false;
  cache.members.add(id);
  cache.order.push(id);
  while (cache.order.length > MAX_TRACKED_NOTIFICATION_IDS) {
    const oldest = cache.order.shift();
    if (oldest !== undefined) cache.members.delete(oldest);
  }
  return true;
}

function removeBoundedId(cache: BoundedIdCache, id: number): void {
  cache.members.delete(id);
  const index = cache.order.indexOf(id);
  if (index >= 0) cache.order.splice(index, 1);
}

/** UTF-8 byte length of a string, without relying on TextEncoder. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      // Surrogate pair -> 4 bytes; skip the low surrogate.
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Serializes history (newest first) within a byte budget.
 *
 * Icons dominate the byte cost, so they are stripped oldest-first in a single
 * pass (using their exact serialized cost instead of re-serializing per
 * icon); entries are only dropped once no icon remains. Quota pressure thus
 * never wipes every icon at once — the newest icons survive.
 */
export function serializeHistoryBounded(
  entries: SystemNotification[],
  maxBytes: number
): string {
  const items = entries.map((n) => ({ ...n }));
  let serialized = JSON.stringify(items);
  let bytes = utf8ByteLength(serialized);
  if (bytes <= maxBytes) return serialized;

  // Exact serialized cost of an `icon` property: `,"icon":` + quoted value.
  const iconCost = (n: SystemNotification): number =>
    n.icon === undefined ? 0 : 8 + utf8ByteLength(JSON.stringify(n.icon));

  let projected = bytes;
  const stripIcons = new Set<number>();
  for (let i = items.length - 1; i >= 0 && projected > maxBytes; i--) {
    const cost = iconCost(items[i]);
    if (cost === 0) continue;
    stripIcons.add(i);
    projected -= cost;
  }
  if (stripIcons.size > 0) {
    for (const index of stripIcons) {
      const { icon: _icon, ...rest } = items[index];
      items[index] = rest;
    }
    serialized = JSON.stringify(items);
    bytes = utf8ByteLength(serialized);
    if (bytes <= maxBytes) return serialized;
  }

  // Text alone still exceeds the budget: drop oldest entries until it fits.
  while (items.length > 1 && bytes > maxBytes) {
    items.pop();
    serialized = JSON.stringify(items);
    bytes = utf8ByteLength(serialized);
  }
  return serialized;
}

export function useNotifications(pollInterval = FALLBACK_POLL_MS): UseNotificationsReturn {
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [history, setHistory] = useState<SystemNotification[]>([]);
  const [hasAccess, setHasAccess] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [latestNotification, setLatestNotification] = useState<SystemNotification | null>(null);
  const [notificationPhase, setNotificationPhase] = useState<NotificationPhase>("idle");
  const [isNewNotification, setIsNewNotification] = useState(false);
  
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isPendingRef = useRef(false);
  const pendingEventsRef = useRef<Map<number, SystemNotification>>(new Map());
  const seenNotificationIdsRef = useRef<BoundedIdCache>({ members: new Set(), order: [] });
  const dismissedIdsRef = useRef<BoundedIdCache>({ members: new Set(), order: [] });
  const hasInitializedSeenRef = useRef<boolean>(false);
  const latestTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const newNotificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notificationPhaseRef = useRef<NotificationPhase>(notificationPhase);
  notificationPhaseRef.current = notificationPhase;
  const isMountedRef = useRef(true);
  const { handleError, clearError, registerRetryHandler } = useGracefulDegradation({
    maxRetries: 3,
    retryDelay: 1500,
  });

  const upsertHistory = useCallback((incoming: SystemNotification[], onlyExisting = false) => {
    if (incoming.length === 0) return;
    setHistory((prev) => {
      const map = new Map<number, SystemNotification>();
      prev.forEach((n) => map.set(n.id, n));
      incoming.forEach((n) => {
        const existing = map.get(n.id);
        if (onlyExisting && !existing) return;
        map.set(n.id, { ...existing, ...n, icon: n.icon ?? existing?.icon });
      });
      const merged = Array.from(map.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_NOTIFICATION_HISTORY);
      return merged;
    });
  }, []);

  // Adaptive polling for reduced CPU usage (for fallback polling)
  const { activityLevel, isDeepSleep, triggerActivity, getCurrentInterval, resetIdleTimer } = useAdaptivePolling({
    baseInterval: pollInterval,
    activeInterval: Math.max(1500, pollInterval / 2),
    idleThreshold: 30000,
    // Idle polls at baseInterval * 3; deep sleep must stay slower (monotonic)
    // so it never polls more often than the idle state.
    deepSleepInterval: pollInterval * 4,
    deepSleepThreshold: 300000,
  });

  // Check notification access
  const checkAccess = useCallback(async () => {
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.notifications) {
        setHasAccess(false);
        return false;
      }
      const result = await platformApi.checkNotificationAccess();
      if (result !== null) {
        setHasAccess(result);
      }
      clearError("notification_access");
      return result ?? false;
    } catch (e) {
      handleError("notification_access", e instanceof Error ? e : "Failed to check notification access");
      return false;
    }
  }, [clearError, handleError]);

  // Trigger notification toast animation sequence for a new notification
  const triggerNotificationAnimation = useCallback((notification: SystemNotification) => {
    setLatestNotification(notification);
    setIsNewNotification(true);

    // Clear any existing timeouts
    if (latestTimeoutRef.current) clearTimeout(latestTimeoutRef.current);
    if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current);
    if (newNotificationTimeoutRef.current) clearTimeout(newNotificationTimeoutRef.current);

    // Phase 1: Incoming - toast appears below pill (3.5 seconds for readability)
    setNotificationPhase("incoming");

    // Phase 2: Absorbing - toast shrinks and moves into pill badge (400ms)
    phaseTimeoutRef.current = setTimeout(() => {
      setNotificationPhase("absorbing");

      // Phase 3: Showing - badge visible in pill, toast fully gone
      phaseTimeoutRef.current = setTimeout(() => {
        setNotificationPhase("showing");
        setLatestNotification(null);  // Clear toast, badge stays
      }, 400);
    }, 3500);

    // Clear "new notification" pulse after full animation completes
    newNotificationTimeoutRef.current = setTimeout(() => {
      setIsNewNotification(false);
    }, 4200);

  }, []);

  // Fetch notifications (with in-flight guard)
  const fetchNotifications = useCallback(async () => {
    if (!isMountedRef.current) return;
    if (isPendingRef.current) return; // Skip if previous request still in-flight

    if (!hasAccess) {
      const access = await checkAccess();
      if (!access) {
        setIsLoading(false);
        return;
      }
    }

    isPendingRef.current = true;
    pendingEventsRef.current.clear();
    try {
      const result = await platformApi.getNotifications();

      if (result) {
        const mapped = result
          .map(n => ({
            id: n.id,
            appName: n.app_name,
            title: n.title,
            body: n.body,
            timestamp: n.timestamp,
            aumid: n.aumid ?? undefined,
            icon: n.icon ?? undefined,
          }))
          .filter(n => !hasBoundedId(dismissedIdsRef.current, n.id))
          .sort((a, b) => b.id - a.id);

        // Track IDs, not a high-water mark: COM and watcher delivery order is
        // not guaranteed. Initial Action Center entries are marked as seen so
        // they cannot animate on a later poll.
        if (mapped.length > 0) {
          const newest = mapped[0];
          if (!hasInitializedSeenRef.current) {
            hasInitializedSeenRef.current = true;
            const newestIsNew = !hasBoundedId(seenNotificationIdsRef.current, newest.id);
            mapped.forEach(n => addBoundedId(seenNotificationIdsRef.current, n.id));
            if (newestIsNew && Date.now() - newest.timestamp < 8000) {
              triggerNotificationAnimation(newest);
            }
          } else {
            const unseen = mapped.filter(
              n => !hasBoundedId(seenNotificationIdsRef.current, n.id)
            );
            mapped.forEach(n => addBoundedId(seenNotificationIdsRef.current, n.id));
            if (unseen.length > 0 && Date.now() - unseen[0].timestamp < 8000) {
              triggerNotificationAnimation(unseen[0]);
            }
          }
        } else if (!hasInitializedSeenRef.current) {
          hasInitializedSeenRef.current = true;
        }

        // Update phase based on notification count
        if (mapped.length === 0 && notificationPhaseRef.current === "showing") {
          setNotificationPhase("idle");
        }

        // Preserve only events that arrived while this fetch was in flight;
        // older local entries remain subordinate to the backend snapshot.
        const pendingEvents = new Map(pendingEventsRef.current);
        pendingEventsRef.current.clear();
        setNotifications(prev => {
          const previousById = new Map(prev.map(n => [n.id, n]));
          const merged: SystemNotification[] = mapped.map(n => {
            const pending = pendingEvents.get(n.id);
            return {
              ...n,
              ...(pending ?? {}),
              icon: pending?.icon ?? n.icon ?? previousById.get(n.id)?.icon,
            };
          });
          const mergedIds = new Set(merged.map(n => n.id));
          pendingEvents.forEach((pending, id) => {
            if (hasBoundedId(dismissedIdsRef.current, id)) return;
            if (!mergedIds.has(id)) {
              merged.push({
                ...pending,
                icon: pending.icon ?? previousById.get(id)?.icon,
              });
            }
          });
          return merged.sort((a, b) => b.id - a.id).slice(0, 10);
        });
        setLatestNotification(prev => {
          if (!prev) return prev;
          const updated = pendingEvents.get(prev.id)
            ?? mapped.find(n => n.id === prev.id);
          return updated
            ? { ...prev, ...updated, icon: updated.icon ?? prev.icon }
            : prev;
        });
        upsertHistory(mapped);
      }
      clearError("notifications_fetch");
    } catch (e) {
      handleError("notifications_fetch", e instanceof Error ? e : "Failed to fetch notifications");
    } finally {
      isPendingRef.current = false;
      setIsLoading(false);
    }
  }, [hasAccess, checkAccess, clearError, handleError, triggerNotificationAnimation, upsertHistory]);

  useEffect(() => {
    return registerRetryHandler("notifications_fetch", async () => {
      await fetchNotifications();
    });
  }, [fetchNotifications, registerRetryHandler]);

  useEffect(() => {
    return registerRetryHandler("notification_access", async () => {
      await checkAccess();
    });
  }, [checkAccess, registerRetryHandler]);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchNotifications();
  }, [fetchNotifications]);

  // Dismiss notification
  const dismissNotification = useCallback(async (id: number) => {
    addBoundedId(dismissedIdsRef.current, id);
    pendingEventsRef.current.delete(id);
    // Mark user as active
    triggerActivity();
    try {
      const caps = await platformApi.getCapabilities();
      if (!caps.notifications) {
        removeBoundedId(dismissedIdsRef.current, id);
        return false;
      }
      await platformApi.dismissNotification(id);
      clearError("notifications_dismiss");
    } catch (e) {
      removeBoundedId(dismissedIdsRef.current, id);
      handleError("notifications_dismiss", e instanceof Error ? e : "Failed to dismiss notification");
      // Backend refused or failed: leave the item in place so this list stays
      // in sync with Windows Action Center instead of the entry silently
      // resurrecting on the next poll.
      return false;
    }
    setNotifications(prev => {
      const updated = prev.filter(n => n.id !== id);
      // If all notifications cleared, return to idle
      if (updated.length === 0) {
        setNotificationPhase("idle");
      }
      return updated;
    });
    if (latestNotification?.id === id) {
      setLatestNotification(null);
    }
    return true;
  }, [clearError, handleError, latestNotification, triggerActivity]);

  const latestNotificationRef = useRef<SystemNotification | null>(latestNotification);
  latestNotificationRef.current = latestNotification;
  const notificationPhaseRefLocal = useRef(notificationPhase);
  notificationPhaseRefLocal.current = notificationPhase;
  const historyHydratedRef = useRef(false);

  // Clear latest notification (user dismissed toast early)
  const clearLatest = useCallback(() => {
    setLatestNotification(null);
    if (latestTimeoutRef.current) {
      clearTimeout(latestTimeoutRef.current);
      latestTimeoutRef.current = null;
    }
    if (phaseTimeoutRef.current) {
      clearTimeout(phaseTimeoutRef.current);
      phaseTimeoutRef.current = null;
    }
    if (newNotificationTimeoutRef.current) {
      clearTimeout(newNotificationTimeoutRef.current);
      newNotificationTimeoutRef.current = null;
    }

    // Skip to showing phase (badge still visible)
    const phase = notificationPhaseRefLocal.current;
    if (phase === "incoming" || phase === "absorbing") {
      setNotificationPhase("showing");
    }
  }, []);

  // Initial access check
  useEffect(() => {
    checkAccess();
  }, [checkAccess]);

  useEffect(() => {
    try {
      const raw =
        localStorage.getItem(NOTIFICATION_HISTORY_KEY) ??
        localStorage.getItem(LEGACY_NOTIFICATION_HISTORY_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Validate per-item shape so a corrupt entry doesn't crash list rendering.
          const valid: SystemNotification[] = [];
          for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            const n = item as Record<string, unknown>;
            if (
              typeof n.id !== "number" ||
              typeof n.appName !== "string" ||
              typeof n.title !== "string" ||
              typeof n.body !== "string" ||
              typeof n.timestamp !== "number"
            ) continue;
            valid.push({
              id: n.id,
              appName: n.appName,
              title: n.title,
              body: n.body,
              timestamp: n.timestamp,
              aumid: typeof n.aumid === "string" ? n.aumid : undefined,
              icon: typeof n.icon === "string" ? n.icon : undefined,
            });
          }
          setHistory(valid.slice(0, MAX_NOTIFICATION_HISTORY));
        }
      }
    } catch {
      // ignore malformed history cache
    } finally {
      historyHydratedRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!historyHydratedRef.current) return;
    const trimmed = history.slice(0, MAX_NOTIFICATION_HISTORY);
    try {
      localStorage.setItem(
        NOTIFICATION_HISTORY_KEY,
        serializeHistoryBounded(trimmed, MAX_HISTORY_PERSIST_BYTES)
      );
    } catch {
      // Storage may still refuse the write (quota shared with other keys).
      // Last resort: persist the text history without any icons; current-session
      // icons remain in memory.
      try {
        const withoutIcons = trimmed.map(({ icon: _icon, ...notification }) => notification);
        localStorage.setItem(NOTIFICATION_HISTORY_KEY, JSON.stringify(withoutIcons));
      } catch {
        // ignore storage errors
      }
    }
  }, [history]);

  const unlistenChangedRef = useRef<(() => void) | null>(null);
  const unlistenAddedRef = useRef<(() => void) | null>(null);
  const unlistenIconRef = useRef<(() => void) | null>(null);

  // Start polling function
  const startPolling = useCallback(() => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    // Use adaptive polling interval
    const interval = getCurrentInterval();
    pollIntervalRef.current = setInterval(() => {
      if (isMountedRef.current) fetchNotifications();
    }, interval);
  }, [getCurrentInterval, fetchNotifications]);

  // Stop polling function
  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  // Volatile callbacks mirrored into refs (same idiom as notificationPhaseRef
  // above) so the subscription effect below can stay mount-only: activity-level
  // or access changes must not tear down and recreate every listener, which
  // opened event-loss windows between cleanup and re-subscription.
  const fetchNotificationsRef = useRef(fetchNotifications);
  fetchNotificationsRef.current = fetchNotifications;
  const triggerNotificationAnimationRef = useRef(triggerNotificationAnimation);
  triggerNotificationAnimationRef.current = triggerNotificationAnimation;
  const upsertHistoryRef = useRef(upsertHistory);
  upsertHistoryRef.current = upsertHistory;
  const startPollingRef = useRef(startPolling);
  startPollingRef.current = startPolling;
  const stopPollingRef = useRef(stopPolling);
  stopPollingRef.current = stopPolling;
  const resetIdleTimerRef = useRef(resetIdleTimer);
  resetIdleTimerRef.current = resetIdleTimer;

  // Refetch when access is granted after mount, without re-subscribing listeners.
  const prevHasAccessRef = useRef(hasAccess);
  useEffect(() => {
    if (hasAccess && !prevHasAccessRef.current) {
      fetchNotificationsRef.current();
    }
    prevHasAccessRef.current = hasAccess;
  }, [hasAccess]);

  // Real-time: listen for Windows notification events from backend; fallback poll as backup.
  // Uses a per-effect `cancelled` flag so React 18 StrictMode double-mounts never leak listeners.
  useEffect(() => {
    let cancelled = false;
    isMountedRef.current = true;

    fetchNotificationsRef.current();

    // Only notification-added may animate a toast. notification-icon updates
    // existing entries after native extraction and can never resurrect one.
    const handleNotificationEvent = (n: NotificationEventPayload, isNew: boolean) => {
      if (cancelled || !isMountedRef.current || hasBoundedId(dismissedIdsRef.current, n.id)) return;
      const mapped = mapNotificationPayload(n);
      const isUnseen = isNew && addBoundedId(seenNotificationIdsRef.current, mapped.id);
      const pending = pendingEventsRef.current.get(mapped.id);
      if (isPendingRef.current && (isNew || pending)) {
        pendingEventsRef.current.set(mapped.id, {
          ...(pending ?? {}),
          ...mapped,
          icon: mapped.icon ?? pending?.icon,
        });
      }

      setNotifications(prev => {
        if (prev.some(p => p.id === mapped.id)) {
          return prev.map(p => p.id === mapped.id
            ? { ...p, ...mapped, icon: mapped.icon ?? p.icon }
            : p
          );
        }
        return isNew ? [mapped, ...prev].slice(0, 10) : prev;
      });
      setLatestNotification(prev => prev?.id === mapped.id
        ? { ...prev, ...mapped, icon: mapped.icon ?? prev.icon }
        : prev
      );
      upsertHistoryRef.current([mapped], !isNew);

      if (isUnseen && Date.now() - mapped.timestamp < 8000) {
        triggerNotificationAnimationRef.current(mapped);
      }
    };

    listen<NotificationEventPayload>("notification-added", (event) => {
      handleNotificationEvent(event.payload, true);
    }).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      unlistenAddedRef.current = fn;
    }).catch(() => {});

    listen<NotificationEventPayload>("notification-icon", (event) => {
      handleNotificationEvent(event.payload, false);
    }).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      unlistenIconRef.current = fn;
    }).catch(() => {});

    // Fallback: generic change event (for removals, or if interception failed)
    listen("notification-changed", () => {
      if (cancelled || !isMountedRef.current) return;
      fetchNotificationsRef.current();
    }).then((fn) => {
      if (cancelled) {
        fn();
        return;
      }
      unlistenChangedRef.current = fn;
    }).catch(() => {});

    const onVisibilityChange = () => {
      if (cancelled || !isMountedRef.current) return;

      if (document.hidden) {
        stopPollingRef.current();
      } else {
        resetIdleTimerRef.current();
        fetchNotificationsRef.current();
        startPollingRef.current();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      stopPollingRef.current();
      if (latestTimeoutRef.current) clearTimeout(latestTimeoutRef.current);
      if (phaseTimeoutRef.current) clearTimeout(phaseTimeoutRef.current);
      if (newNotificationTimeoutRef.current) clearTimeout(newNotificationTimeoutRef.current);
      unlistenChangedRef.current?.();
      unlistenChangedRef.current = null;
      unlistenAddedRef.current?.();
      unlistenAddedRef.current = null;
      unlistenIconRef.current?.();
      unlistenIconRef.current = null;
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
    // Mount-only: volatile callbacks are read through refs (see above).
  }, []);

  // Restart polling when activity level or deep sleep state changes
  useEffect(() => {
    if (!document.hidden) {
      startPolling();
    }
  }, [activityLevel, isDeepSleep, startPolling]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    try {
      localStorage.removeItem(NOTIFICATION_HISTORY_KEY);
      localStorage.removeItem(LEGACY_NOTIFICATION_HISTORY_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  return {
    notifications,
    history,
    hasAccess,
    isLoading,
    latestNotification,
    notificationPhase,
    isNewNotification,
    dismissNotification,
    refresh,
    clearLatest,
    clearHistory,
  };
}
