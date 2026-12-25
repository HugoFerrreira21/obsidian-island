import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { usePauseOtherSessions } from "../../src/hooks/usePauseOtherSessions";
import type { MediaInfo } from "../../src/hooks/useMediaSession";

function media(appName: string, isPlaying = true, title = "Track"): MediaInfo {
  return { appName, isPlaying, title, artist: "Artist" };
}

describe("usePauseOtherSessions", () => {
  it("does not pause on the initial snapshot or on a new track from the same source", () => {
    const pause = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ current }: { current: MediaInfo }) => usePauseOtherSessions(true, current, pause),
      { initialProps: { current: media("Chrome") } }
    );

    expect(pause).not.toHaveBeenCalled();
    rerender({ current: media("Chrome", true, "Next track") });
    expect(pause).not.toHaveBeenCalled();
  });

  it("pauses secondary sessions on source changes and playback restarts only", () => {
    const pause = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ current }: { current: MediaInfo }) => usePauseOtherSessions(true, current, pause),
      { initialProps: { current: media("Chrome") } }
    );

    rerender({ current: media("Spotify") });
    expect(pause).toHaveBeenCalledTimes(1);

    rerender({ current: media("Spotify", true, "Next track") });
    expect(pause).toHaveBeenCalledTimes(1);

    rerender({ current: media("Spotify", false) });
    rerender({ current: media("Spotify", true) });
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("does not treat the initial empty poll as a playback start", () => {
    const pause = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ current }: { current: MediaInfo | null }) => usePauseOtherSessions(true, current, pause),
      { initialProps: { current: null as MediaInfo | null } }
    );

    rerender({ current: media("Spotify") });
    expect(pause).not.toHaveBeenCalled();
    rerender({ current: media("Chrome") });
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("does not retroactively pause when the setting is enabled during playback", () => {
    const pause = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ enabled, current }: { enabled: boolean; current: MediaInfo }) =>
        usePauseOtherSessions(enabled, current, pause),
      { initialProps: { enabled: false, current: media("Chrome") } }
    );

    rerender({ enabled: false, current: media("Spotify") });
    expect(pause).not.toHaveBeenCalled();
    rerender({ enabled: true, current: media("Spotify") });
    expect(pause).not.toHaveBeenCalled();
  });
});
