import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { PillCollapsed } from "../../src/components/Pill/PillCollapsed";
import { MediaModule } from "../../src/components/Pill/modules/MediaModule";
import { NotificationModule } from "../../src/components/Pill/modules/NotificationModule";

describe("Architecture & UX Improvements (Axes 1–4)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  describe("PillCollapsed — hover track preview & idle indicator flags", () => {
    it("shows the track title preview on hover when playing and respects showMediaIndicator / showNotificationIndicator", () => {
      const { rerender } = render(
        <PillCollapsed
          time="14:00"
          isHovering={false}
          isPlaying={true}
          mediaTitle="Midnight City"
          showMediaIndicator={true}
          showNotificationIndicator={true}
          unreadCount={3}
        />
      );

      // Equalizer shown, notification badge shown, track preview hidden when not hovering
      expect(screen.getByTestId("media-indicator")).toBeTruthy();
      expect(screen.getByTestId("collapsed-notification-badge").textContent).toBe("3");
      expect(screen.queryByTestId("collapsed-track-preview")).toBeNull();

      // Hovering reveals the track preview next to the equalizer
      rerender(
        <PillCollapsed
          time="14:00"
          isHovering={true}
          isPlaying={true}
          mediaTitle="Midnight City"
          showMediaIndicator={true}
          showNotificationIndicator={true}
          unreadCount={3}
        />
      );
      const preview = screen.getByTestId("collapsed-track-preview");
      expect(preview).toBeTruthy();
      expect(preview.textContent).toBe("Midnight City");

      // Disabling showMediaIndicator hides both the equalizer and track preview; disabling showNotificationIndicator hides the badge
      rerender(
        <PillCollapsed
          time="14:00"
          isHovering={true}
          isPlaying={true}
          mediaTitle="Midnight City"
          showMediaIndicator={false}
          showNotificationIndicator={false}
          unreadCount={3}
        />
      );
      expect(screen.queryByTestId("media-indicator")).toBeNull();
      expect(screen.queryByTestId("collapsed-track-preview")).toBeNull();
      expect(screen.queryByTestId("collapsed-notification-badge")).toBeNull();
    });
  });

  describe("MediaModule — Spotify CTA deep-link, dismiss button, and 1-click app focus", () => {
    const sampleMedia = {
      title: "Veridis Quo",
      artist: "Daft Punk",
      album: "Discovery",
      isPlaying: true,
      appName: "Spotify.exe",
      source_app: "Spotify.exe",
    };

    it("calls invoke('open_settings_window', { category: 'media' }) when clicking 'Lier API →', hides CTA on dismiss ✕, and focuses app on album click", () => {
      const onOpenSpotifySettings = vi.fn();

      render(
        <MediaModule
          media={sampleMedia}
          spotifyState={null}
          onOpenSpotifySettings={onOpenSpotifySettings}
        />
      );

      // 1. Clicking album/app focus trigger calls activate_app_by_aumid
      const focusBtn = screen.getByTestId("focus-media-app-btn");
      fireEvent.click(focusBtn);
      expect(invoke).toHaveBeenCalledWith("activate_app_by_aumid", {
        aumid: "Spotify.exe",
      });

      // 2. Clicking 'Lier API →' calls open_settings_window with { category: 'media' }
      const connectCta = screen.getByTestId("spotify-connect-cta-btn");
      expect(connectCta.textContent).toContain("Lier API");
      fireEvent.click(connectCta);
      expect(invoke).toHaveBeenCalledWith("open_settings_window", {
        category: "media",
      });
      expect(onOpenSpotifySettings).toHaveBeenCalledTimes(1);

      // 3. Clicking dismiss '✕' hides 'Lier API →' and persists in localStorage
      const dismissBtn = screen.getByTestId("dismiss-spotify-cta");
      fireEvent.click(dismissBtn);
      expect(screen.queryByTestId("spotify-connect-cta-btn")).toBeNull();
      expect(localStorage.getItem("obsidian_hide_spotify_link_cta")).toBe("1");
    });
  });

  describe("NotificationModule — multi-app filter pills", () => {
    const now = Date.now();
    const multiAppNotifications = [
      {
        id: 1,
        appName: "Discord",
        title: "Alice",
        body: "Salut !",
        timestamp: now - 5000,
      },
      {
        id: 2,
        appName: "Discord",
        title: "Bob",
        body: "Prêt pour la réunion ?",
        timestamp: now - 3000,
      },
      {
        id: 3,
        appName: "Slack",
        title: "#general",
        body: "Déploiement terminé",
        timestamp: now - 1000,
      },
    ];

    it("renders app filter pills when notifications from 2+ apps are present and filters the list when clicked", async () => {
      const { rerender } = render(
        <NotificationModule
          notifications={[multiAppNotifications[0]]}
          hasAccess={true}
        />
      );

      // Single app -> filter bar not shown
      expect(screen.queryByTestId("notif-filter-bar")).toBeNull();

      // Multiple apps -> filter bar shown with counts
      rerender(
        <NotificationModule
          notifications={multiAppNotifications}
          hasAccess={true}
        />
      );

      const filterBar = screen.getByTestId("notif-filter-bar");
      expect(filterBar).toBeTruthy();
      expect(screen.getByTestId("notif-filter-all").textContent).toBe("Toutes (3)");
      expect(screen.getByTestId("notif-filter-Discord").textContent).toBe("Discord (2)");
      expect(screen.getByTestId("notif-filter-Slack").textContent).toBe("Slack (1)");

      // All 3 notifications visible initially
      expect(screen.getByText("Alice")).toBeTruthy();
      expect(screen.getByText("Bob")).toBeTruthy();
      expect(screen.getByText("#general")).toBeTruthy();

      // Filter by Slack -> only Slack notification shown
      fireEvent.click(screen.getByTestId("notif-filter-Slack"));
      await waitFor(() => {
        expect(screen.queryByText("Alice")).toBeNull();
        expect(screen.queryByText("Bob")).toBeNull();
      });
      expect(screen.getByText("#general")).toBeTruthy();

      // Filter by Discord -> only Discord notifications shown
      fireEvent.click(screen.getByTestId("notif-filter-Discord"));
      await waitFor(() => {
        expect(screen.queryByText("#general")).toBeNull();
      });
      expect(screen.getByText("Alice")).toBeTruthy();
      expect(screen.getByText("Bob")).toBeTruthy();

      // Click 'Toutes (3)' -> all shown again
      fireEvent.click(screen.getByTestId("notif-filter-all"));
      await waitFor(() => {
        expect(screen.getByText("Alice")).toBeTruthy();
        expect(screen.getByText("#general")).toBeTruthy();
      });
    });
  });
});
