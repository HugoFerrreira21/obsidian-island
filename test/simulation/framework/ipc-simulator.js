// test/simulation/framework/ipc-simulator.js
// High-Fidelity Tauri v2 IPC Client & Subsystem Simulator

import { HitTestOracle } from "./hittest-oracle.js";
import { MockSettingsStorage, getDefaultAppSettings } from "./settings-oracle.js";

export class IpcSimulator {
  constructor() {
    this.eventListeners = new Map(); // eventName -> Set(callbacks)
    this.hitTestOracle = new HitTestOracle();
    this.settingsStorage = new MockSettingsStorage();
    this.mediaCache = new Map(); // (title + "::" + artist) -> { accent_color, thumbnail }
    this.maxCacheSize = 50;

    // Simulated internal system states
    this.mediaSession = {
      title: "Bohemian Rhapsody",
      artist: "Queen",
      album: "A Night at the Opera",
      album_art: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      accent_color: [220, 38, 38],
      isPlaying: true,
      positionMs: 45000,
      durationMs: 354000,
      canSeek: true,
      repeatMode: "none",
      isShuffle: false,
    };

    this.notifications = [
      {
        id: 101,
        app_name: "Slack",
        title: "Team Sync",
        body: "Standup starts in 5 minutes",
        timestamp: Date.now() - 10000,
      },
      {
        id: 102,
        app_name: "GitHub",
        title: "Pull Request Approved",
        body: "PR #42 approved by reviewer",
        timestamp: Date.now() - 5000,
      },
    ];

    this.windowState = {
      width: 140,
      height: 34,
      scaleFactor: 1.0,
      isForegroundFullscreen: false,
      visible: true,
      blurMode: "Acrylic",
      xOffset: 0,
      monitorName: null,
    };

    this.monitors = [
      {
        name: "\\\\.\\DISPLAY1",
        label: "Écran 1 (1920×1080 · Principal)",
        width: 1920,
        height: 1080,
        x: 0,
        y: 0,
        scaleFactor: 1.0,
        isPrimary: true,
      },
    ];

    this.autostartEnabled = true;
    this.systemVolume = { level: 75, isMuted: false };
  }

  // --- Event System ---
  listen(eventName, callback) {
    if (!this.eventListeners.has(eventName)) {
      this.eventListeners.set(eventName, new Set());
    }
    const set = this.eventListeners.get(eventName);
    set.add(callback);
    return () => set.delete(callback);
  }

  emit(eventName, payload) {
    const listeners = this.eventListeners.get(eventName);
    if (listeners) {
      for (const cb of Array.from(listeners)) {
        try {
          cb({ event: eventName, payload });
        } catch (err) {
          this.lastListenerError = err;
        }
      }
    }
  }

  // --- IPC Command Dispatcher ---
  async invoke(command, args = {}) {
    const start = performance.now();

    let result;
    switch (command) {
      // Media Commands
      case "get_media_session":
        result = this.mediaSession ? { ...this.mediaSession } : null;
        break;

      case "media_play_pause":
        if (this.mediaSession) {
          this.mediaSession.isPlaying = !this.mediaSession.isPlaying;
          this.broadcastMediaUpdate();
        }
        result = null;
        break;

      case "media_next":
        if (this.mediaSession) {
          this.mediaSession.positionMs = 0;
          this.mediaSession.title = "Next Track";
          this.mediaSession.artist = "Next Artist";
          this.broadcastMediaUpdate();
        }
        result = null;
        break;

      case "media_previous":
        if (this.mediaSession) {
          this.mediaSession.positionMs = 0;
          this.broadcastMediaUpdate();
        }
        result = null;
        break;

      case "seek_media": {
        if (this.mediaSession) {
          const target = Math.max(0, Math.min(Number(args.positionMs ?? args.position_ms) || 0, this.mediaSession.durationMs));
          this.mediaSession.positionMs = target;
          this.broadcastMediaUpdate();
        }
        result = null;
        break;
      }

      case "media_toggle_repeat": {
        if (this.mediaSession) {
          const modes = ["none", "track", "list"];
          const curr = modes.indexOf(this.mediaSession.repeatMode);
          this.mediaSession.repeatMode = modes[(curr + 1) % modes.length];
          this.broadcastMediaUpdate();
        }
        result = null;
        break;
      }

      case "media_toggle_shuffle": {
        if (this.mediaSession) {
          this.mediaSession.isShuffle = !this.mediaSession.isShuffle;
          this.broadcastMediaUpdate();
        }
        result = null;
        break;
      }

      case "extract_accent_color": {
        const key = `${args.title || ""}::${args.artist || ""}`;
        if (this.mediaCache.has(key)) {
          result = this.mediaCache.get(key);
        } else {
          const generated = {
            r: 220,
            g: 38,
            b: 38,
            thumbnail: args.thumbnail || "data:image/png;base64,mock",
          };
          if (this.mediaCache.size >= this.maxCacheSize) {
            const firstKey = this.mediaCache.keys().next().value;
            this.mediaCache.delete(firstKey);
          }
          this.mediaCache.set(key, generated);
          result = generated;
        }
        break;
      }

      // Hit-Test and Window Commands
      case "set_hit_test_shape":
        this.hitTestOracle.updateShape(args.shape || args);
        result = null;
        break;

      case "is_foreground_fullscreen":
        result = this.windowState.isForegroundFullscreen;
        break;

      case "set_click_through":
        this.windowState.ignoreCursorEvents = Boolean(args.ignore);
        result = null;
        break;

      case "resize_and_center":
        this.windowState.width = args.width;
        this.windowState.height = args.height;
        result = null;
        break;

      case "get_scale_factor":
        result = this.windowState.scaleFactor;
        break;

      case "list_monitors":
        result = [...this.monitors];
        break;

      case "set_target_monitor":
        this.windowState.monitorName = args.monitor_name ?? null;
        result = this.windowState.xOffset;
        break;

      case "set_x_offset":
        this.windowState.xOffset = Number(args.x_offset) || 0;
        result = null;
        break;

      // Settings Persistence
      case "load_settings":
        result = this.settingsStorage.loadSettings("settings.json");
        break;

      case "save_settings":
        this.settingsStorage.saveSettings("settings.json", args.settings || args, args.withBOM || false);
        result = null;
        break;

      // Notifications
      case "get_notifications":
        result = [...this.notifications];
        break;

      case "dismiss_notification":
        this.notifications = this.notifications.filter((n) => n.id !== args.id);
        this.emit("notification-changed", { type: "dismissed", id: args.id });
        result = null;
        break;

      case "activate_notification":
        result = true;
        break;

      // Autostart
      case "check_autostart_enabled":
        result = this.autostartEnabled;
        break;

      case "set_autostart_enabled":
        this.autostartEnabled = Boolean(args.enabled);
        result = null;
        break;

      // Audio & Volume
      case "get_system_volume":
        result = this.systemVolume.level;
        break;

      case "set_system_volume":
        this.systemVolume.level = Math.max(0, Math.min(100, Number(args.volume ?? args.level) || 0));
        result = null;
        break;

      case "toggle_mute":
        this.systemVolume.isMuted = !this.systemVolume.isMuted;
        result = this.systemVolume.isMuted;
        break;

      case "get_live_activities_snapshot":
        result = {
          volume: {
            level: this.systemVolume.level,
            is_muted: this.systemVolume.isMuted,
          },
          privacy: {
            mic_active: false,
            mic_muted: Boolean(this.micMuted),
            mic_apps: [],
            cam_active: false,
            cam_apps: [],
          },
          downloads: [],
        };
        break;

      case "adjust_system_volume_delta": {
        const delta = Number(args.delta) || 0;
        this.systemVolume.level = Math.max(0, Math.min(100, this.systemVolume.level + delta));
        if (this.systemVolume.isMuted && delta > 0) this.systemVolume.isMuted = false;
        result = {
          level: this.systemVolume.level,
          is_muted: this.systemVolume.isMuted,
        };
        break;
      }

      case "toggle_mic_mute":
        this.micMuted = !this.micMuted;
        result = this.micMuted;
        break;

      case "open_downloads_target":
        result = null;
        break;

      // Workflow Actions
      case "dispatch_workflow_action":
        this.emit("workflow-action", { actionId: args.actionId, source: args.source, payload: args.payload });
        result = null;
        break;

      default:
        throw new Error(`Unknown Tauri IPC command: ${command}`);
    }

    const elapsed = performance.now() - start;
    if (elapsed > 50) {
      console.warn(`[PERF WARNING] Command ${command} took ${elapsed.toFixed(2)}ms (expected non-blocking)`);
    }

    return result;
  }

  broadcastMediaUpdate() {
    if (!this.mediaSession) {
      this.emit("media://update", { media: null, timeline: null, playback_info: null });
      return;
    }

    this.emit("media://update", {
      media: {
        title: this.mediaSession.title,
        artist: this.mediaSession.artist,
        album: this.mediaSession.album,
        album_art: this.mediaSession.album_art,
        accent_color: this.mediaSession.accent_color,
      },
      timeline: {
        position_ms: this.mediaSession.positionMs,
        duration_ms: this.mediaSession.durationMs,
        last_updated_at: Date.now(),
      },
      playback_info: {
        status: this.mediaSession.isPlaying ? "Playing" : "Paused",
        is_playing: this.mediaSession.isPlaying,
        can_play: !this.mediaSession.isPlaying,
        can_pause: this.mediaSession.isPlaying,
        can_skip_next: true,
        can_skip_previous: true,
        shuffle_enabled: this.mediaSession.isShuffle,
        repeat_mode: this.mediaSession.repeatMode === "none" ? "None" : this.mediaSession.repeatMode === "track" ? "Track" : "List",
      },
    });
  }
}
