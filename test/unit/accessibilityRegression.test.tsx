import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PillExpanded } from "../../src/components/Pill/PillExpanded";
import { PillCollapsed } from "../../src/components/Pill/PillCollapsed";
import { MediaExpanded } from "../../src/components/Pill/modules/MediaModule";
import { SPOTIFY_DEFAULT_STATE } from "../../src/hooks/useSpotifyPlayer";

const media = {
  title: "Current Song",
  artist: "Current Artist",
  album: "Current Album",
  isPlaying: true,
  appName: "Spotify",
};

describe("Accessibility regressions", () => {
  it("seeks with arrows/Home without also changing the expanded tab", () => {
    const onTabChange = vi.fn();
    const seekTo = vi.fn();

    render(
      <PillExpanded
        activeTab="media"
        onTabChange={onTabChange}
        onClose={vi.fn()}
        mediaSession={{
          media,
          recentSources: [],
          timeline: { positionMs: 0, durationMs: 60_000, canSeek: true },
          playbackInfo: null,
          nextTrack: null,
          playPause: vi.fn(),
          next: vi.fn(),
          previous: vi.fn(),
          seekTo,
        }}
        notifications={[]}
        hasNotificationAccess={true}
        onDismissNotification={vi.fn()}
        onActivateNotification={vi.fn()}
        onClearAllNotifications={vi.fn()}
        time="12:00"
        dateStr="today"
      />
    );

    const slider = screen.getByRole("slider", { name: "Position de lecture" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(seekTo).toHaveBeenCalledWith(5000);
    expect(onTabChange).not.toHaveBeenCalled();

    fireEvent.keyDown(slider, { key: "Home" });
    expect(seekTo).toHaveBeenLastCalledWith(0);
    expect(onTabChange).not.toHaveBeenCalled();
  });

  it("uses the same Spotify queue action for keyboard and mouse on the next-track card", () => {
    const onSpotifySkipQueue = vi.fn();
    const onNext = vi.fn();

    render(
      <MediaExpanded
        media={media}
        spotifyState={{
          ...SPOTIFY_DEFAULT_STATE,
          connected: true,
          queue: [
            {
              id: "next-1",
              uri: "spotify:track:next-1",
              title: "Next Song",
              artist: "Next Artist",
              album: "Next Album",
              durationMs: 1000,
              thumbnail: null,
            },
          ],
        }}
        onNext={onNext}
        onSpotifySkipQueue={onSpotifySkipQueue}
      />
    );

    const card = screen.getByTitle("Cliquer pour lancer le morceau suivant");
    fireEvent.keyDown(card, { key: "Enter" });
    expect(onSpotifySkipQueue).toHaveBeenCalledWith(1);
    expect(onNext).not.toHaveBeenCalled();

    fireEvent.click(card);
    expect(onSpotifySkipQueue).toHaveBeenCalledTimes(2);
    expect(onNext).not.toHaveBeenCalled();
  });

  it("moves focus with the selected tab during arrow/Home/End navigation", () => {
    const onTabChange = vi.fn();
    render(
      <PillExpanded
        activeTab="media"
        onTabChange={onTabChange}
        onClose={vi.fn()}
        mediaSession={{
          media,
          recentSources: [],
          timeline: null,
          playbackInfo: null,
          nextTrack: null,
          playPause: vi.fn(),
          next: vi.fn(),
          previous: vi.fn(),
        }}
        notifications={[]}
        hasNotificationAccess={true}
        onDismissNotification={vi.fn()}
        onActivateNotification={vi.fn()}
        onClearAllNotifications={vi.fn()}
        time="12:00"
        dateStr="today"
      />
    );

    const mediaTab = screen.getByRole("tab", { name: "Contrôles média" });
    mediaTab.focus();
    fireEvent.keyDown(mediaTab, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenLastCalledWith("notifications");
    expect(document.activeElement?.id).toBe("tab-notifications");

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Home" });
    expect(onTabChange).toHaveBeenLastCalledWith("media");
    expect(document.activeElement?.id).toBe("tab-media");
  });

  it("exposes a camera-only privacy indicator as status without a micro action", () => {
    const onToggleMicMute = vi.fn();
    render(
      <PillCollapsed
        privacy={{
          mic_active: false,
          mic_muted: false,
          mic_apps: [],
          cam_active: true,
          cam_apps: ["OBS"],
        }}
        onToggleMicMute={onToggleMicMute}
      />
    );

    const status = screen.getByRole("status", { name: "Caméra active (OBS)" });
    expect(screen.queryByRole("button", { name: /micro/i })).toBeNull();
    fireEvent.click(status);
    expect(onToggleMicMute).not.toHaveBeenCalled();
  });
});
