import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaExpanded } from "../../src/components/Pill/modules/MediaModule";
import { useMediaSession, type MediaUpdatePayload } from "../../src/hooks/useMediaSession";
import { formatSleepTimerRemaining, useSleepTimer } from "../../src/hooks/useSleepTimer";
import { platformApi } from "../../src/lib/platform";
import { UNKNOWN_CAPABILITIES } from "../../src/lib/platform/types";

const capabilities = {
  ...UNKNOWN_CAPABILITIES,
  platform: "windows" as const,
  mediaSession: true,
  mediaControls: true,
};

function mediaPayload(): MediaUpdatePayload {
  return {
    media: {
      title: "Song",
      artist: "Artist",
      app_name: "Spotify",
      is_playing: true,
    },
    timeline: null,
    playback_info: null,
  };
}

describe("media sleep timer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("formats countdowns with ceiling seconds and hours when needed", () => {
    expect(formatSleepTimerRemaining(300_000)).toBe("05:00");
    expect(formatSleepTimerRemaining(1)).toBe("00:01");
    expect(formatSleepTimerRemaining(0)).toBe("00:00");
    expect(formatSleepTimerRemaining(3_600_000)).toBe("1:00:00");
    expect(formatSleepTimerRemaining(Number.NaN)).toBe("00:00");
  });

  it("pauses exactly once when the deadline expires", async () => {
    const onPause = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() => useSleepTimer({ isPlaying: true, onPause }));

    act(() => hook.result.current.start(0.05));
    expect(hook.result.current.isActive).toBe(true);
    expect(hook.result.current.remainingMs).toBe(3000);

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(onPause).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(hook.result.current.isActive).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(onPause).toHaveBeenCalledTimes(1);
  });

  it("cancels cleanly and never resumes or pauses an already paused session", async () => {
    const onPause = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(
      ({ isPlaying }: { isPlaying: boolean }) => useSleepTimer({ isPlaying, onPause }),
      { initialProps: { isPlaying: false } }
    );

    act(() => hook.result.current.start(0.05));
    act(() => hook.result.current.cancel());
    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(onPause).not.toHaveBeenCalled();

    act(() => hook.result.current.start(0.05));
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(onPause).not.toHaveBeenCalled();
    expect(hook.result.current.isActive).toBe(false);
  });

  it("surfaces pause failures instead of creating an unhandled rejection", async () => {
    const onPause = vi.fn().mockRejectedValue(new Error("native refused"));
    const hook = renderHook(() => useSleepTimer({ isPlaying: true, onPause }));
    act(() => hook.result.current.start(0.05));

    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(hook.result.current.error).toContain("native refused");
    expect(hook.result.current.isActive).toBe(false);
  });

  it("offers presets, a live countdown, and cancellation in the media panel", () => {
    render(
      <MediaExpanded
        media={{ title: "Song", artist: "Artist", isPlaying: true, appName: "Spotify" }}
        onPause={vi.fn().mockResolvedValue(undefined)}
        reducedMotion={true}
      />
    );

    fireEvent.click(screen.getByTestId("sleep-timer-btn"));
    expect(screen.getByTestId("sleep-timer-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("sleep-preset-5"));
    expect(screen.getByTestId("sleep-timer-status")).toHaveTextContent("05:00");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("sleep-timer-status")).toHaveTextContent("04:59");

    fireEvent.click(screen.getByTestId("sleep-timer-cancel"));
    expect(screen.queryByTestId("sleep-timer-status")).toBeNull();
  });

  it("uses the dedicated pause IPC and never the play/pause toggle", async () => {
    vi.useRealTimers();
    vi.spyOn(platformApi, "getCapabilities").mockResolvedValue(capabilities);
    vi.spyOn(platformApi, "getCurrentMediaUpdate").mockResolvedValue(mediaPayload());
    const pause = vi.spyOn(platformApi, "mediaPause").mockResolvedValue(undefined);
    const toggle = vi.spyOn(platformApi, "mediaPlayPause").mockResolvedValue(undefined);
    const hook = renderHook(() => useMediaSession());
    await waitFor(() => expect(hook.result.current.media?.title).toBe("Song"));

    await act(async () => {
      await hook.result.current.pause();
    });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled();
  });
});
