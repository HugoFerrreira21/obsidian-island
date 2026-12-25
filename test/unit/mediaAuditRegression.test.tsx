import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaExpanded } from "../../src/components/Pill/modules/MediaModule";
import { SeekBar } from "../../src/components/Pill/modules/media/SeekBar";
import { VolumeInlineControl } from "../../src/components/Pill/modules/media/VolumeInlineControl";
import {
  getMediaCacheKey,
  setBoundedCacheEntry,
  useMediaSession,
  type MediaUpdatePayload,
} from "../../src/hooks/useMediaSession";
import { useVolume } from "../../src/hooks/useVolume";
import { platformApi } from "../../src/lib/platform";
import { UNKNOWN_CAPABILITIES } from "../../src/lib/platform/types";

const capabilities = {
  ...UNKNOWN_CAPABILITIES,
  platform: "windows" as const,
  mediaSession: true,
  mediaControls: true,
  systemVolume: true,
};

function payload(title = "Song", appName = "Spotify"): MediaUpdatePayload {
  return {
    media: {
      title,
      artist: "Artist",
      app_name: appName,
      source_app_id: `${appName}:raw-aumid`,
      is_playing: true,
    },
    timeline: { position_ms: 0, duration_ms: 60_000, can_seek: true },
    playback_info: { status: "Playing", is_playing: true },
  };
}

function mockRect(element: HTMLElement, width = 100) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    left: 0,
    right: width,
    top: 0,
    bottom: 10,
    width,
    height: 10,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

function mockPointerCapture(element: HTMLElement) {
  element.setPointerCapture = vi.fn();
  element.releasePointerCapture = vi.fn();
  element.hasPointerCapture = vi.fn(() => true);
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockResolvedValue(null);
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("media audit regressions", () => {
  it("advances SeekBar between native timeline payloads when isPlaying is true", () => {
    vi.useFakeTimers();
    render(
      <SeekBar
        timeline={{ positionMs: 0, durationMs: 60_000, canSeek: true }}
        isPlaying={true}
        onSeek={vi.fn()}
      />
    );
    const slider = screen.getByRole("slider", { name: "Position de lecture" });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(Number(slider.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
  });

  it("aborts SeekBar on pointercancel/lostcapture without committing a seek", () => {
    const onSeek = vi.fn();
    render(
      <SeekBar
        timeline={{ positionMs: 0, durationMs: 60_000, canSeek: true }}
        isPlaying={false}
        onSeek={onSeek}
      />
    );
    const slider = screen.getByRole("slider", { name: "Position de lecture" });
    mockRect(slider);
    mockPointerCapture(slider);

    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 50 });
    expect(slider.getAttribute("aria-valuenow")).toBe("30000");
    fireEvent.pointerCancel(slider, { pointerId: 1 });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");

    fireEvent.pointerDown(slider, { pointerId: 2, clientX: 50 });
    fireEvent.lostPointerCapture(slider, { pointerId: 2 });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("supports volume keyboard controls and throttles pointer IPC with a trailing final value", async () => {
    vi.useFakeTimers();
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue(capabilities);
    vi.spyOn(platformApi, "getSystemVolume").mockResolvedValue({ level: 50, is_muted: false });
    const setSystemVolume = vi.spyOn(platformApi, "setSystemVolume").mockResolvedValue(undefined);
    render(<VolumeInlineControl />);
    const slider = screen.getByTestId("volume-inline-slider");
    await act(async () => {
      await Promise.resolve();
    });
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
    mockRect(slider);
    mockPointerCapture(slider);

    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(setSystemVolume).toHaveBeenLastCalledWith(55);
    expect(slider.getAttribute("aria-valuenow")).toBe("55");
    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(80);
    });

    setSystemVolume.mockClear();
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 10 });
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 20 });
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 30 });
    expect(setSystemVolume).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(80);
    });
    expect(setSystemVolume).toHaveBeenCalledTimes(2);
    expect(setSystemVolume).toHaveBeenLastCalledWith(30);
    fireEvent.pointerUp(slider, { pointerId: 1, clientX: 30 });
    expect(setSystemVolume).toHaveBeenCalledTimes(2);
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("contains volume IPC rejections instead of creating unhandled rejections", async () => {
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue(capabilities);
    vi.spyOn(platformApi, "getSystemVolume").mockResolvedValue({ level: 50, is_muted: false });
    vi.spyOn(platformApi, "setSystemVolume").mockRejectedValue(new Error("volume unavailable"));
    vi.spyOn(platformApi, "toggleMute").mockRejectedValue(new Error("mute unavailable"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const hook = renderHook(() => useVolume(600000));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await expect(hook.result.current.setVolume(70)).resolves.toBeUndefined();
    });
    await act(async () => {
      await expect(hook.result.current.toggleMute()).resolves.toBeUndefined();
    });
  });

  it("uses the raw AUMID rather than the display name for media app activation", () => {
    const aumid = "SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify";
    render(
      <MediaExpanded
        media={{
          title: "Song",
          artist: "Artist",
          isPlaying: true,
          appName: "Spotify",
          sourceAppId: aumid,
        }}
      />
    );

    fireEvent.click(screen.getByTestId("focus-media-app-btn"));
    expect(invoke).toHaveBeenCalledWith("activate_app_by_aumid", { aumid });
    expect(invoke).not.toHaveBeenCalledWith("activate_app_by_aumid", { aumid: "Spotify" });
  });

  it("preserves object identity and notification dedup for an unchanged media payload", async () => {
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue(capabilities);
    vi.spyOn(platformApi, "getCurrentMediaUpdate").mockResolvedValue(payload());
    const onMediaChange = vi.fn();
    const hook = renderHook(() => useMediaSession(onMediaChange));
    await waitFor(() => expect(hook.result.current.media?.title).toBe("Song"));
    expect(hook.result.current.media?.sourceAppId).toBe("Spotify:raw-aumid");
    expect(onMediaChange).toHaveBeenCalledTimes(1);
    const firstMedia = hook.result.current.media;
    const firstTimeline = hook.result.current.timeline;

    await act(async () => {
      await hook.result.current.refresh();
    });

    expect(hook.result.current.media).toBe(firstMedia);
    expect(hook.result.current.timeline).toBe(firstTimeline);
    expect(onMediaChange).toHaveBeenCalledTimes(1);
  });

  it("clears a stale local navigation queue when the media session disappears", async () => {
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue(capabilities);
    vi.spyOn(platformApi, "mediaPrevious").mockResolvedValue(undefined);
    const getUpdate = vi.spyOn(platformApi, "getCurrentMediaUpdate").mockResolvedValue(payload());
    const hook = renderHook(() => useMediaSession());
    await waitFor(() => expect(hook.result.current.media?.title).toBe("Song"));

    getUpdate.mockResolvedValueOnce(null);
    await act(async () => {
      await hook.result.current.previous();
    });
    await waitFor(() => expect(hook.result.current.media).toBeNull());

    getUpdate.mockResolvedValue(payload("Other", "Chrome"));
    await act(async () => {
      await hook.result.current.refresh();
    });
    await waitFor(() => expect(hook.result.current.media?.title).toBe("Other"));
    expect(hook.result.current.nextTrack).toBeNull();
  });

  it("uses full source/title/artist keys and bounds cache growth", () => {
    expect(getMediaCacheKey("Same", "Artist", "Chrome")).not.toBe(
      getMediaCacheKey("Same", "Artist", "Spotify")
    );
    expect(getMediaCacheKey("Same", "Artist A", "Chrome")).not.toBe(
      getMediaCacheKey("Same", "Artist B", "Chrome")
    );

    const cache = new Map<string, number>();
    setBoundedCacheEntry(cache, "a", 1, 2);
    setBoundedCacheEntry(cache, "b", 2, 2);
    setBoundedCacheEntry(cache, "c", 3, 2);
    expect([...cache.entries()]).toEqual([["b", 2], ["c", 3]]);
  });
});
