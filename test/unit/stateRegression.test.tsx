import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useSettings } from "../../src/hooks/useSettings";
import { getMediaCacheKey, useMediaSession } from "../../src/hooks/useMediaSession";
import { useGracefulDegradation } from "../../src/hooks/useGracefulDegradation";
import { SETTINGS_DEFAULTS } from "../../src/types/settings";
import { platformApi } from "../../src/lib/platform";
import * as tauriLib from "../../src/lib/tauri";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("State and persistence regressions", () => {
  it("surfaces a settings save error without an unhandled rejection and rolls back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "load_settings") return SETTINGS_DEFAULTS;
      if (cmd === "save_settings") throw new Error("disk full");
      return null;
    });

    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    await act(async () => {
      await result.current.updateSettings({ appearance: { opacity: 10 } });
    });

    expect(result.current.saveError).toContain("disk full");
    expect(result.current.settings.appearance.opacity).toBe(
      SETTINGS_DEFAULTS.appearance.opacity
    );
    expect(warn).toHaveBeenCalledWith(
      "[useSettings] Failed to save settings",
      expect.any(Error)
    );
  });

  it("serializes settings saves instead of writing them concurrently", async () => {
    const pending: Array<() => void> = [];
    const invoke = vi.spyOn(tauriLib, "tauriInvoke").mockImplementation((cmd: string) => {
      if (cmd === "load_settings") return Promise.resolve(SETTINGS_DEFAULTS);
      if (cmd === "save_settings") {
        return new Promise((resolve) => {
          pending.push(() => resolve(null));
        });
      }
      return Promise.resolve(null);
    });

    const { result } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    let first = Promise.resolve();
    let second = Promise.resolve();
    await act(async () => {
      first = result.current.updateSettings({ appearance: { opacity: 10 } });
      await Promise.resolve();
    });
    await act(async () => {
      second = result.current.updateSettings({ appearance: { opacity: 20 } });
      await Promise.resolve();
    });

    expect(invoke.mock.calls.filter(([cmd]) => cmd === "save_settings")).toHaveLength(1);
    expect(pending).toHaveLength(1);

    await act(async () => {
      pending[0]();
      await first;
    });
    expect(invoke.mock.calls.filter(([cmd]) => cmd === "save_settings")).toHaveLength(2);
    expect(pending).toHaveLength(2);

    await act(async () => {
      pending[1]();
      await second;
    });
    expect(result.current.settings.appearance.opacity).toBe(20);
  });

  it("flushes a debounced settings save when the hook unmounts", async () => {
    const invoke = vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "load_settings") return SETTINGS_DEFAULTS;
      return null;
    });

    const { result, unmount } = renderHook(() => useSettings());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));

    await act(async () => {
      await result.current.updateSettings({ window: { y_offset: 12 } }, 1000);
    });
    expect(invoke.mock.calls.filter(([cmd]) => cmd === "save_settings")).toHaveLength(0);

    await act(async () => {
      unmount();
      await Promise.resolve();
      await Promise.resolve();
    });

    const saveCall = invoke.mock.calls.find(([cmd]) => cmd === "save_settings");
    expect(saveCall).toBeDefined();
    expect(saveCall?.[1]).toEqual({
      settings: expect.objectContaining({
        window: expect.objectContaining({ y_offset: 12 }),
      }),
    });
  });

  it("keeps a valid media update when timeline support fails", async () => {
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue({
      platform: "windows",
      mediaSession: true,
      mediaControls: true,
      notifications: true,
      systemVolume: true,
    });
    vi.spyOn(platformApi, "getCurrentMediaUpdate").mockResolvedValue({
      media: {
        title: "Track",
        artist: "Artist",
        album: "Album",
        album_art: "data:image/png;base64,VEhFUlBBVA==",
        accent_color: [1, 2, 3],
        app_name: "Spotify",
      },
      timeline: null,
      playback_info: {
        status: "Playing",
        is_playing: true,
        repeat_mode: "List",
        shuffle_enabled: true,
        repeat_supported: true,
        shuffle_supported: true,
      },
    });

    const { result } = renderHook(() => useMediaSession());
    await waitFor(() => expect(result.current.media?.title).toBe("Track"));

    expect(result.current.error).toBeNull();
    expect(result.current.timeline).toBeNull();
    expect(result.current.thumbnail).toBe("data:image/png;base64,VEhFUlBBVA==");
    expect(result.current.accentColor).toBe("#010203");
    expect(result.current.nextTrack).toBeNull();
    expect(result.current.playbackInfo).toEqual({
      repeatMode: "list",
      isShuffle: true,
      repeatSupported: true,
      shuffleSupported: true,
    });
  });

  it("keeps identical titles from different sources in separate artwork caches", () => {
    const chromeKey = getMediaCacheKey("Same title", "Same artist", "Chrome");
    const spotifyKey = getMediaCacheKey("Same title", "Same artist", "Spotify");

    expect(chromeKey).not.toBe(spotifyKey);
    expect(getMediaCacheKey("Same title", "Same artist", "Chrome")).toBe(chromeKey);
  });

  it("executes a real retry handler with backoff and clears the recovered state", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useGracefulDegradation({ maxRetries: 2, retryDelay: 10 })
    );
    const clearError = result.current.clearError;
    let attempts = 0;

    act(() => {
      result.current.registerRetryHandler("feature", async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("first retry fails");
        clearError("feature");
      });
      result.current.handleError("feature", new Error("initial failure"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(attempts).toBe(2);
    expect(result.current.getFeatureStatus("feature").status).toBe("available");
  });
});
