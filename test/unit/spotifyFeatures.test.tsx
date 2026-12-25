import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MediaExpanded } from "../../src/components/Pill/modules/MediaModule";
import { SettingsPanel } from "../../src/components/Pill/SettingsPanel";
import { SETTINGS_DEFAULTS, type AppSettings } from "../../src/types/settings";
import { SPOTIFY_DEFAULT_STATE, type SpotifyRichState } from "../../src/hooks/useSpotifyPlayer";
import { platformApi } from "../../src/lib/platform";

function createTestSettings(): AppSettings {
  return {
    appearance: { ...SETTINGS_DEFAULTS.appearance },
    motion: { ...SETTINGS_DEFAULTS.motion },
    behavior: { ...SETTINGS_DEFAULTS.behavior },
    layout: {
      visible_tabs: { ...SETTINGS_DEFAULTS.layout.visible_tabs },
      idle_indicators: { ...SETTINGS_DEFAULTS.layout.idle_indicators },
    },
    window: { ...SETTINGS_DEFAULTS.window },
    live_activities: { ...SETTINGS_DEFAULTS.live_activities },
  };
}

function createConnectedSpotifyState(overrides?: Partial<SpotifyRichState>): SpotifyRichState {
  return {
    ...SPOTIFY_DEFAULT_STATE,
    connected: true,
    hasClientId: true,
    clientId: "0123456789abcdef0123456789abcdef",
    accountName: "TestListener",
    deviceName: "Desktop PC",
    currentTrackId: "track_123",
    isLiked: false,
    shuffleState: true,
    repeatState: "list",
    isPlaying: true,
    trackTitle: "Current Song",
    trackArtist: "Current Artist",
    context: {
      contextType: "playlist",
      uri: "spotify:playlist:37i9dQZF1Example",
      name: "Daily Mix 1",
      externalUrl: "https://open.spotify.com/playlist/37i9dQZF1Example",
    },
    queue: [
      {
        id: "q_1",
        uri: "spotify:track:q1",
        title: "Next Song",
        artist: "Next Artist",
        album: "Next Album",
        durationMs: 185000,
        thumbnail: null,
      },
      {
        id: "q_2",
        uri: "spotify:track:q2",
        title: "Second Queued Song",
        artist: "Second Artist",
        album: "Second Album",
        durationMs: 210000,
        thumbnail: null,
      },
    ],
    ...overrides,
  };
}

describe("Spotify Web API integration UI", () => {
  beforeEach(() => {
    const invoke = (window as unknown as { __TAURI__?: { core?: { invoke?: ReturnType<typeof vi.fn> } } })
      .__TAURI__?.core?.invoke;
    if (invoke) {
      invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "check_autostart_enabled") return true;
        return null;
      });
    }
    vi.spyOn(platformApi, "listMonitors").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders playlist context, like button, accurate shuffle/loop, and interactive queue drawer in MediaExpanded", () => {
    const onSpotifyToggleLike = vi.fn();
    const onSpotifySkipQueue = vi.fn();
    const onSpotifyOpenUri = vi.fn();
    const onToggleShuffle = vi.fn();
    const onToggleRepeat = vi.fn();

    render(
      <MediaExpanded
        media={{
          title: "Current Song",
          artist: "Current Artist",
          album: "Current Album",
          isPlaying: true,
          appName: "Spotify",
        }}
        spotifyState={createConnectedSpotifyState()}
        onPlayPause={vi.fn()}
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onToggleShuffle={onToggleShuffle}
        onToggleRepeat={onToggleRepeat}
        onSpotifyToggleLike={onSpotifyToggleLike}
        onSpotifySkipQueue={onSpotifySkipQueue}
        onSpotifyOpenUri={onSpotifyOpenUri}
      />
    );

    const contextPill = screen.getByTestId("spotify-context-pill");
    expect(contextPill.textContent).toContain("Daily Mix 1");
    fireEvent.click(contextPill);
    expect(onSpotifyOpenUri).toHaveBeenCalledWith("https://open.spotify.com/playlist/37i9dQZF1Example");

    const likeBtn = screen.getByTestId("spotify-like-btn");
    fireEvent.click(likeBtn);
    expect(onSpotifyToggleLike).toHaveBeenCalledWith("track_123");

    const shuffleBtn = screen.getByLabelText("Aléatoire activé");
    expect(shuffleBtn.getAttribute("title")).toBe("Aléatoire : Activé");
    fireEvent.click(shuffleBtn);
    expect(onToggleShuffle).toHaveBeenCalledTimes(1);

    const repeatBtn = screen.getByLabelText("Répéter: Toute la liste");
    fireEvent.click(repeatBtn);
    expect(onToggleRepeat).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId("next-track-card")).toBeTruthy();
    const queueToggleBtn = screen.getByTestId("spotify-queue-toggle-btn");
    expect(queueToggleBtn.textContent).toContain("File (2)");
    expect(screen.getByText(/À suivre • Spotify/)).toBeTruthy();
    expect(screen.getByTitle("Next Song • Next Artist")).toBeTruthy();

    fireEvent.click(queueToggleBtn);
    const drawer = screen.getByTestId("spotify-queue-drawer");
    expect(drawer.textContent).toContain("Next Artist");
    expect(drawer.textContent).toContain("Second Queued Song");

    fireEvent.click(screen.getByTestId("spotify-queue-item-1"));
    expect(onSpotifySkipQueue).toHaveBeenCalledWith(2);
  });

  it("hides the next-track card when Chrome exposes no queue", () => {
    render(
      <MediaExpanded
        media={{
          title: "Current Song",
          artist: "Current Artist",
          album: "Current Album",
          isPlaying: true,
          appName: "Chrome",
        }}
        nextTrack={null}
        spotifyState={createConnectedSpotifyState({ queue: [] })}
      />
    );

    expect(screen.queryByTestId("next-track-card")).toBeNull();
    expect(screen.queryByTestId("spotify-connect-card")).toBeNull();
    expect(screen.queryByText(/Album •/)).toBeNull();
    expect(screen.queryByText("Morceau suivant")).toBeNull();
    expect(screen.queryByText("À suivre")).toBeNull();
    expect(screen.queryByTitle("Cliquer pour lancer le morceau suivant")).toBeNull();
  });

  it("keeps native repeat and shuffle clickable when the source exposes them", () => {
    const onToggleShuffle = vi.fn();
    const onToggleRepeat = vi.fn();
    render(
      <MediaExpanded
        media={{ title: "Native Song", artist: "Artist", isPlaying: true, appName: "Spotify" }}
        playbackInfo={{
          repeatMode: "list",
          isShuffle: true,
          repeatSupported: true,
          shuffleSupported: true,
        }}
        spotifyState={{ ...SPOTIFY_DEFAULT_STATE, connected: false }}
        onToggleShuffle={onToggleShuffle}
        onToggleRepeat={onToggleRepeat}
      />
    );

    const shuffleButton = screen.getByTestId("shuffle-btn") as HTMLButtonElement;
    const repeatButton = screen.getByTestId("repeat-btn") as HTMLButtonElement;
    expect(shuffleButton.disabled).toBe(false);
    expect(repeatButton.disabled).toBe(false);
    fireEvent.click(shuffleButton);
    fireEvent.click(repeatButton);
    expect(onToggleShuffle).toHaveBeenCalledTimes(1);
    expect(onToggleRepeat).toHaveBeenCalledTimes(1);
  });

  it("does not leak connected Spotify state or queue actions into a Chrome session", () => {
    const onNext = vi.fn();
    const onSpotifySkipQueue = vi.fn();
    const onToggleShuffle = vi.fn();
    const onToggleRepeat = vi.fn();

    render(
      <MediaExpanded
        media={{
          title: "Chrome Song",
          artist: "Chrome Artist",
          album: "Chrome Album",
          isPlaying: true,
          appName: "Chrome",
        }}
        playbackInfo={{
          repeatMode: "none",
          isShuffle: false,
          repeatSupported: false,
          shuffleSupported: false,
        }}
        nextTrack={{ title: "Chrome Next", artist: "Chrome Next Artist" }}
        spotifyState={createConnectedSpotifyState()}
        onPlayPause={vi.fn()}
        onNext={onNext}
        onPrevious={vi.fn()}
        onToggleShuffle={onToggleShuffle}
        onToggleRepeat={onToggleRepeat}
        onSpotifySkipQueue={onSpotifySkipQueue}
      />
    );

    expect(screen.queryByTestId("spotify-like-btn")).toBeNull();
    expect(screen.queryByTestId("spotify-context-pill")).toBeNull();
    expect(screen.queryByTestId("spotify-queue-toggle-btn")).toBeNull();
    expect(screen.getByText("Chrome")).toBeTruthy();
    const shuffleButton = screen.getByTestId("shuffle-btn") as HTMLButtonElement;
    const repeatButton = screen.getByTestId("repeat-btn") as HTMLButtonElement;
    expect(shuffleButton.disabled).toBe(true);
    expect(shuffleButton.title).toBe("Aléatoire non exposé par cette source");
    expect(repeatButton.disabled).toBe(true);
    expect(repeatButton.title).toBe("Boucle non exposée par cette source");
    fireEvent.click(shuffleButton);
    fireEvent.click(repeatButton);
    expect(onToggleShuffle).not.toHaveBeenCalled();
    expect(onToggleRepeat).not.toHaveBeenCalled();
    expect(screen.getByTitle("Chrome Next • Chrome Next Artist")).toBeTruthy();

    fireEvent.click(screen.getByTitle("Cliquer pour lancer le morceau suivant"));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onSpotifySkipQueue).not.toHaveBeenCalled();
  });

  it("shows connect CTA when Spotify is playing without an active Web API link", () => {
    const onOpenSpotifySettings = vi.fn();
    render(
      <MediaExpanded
        media={{
          title: "Offline Track",
          artist: "Artist",
          album: "Album",
          isPlaying: true,
          appName: "Spotify",
        }}
        spotifyState={{ ...SPOTIFY_DEFAULT_STATE, connected: false }}
        onPlayPause={vi.fn()}
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onOpenSpotifySettings={onOpenSpotifySettings}
      />
    );

    expect(screen.getByTestId("spotify-connect-card")).toBeTruthy();
    expect(screen.queryByTestId("next-track-card")).toBeNull();
    expect(screen.queryByText(/Album •/)).toBeNull();
    expect(screen.queryByText("Morceau suivant")).toBeNull();
    expect(screen.queryByText("À suivre")).toBeNull();

    const cta = screen.getByTestId("spotify-connect-cta-btn");
    fireEvent.click(cta);
    expect(onOpenSpotifySettings).toHaveBeenCalledTimes(1);
  });

  it("allows configuring Client ID and connecting Spotify PKCE in SettingsPanel", async () => {
    const startAuth = vi.fn().mockResolvedValue(undefined);
    const openUri = vi.fn().mockResolvedValue(undefined);
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const refresh = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={vi.fn().mockResolvedValue(undefined)}
        resetSettings={vi.fn().mockResolvedValue(undefined)}
        spotifyPlayer={{
          state: { ...SPOTIFY_DEFAULT_STATE, connected: false },
          isBusy: false,
          error: null,
          refresh,
          saveClientId: vi.fn().mockResolvedValue(undefined),
          startAuth,
          disconnect,
          toggleShuffle: vi.fn().mockResolvedValue(undefined),
          cycleRepeat: vi.fn().mockResolvedValue(undefined),
          toggleLike: vi.fn().mockResolvedValue(undefined),
          skipQueueSteps: vi.fn().mockResolvedValue(undefined),
          openUri,
        }}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByTestId("spotify-dashboard-btn"));
    expect(openUri).toHaveBeenCalledWith("https://developer.spotify.com/dashboard");

    const input = screen.getByTestId("spotify-client-id-input") as HTMLInputElement;
    const connectBtn = screen.getByTestId("spotify-connect-btn") as HTMLButtonElement;
    expect(connectBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: "0123456789abcdef0123456789abcdef" } });
    expect(connectBtn.disabled).toBe(false);
    fireEvent.click(connectBtn);
    expect(startAuth).toHaveBeenCalledWith("0123456789abcdef0123456789abcdef");
  });

  it("shows connected account info, refresh, and disconnect controls in SettingsPanel", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const refresh = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={vi.fn().mockResolvedValue(undefined)}
        resetSettings={vi.fn().mockResolvedValue(undefined)}
        spotifyPlayer={{
          state: createConnectedSpotifyState(),
          isBusy: false,
          error: null,
          refresh,
          saveClientId: vi.fn().mockResolvedValue(undefined),
          startAuth: vi.fn().mockResolvedValue(undefined),
          disconnect,
          toggleShuffle: vi.fn().mockResolvedValue(undefined),
          cycleRepeat: vi.fn().mockResolvedValue(undefined),
          toggleLike: vi.fn().mockResolvedValue(undefined),
          skipQueueSteps: vi.fn().mockResolvedValue(undefined),
          openUri: vi.fn().mockResolvedValue(undefined),
        }}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText(/TestListener/)).toBeTruthy();
    expect(screen.getByText(/Desktop PC/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("spotify-refresh-btn"));
    expect(refresh).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId("spotify-disconnect-btn"));
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
