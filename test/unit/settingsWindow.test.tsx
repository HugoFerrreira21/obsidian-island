import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { EXPANDED_TABS, PillExpanded } from "../../src/components/Pill/PillExpanded";
import { SettingsWindow, SETTINGS_CATEGORIES } from "../../src/components/SettingsWindow/SettingsWindow";
import { isSettingsWindowMode } from "../../src/App";
import { platformApi } from "../../src/lib/platform";

describe("Dedicated Settings Window & Pill top-right settings button", () => {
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
    delete window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__;
    delete (window as unknown as { __OBSIDIAN_ISLAND_WINDOW__?: string }).__OBSIDIAN_ISLAND_WINDOW__;
    vi.restoreAllMocks();
  });

  it("removes 'settings' from EXPANDED_TABS and renders the top-right settings button in PillExpanded", async () => {
    expect(EXPANDED_TABS.map((t) => t.id)).toEqual(["media", "notifications"]);

    const onOpenSettingsWindow = vi.fn();
    render(
      <PillExpanded
        activeTab="media"
        onTabChange={vi.fn()}
        onClose={vi.fn()}
        onOpenSettingsWindow={onOpenSettingsWindow}
        mediaSession={{
          media: null,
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
        time="13:00"
        dateStr="Dim 15 Nov"
      />
    );

    expect(screen.queryByRole("tab", { name: /paramètres/i })).toBeNull();

    const settingsBtn = screen.getByTestId("pill-open-settings-btn");
    expect(settingsBtn).toBeTruthy();
    fireEvent.click(settingsBtn);
    expect(onOpenSettingsWindow).toHaveBeenCalledTimes(1);
  });

  it("renders SettingsWindow with 5 sidebar categories and switches panels cleanly", async () => {
    expect(SETTINGS_CATEGORIES.map((c) => c.id)).toEqual([
      "appearance",
      "behavior",
      "media",
      "live_activities",
      "system",
    ]);

    render(<SettingsWindow />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId("obsidian-settings-window")).toBeTruthy();
    expect(screen.getByTestId("settings-window-titlebar")).toBeTruthy();

    // Default category: appearance (shows position slider, hides live activities toggles)
    expect(screen.getByTestId("settings-x-offset-slider")).toBeTruthy();
    expect(screen.queryByTestId("live-volume-toggle")).toBeNull();

    // Switch to Behavior
    fireEvent.click(screen.getByTestId("settings-nav-behavior"));
    expect(screen.getByTestId("auto-peek-toggle")).toBeTruthy();
    expect(screen.getByTestId("fullscreen-autohide-toggle")).toBeTruthy();

    // Switch to Media & Spotify
    fireEvent.click(screen.getByTestId("settings-nav-media"));
    expect(screen.getByTestId("media-source-mode-music_spotify")).toBeTruthy();
    expect(screen.getByTestId("spotify-client-id-input")).toBeTruthy();

    // Switch to Live Activities
    fireEvent.click(screen.getByTestId("settings-nav-live_activities"));
    expect(screen.getByTestId("live-volume-toggle")).toBeTruthy();
    expect(screen.getByTestId("live-bluetooth-toggle")).toBeTruthy();

    // Switch to System
    fireEvent.click(screen.getByTestId("settings-nav-system"));
    expect(screen.getByTestId("autostart-toggle")).toBeTruthy();
    expect(screen.getByTestId("sound-toggle")).toBeTruthy();
    expect(screen.getByTestId("reset-defaults-btn")).toBeTruthy();
  });

  it("detects settings window mode via initialization script flag or Tauri window label", () => {
    const win = window as unknown as { __OBSIDIAN_ISLAND_WINDOW__?: string };
    expect(isSettingsWindowMode()).toBe(false);
    win.__OBSIDIAN_ISLAND_WINDOW__ = "settings";
    expect(isSettingsWindowMode()).toBe(true);
    delete win.__OBSIDIAN_ISLAND_WINDOW__;
    expect(isSettingsWindowMode()).toBe(false);
  });

  it("deep-links directly to 'Musique & Spotify' when window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ = 'media'", async () => {
    window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ = "media";

    render(<SettingsWindow />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByRole("heading", { name: "Musique & Spotify" })).toBeTruthy();
    expect(screen.getByTestId("settings-nav-media").getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("media-source-mode-music_spotify")).toBeTruthy();
    expect(screen.getByTestId("pause-other-sessions-toggle")).toBeTruthy();
  });

  it("exposes idle indicators, pause_other_sessions, reduced_motion_override, and animation_speed and persists via save_settings", async () => {
    const invoke = (
      window as unknown as { __TAURI__?: { core?: { invoke?: ReturnType<typeof vi.fn> } } }
    ).__TAURI__?.core?.invoke;
    expect(invoke).toBeDefined();

    render(<SettingsWindow />);

    await act(async () => {
      await Promise.resolve();
    });

    // 1. Appearance: idle_indicators.media & idle_indicators.notifications
    const idleMediaToggle = screen.getByTestId("idle-media-indicator-toggle");
    const idleNotifToggle = screen.getByTestId("idle-notifications-indicator-toggle");
    expect(idleMediaToggle.getAttribute("aria-checked")).toBe("true");
    expect(idleNotifToggle.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      fireEvent.click(idleMediaToggle);
    });
    expect(invoke).toHaveBeenCalledWith(
      "save_settings",
      expect.objectContaining({
        settings: expect.objectContaining({
          layout: expect.objectContaining({
            idle_indicators: expect.objectContaining({
              media: false,
              notifications: true,
            }),
          }),
        }),
      })
    );

    await act(async () => {
      fireEvent.click(idleNotifToggle);
    });
    expect(invoke).toHaveBeenCalledWith(
      "save_settings",
      expect.objectContaining({
        settings: expect.objectContaining({
          layout: expect.objectContaining({
            idle_indicators: expect.objectContaining({
              media: false,
              notifications: false,
            }),
          }),
        }),
      })
    );

    // 2. Media: pause_other_sessions
    fireEvent.click(screen.getByTestId("settings-nav-media"));
    const pauseOthersToggle = screen.getByTestId("pause-other-sessions-toggle");
    expect(pauseOthersToggle.getAttribute("aria-checked")).toBe("false");

    await act(async () => {
      fireEvent.click(pauseOthersToggle);
    });
    expect(invoke).toHaveBeenCalledWith(
      "save_settings",
      expect.objectContaining({
        settings: expect.objectContaining({
          behavior: expect.objectContaining({
            pause_other_sessions: true,
          }),
        }),
      })
    );

    // 3. System: reduced_motion_override & animation_speed
    fireEvent.click(screen.getByTestId("settings-nav-system"));
    const reducedMotionOnBtn = screen.getByTestId("reduced-motion-on");
    expect(screen.getByTestId("reduced-motion-system").getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      fireEvent.click(reducedMotionOnBtn);
    });
    expect(invoke).toHaveBeenCalledWith(
      "save_settings",
      expect.objectContaining({
        settings: expect.objectContaining({
          motion: expect.objectContaining({
            reduced_motion_override: "on",
          }),
        }),
      })
    );

    const animSpeedSlider = screen.getByTestId("settings-animation-speed-slider");
    await act(async () => {
      fireEvent.change(animSpeedSlider, { target: { value: "1.5" } });
    });
    expect(screen.getByText("1.5×")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith(
      "save_settings",
      expect.objectContaining({
        settings: expect.objectContaining({
          motion: expect.objectContaining({
            animation_speed: 1.5,
          }),
        }),
      })
    );
  });
});
