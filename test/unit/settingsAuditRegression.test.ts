import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import {
  useSettings,
  deepMerge,
  computeMinimalPatch,
} from "../../src/hooks/useSettings";
import {
  SETTINGS_DEFAULTS,
  type AppSettings,
  type DeepPartial,
} from "../../src/types/settings";

/**
 * Regression coverage for the settings lost-update audit fixes:
 * - incremental updates are sent as minimal patches (patch_settings) instead
 *   of whole-document overwrites, so independent windows never clobber
 *   each other's keys;
 * - external `obsidian://settings_updated` events received while a write is
 *   pending are queued (latest wins) and applied after the save settles,
 *   via an authoritative reload instead of trusting the payload;
 * - the legacy save_settings fallback, error rollback and reset semantics
 *   are preserved.
 */

type InvokeMock = ReturnType<typeof vi.fn>;
type SettingsListener = (event: { payload: unknown }) => void;

interface BackendCall {
  cmd: string;
  args: Record<string, any> | undefined;
}

function getInvokeMock(): InvokeMock {
  return (window as unknown as { __TAURI__: { core: { invoke: InvokeMock } } }).__TAURI__.core
    .invoke;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createFakeBackend() {
  let state: AppSettings = clone(SETTINGS_DEFAULTS);
  const calls: BackendCall[] = [];
  let patchGate: Promise<void> | null = null;

  getInvokeMock().mockImplementation(async (cmd: string, args?: Record<string, any>) => {
    calls.push({ cmd, args });
    if (cmd === "load_settings") return clone(state);
    if (cmd === "save_settings") {
      state = clone(args?.settings as AppSettings);
      return null;
    }
    if (cmd === "patch_settings") {
      if (patchGate) await patchGate;
      // Mirrors the Rust deep_merge_json: objects merge, other values replace.
      state = deepMerge(state, args?.patch as DeepPartial<AppSettings>);
      return clone(state);
    }
    return null;
  });

  return {
    calls,
    getState: (): AppSettings => clone(state),
    setState: (next: AppSettings) => {
      state = clone(next);
    },
    /** Blocks every patch_settings call until the returned release runs. */
    holdPatches: () => {
      let release!: () => void;
      patchGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        patchGate = null;
        release();
      };
    },
  };
}

type FakeBackend = ReturnType<typeof createFakeBackend>;

let listeners: Map<string, Set<SettingsListener>>;

function emitSettingsUpdated(payload: AppSettings) {
  const registered = listeners.get("obsidian://settings_updated");
  if (!registered || registered.size === 0) {
    throw new Error("no obsidian://settings_updated listener registered");
  }
  for (const callback of Array.from(registered)) {
    callback({ payload });
  }
}

function countCalls(backend: FakeBackend, cmd: string): number {
  return backend.calls.filter((call) => call.cmd === cmd).length;
}

describe("Settings audit regressions: lost updates, external events, persistence", () => {
  beforeEach(() => {
    listeners = new Map();
    const mockedListen = listen as unknown as InvokeMock;
    mockedListen.mockImplementation(async (name: string, callback: SettingsListener) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(callback);
      return () => {
        listeners.get(name)?.delete(callback);
      };
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Expected IPC failures are asserted through saveError/fallback state.
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("computeMinimalPatch", () => {
    it("strips unchanged leaves from section-spread patches", () => {
      // SettingsPanel spreads whole sections: { appearance: { ...settings.appearance, opacity } }.
      const patch = { appearance: { ...SETTINGS_DEFAULTS.appearance, opacity: 55 } };
      expect(computeMinimalPatch(SETTINGS_DEFAULTS, patch)).toEqual({
        appearance: { opacity: 55 },
      });
    });

    it("keeps nested map additions and array changes", () => {
      const patch = {
        window: { x_offsets_by_monitor: { "DISPLAY1|3440x1440": 160 } },
        behavior: { fullscreen_always_hide_apps: ["code.exe"] },
      } as DeepPartial<AppSettings>;
      expect(computeMinimalPatch(SETTINGS_DEFAULTS, patch)).toEqual(patch);
    });

    it("returns an empty patch when nothing changed", () => {
      expect(computeMinimalPatch(SETTINGS_DEFAULTS, { appearance: { opacity: 94 } })).toEqual({});
      expect(computeMinimalPatch(SETTINGS_DEFAULTS, {})).toEqual({});
    });
  });

  describe("incremental patch saves", () => {
    it("sends only the changed leaves via patch_settings, not a whole snapshot", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({
          appearance: { ...hook.result.current.settings.appearance, opacity: 55 },
        });
      });

      const patchCalls = backend.calls.filter((call) => call.cmd === "patch_settings");
      expect(patchCalls).toHaveLength(1);
      expect(patchCalls[0].args?.patch).toEqual({ appearance: { opacity: 55 } });
      expect(countCalls(backend, "save_settings")).toBe(0);
      expect(backend.getState().appearance.opacity).toBe(55);
      expect(backend.getState().appearance.mode).toBe("notch");
    });

    it("composes debounced updates into one patch without dropping keys", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        void hook.result.current.updateSettings({ appearance: { opacity: 55 } }, 30);
        void hook.result.current.updateSettings({ behavior: { auto_peek: true } }, 30);
      });

      expect(countCalls(backend, "patch_settings")).toBe(0);

      await waitFor(() => expect(countCalls(backend, "patch_settings")).toBe(1));
      const patch = backend.calls.find((call) => call.cmd === "patch_settings")?.args?.patch;
      expect(patch).toEqual({ appearance: { opacity: 55 }, behavior: { auto_peek: true } });
      expect(backend.getState().appearance.opacity).toBe(55);
      expect(backend.getState().behavior.auto_peek).toBe(true);
    });

    it("does not persist no-op updates", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({ appearance: { opacity: 94 } });
      });

      expect(countCalls(backend, "patch_settings")).toBe(0);
      expect(countCalls(backend, "save_settings")).toBe(0);
    });

    it("keeps concurrent incremental updates from two independent windows (lost-update regression)", async () => {
      const backend = createFakeBackend();
      const release = backend.holdPatches();

      // Pill and SettingsWindow are separate windows with independent
      // useSettings instances sharing one backend.
      const pillWindow = renderHook(() => useSettings());
      const settingsWindow = renderHook(() => useSettings());
      await waitFor(() => expect(pillWindow.result.current.isLoaded).toBe(true));
      await waitFor(() => expect(settingsWindow.result.current.isLoaded).toBe(true));

      await act(async () => {
        void pillWindow.result.current.updateSettings({ window: { x_offset: 120 } });
        void settingsWindow.result.current.updateSettings({ appearance: { opacity: 55 } });
      });

      await act(async () => {
        release();
      });

      await waitFor(() => {
        expect(backend.getState().window.x_offset).toBe(120);
        expect(backend.getState().appearance.opacity).toBe(55);
      });
      expect(countCalls(backend, "save_settings")).toBe(0);
    });
  });

  describe("external settings events", () => {
    it("queues an external event received during a pending write and applies it after the save settles", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      const release = backend.holdPatches();
      await act(async () => {
        void hook.result.current.updateSettings({ appearance: { opacity: 55 } });
      });

      // The other window persists a change and broadcasts it while our own
      // save is still in flight.
      const external = deepMerge(backend.getState(), { behavior: { auto_peek: true } });
      backend.setState(external);
      act(() => emitSettingsUpdated(external));

      // Not applied while the local write is pending (no clobbering)...
      expect(hook.result.current.settings.behavior.auto_peek).toBe(false);

      await act(async () => {
        release();
      });

      // ...but queued, not dropped: it is applied once the save settles.
      await waitFor(() => expect(hook.result.current.settings.behavior.auto_peek).toBe(true));
      expect(hook.result.current.settings.appearance.opacity).toBe(55);
      // The queue was drained through an authoritative reload.
      expect(countCalls(backend, "load_settings")).toBeGreaterThanOrEqual(2);
    });

    it("ignores the echo of its own save without reloading", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({ appearance: { opacity: 55 } });
      });

      const loadsBefore = countCalls(backend, "load_settings");
      act(() => emitSettingsUpdated(backend.getState()));
      await act(async () => {
        await Promise.resolve();
      });

      expect(countCalls(backend, "load_settings")).toBe(loadsBefore);
      expect(hook.result.current.settings.appearance.opacity).toBe(55);
    });
  });

  describe("preserved legacy contracts", () => {
    it("falls back to full-snapshot save_settings when patch_settings is unavailable", async () => {
      const backend = createFakeBackend();
      getInvokeMock().mockImplementation(async (cmd: string, args?: Record<string, any>) => {
        backend.calls.push({ cmd, args });
        if (cmd === "load_settings") return backend.getState();
        if (cmd === "patch_settings") throw new Error("unknown command: patch_settings");
        if (cmd === "save_settings") {
          backend.setState(args?.settings as AppSettings);
          return null;
        }
        return null;
      });

      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({ appearance: { opacity: 55 } });
      });

      expect(hook.result.current.saveError).toBeNull();
      expect(backend.getState().appearance.opacity).toBe(55);
      expect(countCalls(backend, "save_settings")).toBe(1);

      // The legacy path is sticky: later saves do not retry patch_settings.
      const patchCallsBefore = countCalls(backend, "patch_settings");
      await act(async () => {
        await hook.result.current.updateSettings({ behavior: { auto_peek: true } });
      });
      expect(countCalls(backend, "patch_settings")).toBe(patchCallsBefore);
      expect(backend.getState().behavior.auto_peek).toBe(true);
    });

    it("surfaces save errors and rolls back to the last persisted state", async () => {
      const backend = createFakeBackend();
      getInvokeMock().mockImplementation(async (cmd: string, args?: Record<string, any>) => {
        backend.calls.push({ cmd, args });
        if (cmd === "load_settings") return backend.getState();
        if (cmd === "patch_settings") throw new Error("unknown command: patch_settings");
        if (cmd === "save_settings") throw new Error("disk full");
        return null;
      });

      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({ appearance: { opacity: 10 } });
      });

      expect(hook.result.current.saveError).toBeTruthy();
      expect(hook.result.current.settings.appearance.opacity).toBe(94);
    });

    it("resetSettings keeps whole-document overwrite semantics via save_settings", async () => {
      const backend = createFakeBackend();
      const hook = renderHook(() => useSettings());
      await waitFor(() => expect(hook.result.current.isLoaded).toBe(true));

      await act(async () => {
        await hook.result.current.updateSettings({ appearance: { opacity: 55 } });
      });
      const patchCallsBefore = countCalls(backend, "patch_settings");

      await act(async () => {
        await hook.result.current.resetSettings();
      });

      const saveCalls = backend.calls.filter((call) => call.cmd === "save_settings");
      expect(saveCalls.length).toBeGreaterThanOrEqual(1);
      expect(saveCalls[saveCalls.length - 1].args?.settings).toEqual(SETTINGS_DEFAULTS);
      expect(countCalls(backend, "patch_settings")).toBe(patchCallsBefore);
      expect(backend.getState()).toEqual(SETTINGS_DEFAULTS);
    });
  });
});
