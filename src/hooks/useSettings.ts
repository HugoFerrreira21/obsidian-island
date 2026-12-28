import { useState, useEffect, useCallback, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";
import { createLogger } from "../lib/logger";
import {
  type AppSettings,
  type DeepPartial,
  SETTINGS_DEFAULTS,
} from "../types/settings";

const logger = createLogger("useSettings");

export * from "../types/settings";

export interface UseSettingsReturn {
  settings: AppSettings;
  isLoaded: boolean;
  isSaving: boolean;
  saveError: string | null;
  updateSettings: (patch: DeepPartial<AppSettings>, debounceMs?: number) => Promise<void>;
  update: (patch: DeepPartial<AppSettings>, debounceMs?: number) => Promise<void>;
  resetSettings: () => Promise<void>;
  reload: () => Promise<void>;
}

interface PendingSave {
  /** Minimal patch applied on top of the latest persisted state. */
  patch: DeepPartial<AppSettings>;
  /** Full optimistic snapshot, used by the legacy save_settings fallback. */
  snapshot: AppSettings;
  revision: number;
  /** True for resetSettings: always overwrites the whole document. */
  full: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function deepMerge<T>(base: T, patch: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch as T) ?? base;
  }

  const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const key of Object.keys(patch)) {
    const patchValue = (patch as Record<string, unknown>)[key];
    if (patchValue === undefined) continue;
    const baseValue = (base as Record<string, unknown>)[key];
    if (isPlainObject(baseValue) && isPlainObject(patchValue)) {
      result[key] = deepMerge(baseValue, patchValue as DeepPartial<typeof baseValue>);
    } else {
      result[key] = patchValue;
    }
  }
  return result as T;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function diffLeaves(base: unknown, patch: unknown): unknown {
  if (isPlainObject(base) && isPlainObject(patch)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      const patchValue = patch[key];
      if (patchValue === undefined) continue;
      const baseValue = base[key];
      if (isPlainObject(baseValue) && isPlainObject(patchValue)) {
        const nested = diffLeaves(baseValue, patchValue);
        if (isPlainObject(nested) && Object.keys(nested).length > 0) {
          out[key] = nested;
        }
      } else if (stableStringify(baseValue) !== stableStringify(patchValue)) {
        out[key] = patchValue;
      }
    }
    return out;
  }
  return stableStringify(base) === stableStringify(patch) ? undefined : patch;
}

/**
 * Returns only the leaves of `patch` whose value actually differs from
 * `base` (the latest local state). Callers frequently spread whole sections
 * (e.g. `{ appearance: { ...settings.appearance, opacity } }`); sending such
 * a patch verbatim would rewrite sibling keys with potentially stale values
 * and clobber concurrent updates made from the other window. Stripping
 * unchanged leaves keeps every save minimal, so the backend merge only ever
 * touches the keys the user actually changed.
 */
export function computeMinimalPatch(
  base: AppSettings,
  patch: DeepPartial<AppSettings>
): DeepPartial<AppSettings> {
  if (!isPlainObject(patch)) return patch;
  const diff = diffLeaves(base, patch);
  return (isPlainObject(diff) ? diff : {}) as DeepPartial<AppSettings>;
}

function isEmptyPatch(patch: DeepPartial<AppSettings>): boolean {
  return isPlainObject(patch) && Object.keys(patch).length === 0;
}

export function useSettings(): UseSettingsReturn {
  const [settings, setSettings] = useState<AppSettings>(SETTINGS_DEFAULTS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastPersistedRef = useRef<AppSettings>(SETTINGS_DEFAULTS);
  const lastSavedSnapshotRef = useRef<string | null>(null);
  const revisionRef = useRef(0);
  const loadRevisionRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingWritesRef = useRef(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<PendingSave | null>(null);
  /** Latest external settings event received while writes were pending. */
  const queuedExternalRef = useRef<AppSettings | null>(null);
  /** False once patch_settings proved unavailable (legacy backend). */
  const patchAvailableRef = useRef(true);

  const applySettings = useCallback((next: AppSettings) => {
    settingsRef.current = next;
    if (mountedRef.current) setSettings(next);
  }, []);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const hasPendingWork = useCallback(() => {
    return (
      pendingWritesRef.current > 0 ||
      pendingSaveRef.current !== null ||
      debounceTimerRef.current !== null
    );
  }, []);

  const load = useCallback(async () => {
    const loadRevision = ++loadRevisionRef.current;
    const settingsRevision = revisionRef.current;
    try {
      const loaded = await tauriInvoke<AppSettings>("load_settings");
      if (!mountedRef.current || loadRevision !== loadRevisionRef.current || !loaded) return;

      // Do not overwrite a newer optimistic edit with a slow initial read.
      if (
        settingsRevision === revisionRef.current &&
        pendingWritesRef.current === 0 &&
        !pendingSaveRef.current
      ) {
        const merged = deepMerge(SETTINGS_DEFAULTS, loaded as DeepPartial<AppSettings>);
        lastPersistedRef.current = merged;
        lastSavedSnapshotRef.current = stableStringify(merged);
        applySettings(merged);
      }
      setSaveError(null);
    } catch (error) {
      if (mountedRef.current && loadRevision === loadRevisionRef.current) {
        const message = getErrorMessage(error);
        setSaveError(message);
        logger.warn("Failed to load settings; using defaults", error);
      }
    } finally {
      if (mountedRef.current && loadRevision === loadRevisionRef.current) {
        setIsLoaded(true);
      }
    }
  }, [applySettings]);

  /**
   * Applies the latest queued external settings event, if any, once no local
   * write is in flight or scheduled. The queued payload is never applied
   * blindly (it may be a stale echo of an older save); instead the
   * authoritative persisted state is reloaded and applied, which also folds
   * in any changes merged by the backend from other windows.
   */
  const drainExternalQueue = useCallback(async () => {
    if (hasPendingWork()) return;
    const queued = queuedExternalRef.current;
    if (!queued) return;
    queuedExternalRef.current = null;

    // Echo of a save this window already knows about: nothing to do.
    if (stableStringify(queued) === lastSavedSnapshotRef.current) return;

    const revision = revisionRef.current;
    let loaded: AppSettings | null = null;
    try {
      loaded = await tauriInvoke<AppSettings>("load_settings");
    } catch (error) {
      logger.warn("Failed to refresh settings after external update", error);
    }
    if (!mountedRef.current) return;

    if (!loaded || revisionRef.current !== revision || hasPendingWork()) {
      // State moved on while the reload was in flight; keep the event queued
      // (unless a newer one arrived) and retry on the next idle transition.
      if (!queuedExternalRef.current) queuedExternalRef.current = queued;
      return;
    }

    const merged = deepMerge(SETTINGS_DEFAULTS, loaded as DeepPartial<AppSettings>);
    // Bump the revision so in-flight loads/saves cannot overwrite this
    // newer external state with their stale results.
    revisionRef.current += 1;
    lastPersistedRef.current = merged;
    lastSavedSnapshotRef.current = stableStringify(merged);
    applySettings(merged);
    setSaveError(null);
  }, [applySettings, hasPendingWork]);

  const commitSave = useCallback(
    async (toSave: PendingSave) => {
      pendingWritesRef.current += 1;
      if (mountedRef.current) {
        setIsSaving(true);
        setSaveError(null);
      }

      try {
        let persisted = toSave.snapshot;
        let savedViaPatch = false;
        if (!toSave.full && patchAvailableRef.current) {
          try {
            // Incremental save: the backend deep-merges this minimal patch
            // into the latest persisted state under its settings lock, so
            // concurrent updates from other windows are preserved.
            const merged = await tauriInvoke<AppSettings>("patch_settings", {
              patch: toSave.patch,
            });
            if (merged) {
              persisted = deepMerge(SETTINGS_DEFAULTS, merged as DeepPartial<AppSettings>);
              savedViaPatch = true;
            }
          } catch (patchError) {
            const msg = getErrorMessage(patchError).toLowerCase();
            if (
              msg.includes("command patch_settings not found") ||
              msg.includes("not allowed") ||
              msg.includes("unknown command")
            ) {
              patchAvailableRef.current = false;
            }
            logger.warn(
              "patch_settings failed; falling back to save_settings for this write",
              patchError
            );
          }
        }
        if (!savedViaPatch) {
          await tauriInvoke("save_settings", { settings: persisted });
        }
        lastPersistedRef.current = persisted;
        lastSavedSnapshotRef.current = stableStringify(persisted);
      } catch (error) {
        const message = getErrorMessage(error);
        logger.warn("Failed to save settings", error);
        if (mountedRef.current) {
          setSaveError(message);
          // Never roll back a newer edit made while this IPC was in flight.
          if (revisionRef.current === toSave.revision) {
            applySettings(lastPersistedRef.current);
          }
        }
      } finally {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        if (mountedRef.current && pendingWritesRef.current === 0) {
          setIsSaving(false);
        }
        // Idle transition: apply any external event queued while busy.
        void drainExternalQueue();
      }
    },
    [applySettings, drainExternalQueue]
  );

  const enqueueSave = useCallback(
    (toSave: PendingSave): Promise<void> => {
      // Commands are executed in invocation order; a failed command is handled
      // inside commitSave and therefore never poisons the queue.
      saveChainRef.current = saveChainRef.current.then(() => commitSave(toSave));
      return saveChainRef.current;
    },
    [commitSave]
  );

  const flushPendingSave = useCallback((): Promise<void> => {
    clearDebounce();
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    if (pending) {
      return enqueueSave(pending);
    }
    return saveChainRef.current;
  }, [clearDebounce, enqueueSave]);

  useEffect(() => {
    mountedRef.current = true;
    void load();

    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    if (isTauriAvailable()) {
      listen<AppSettings>("obsidian://settings_updated", (event) => {
        if (cancelled || !event.payload) return;
        const incoming = deepMerge(
          SETTINGS_DEFAULTS,
          event.payload as DeepPartial<AppSettings>
        );
        // Fast path: echo of a save this window already knows about.
        if (JSON.stringify(incoming) === lastSavedSnapshotRef.current) return;

        // Queue the latest external event instead of dropping it. It is
        // applied by drainExternalQueue once no local write is pending, so an
        // external change can never be lost behind an in-flight save.
        queuedExternalRef.current = incoming;
        void drainExternalQueue();
      })
        .then((fn) => {
          if (cancelled) fn();
          else unlistenFn = fn;
        })
        .catch(() => {});
    }

    const handlePageHide = () => {
      void flushPendingSave();
    };
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
      window.removeEventListener("pagehide", handlePageHide);
      void flushPendingSave();
      mountedRef.current = false;
    };
  }, [applySettings, drainExternalQueue, flushPendingSave, load]);

  const updateSettings = useCallback(
    async (patch: DeepPartial<AppSettings>, debounceMs = 0) => {
      const base = settingsRef.current;
      const minimalPatch = computeMinimalPatch(base, patch);
      const merged = deepMerge(base, patch);
      const revision = ++revisionRef.current;
      applySettings(merged);
      if (mountedRef.current) setSaveError(null);

      if (isEmptyPatch(minimalPatch)) {
        // No-op change: nothing new to persist; keep any pending save as
        // scheduled instead of restarting its debounce timer.
        return;
      }

      clearDebounce();
      // Compose with a still-pending debounced patch so no key is dropped.
      const composedPatch = pendingSaveRef.current
        ? deepMerge(pendingSaveRef.current.patch, minimalPatch)
        : minimalPatch;

      if (debounceMs <= 0) {
        pendingSaveRef.current = null;
        await enqueueSave({ patch: composedPatch, snapshot: merged, revision, full: false });
        return;
      }

      pendingSaveRef.current = { patch: composedPatch, snapshot: merged, revision, full: false };
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void flushPendingSave();
      }, debounceMs);
    },
    [applySettings, clearDebounce, enqueueSave, flushPendingSave]
  );

  const resetSettings = useCallback(async () => {
    clearDebounce();
    pendingSaveRef.current = null;
    const defaults = deepMerge(SETTINGS_DEFAULTS, {});
    const revision = ++revisionRef.current;
    applySettings(defaults);
    // Reset keeps whole-document overwrite semantics via save_settings.
    await enqueueSave({ patch: defaults, snapshot: defaults, revision, full: true });
  }, [applySettings, clearDebounce, enqueueSave]);

  return {
    settings,
    isLoaded,
    isSaving,
    saveError,
    updateSettings,
    update: updateSettings,
    resetSettings,
    reload: load,
  };
}
