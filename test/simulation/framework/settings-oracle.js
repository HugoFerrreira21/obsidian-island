// test/simulation/framework/settings-oracle.js
// Authoritative Settings Persistence & UTF-8 BOM Oracle

export const UTF8_BOM = "\u{feff}";

export function getDefaultAppSettings() {
  return {
    appearance: {
      mode: "notch",
      opacity: 94,
      accent_color: "#EC4899",
      use_album_accent: true,
      vinyl_cover: true,
    },
    motion: {
      animation_speed: 1.0,
      reduced_motion_override: "system",
    },
    behavior: {
      launch_at_startup: true,
      pause_other_sessions: false,
      auto_hide_fullscreen: true,
      sound_on_morph: true,
      auto_peek: false,
      remove_notifications_from_windows: false,
      pet_sound_enabled: true,
      pet_sound_volume: 65,
      fullscreen_always_hide_apps: [],
      fullscreen_never_hide_apps: [],
      media_source_mode: "music_spotify",
    },
    layout: {
      visible_tabs: {
        media: true,
        notifications: true,
        settings: true,
      },
      idle_indicators: {
        media: true,
        notifications: true,
        clock: true,
        clock_format: "24h",
        clock_date: false,
      },
    },
    window: {
      x_offset: 0,
      y_offset: 0,
      monitor_name: null,
      x_offsets_by_monitor: {},
    },
    live_activities: {
      volume_hud: true,
      bluetooth_toast: true,
      mic_cam_indicator: true,
      downloads_progress: true,
    },
  };
}

export class MockSettingsStorage {
  constructor() {
    this.storage = new Map(); // path -> string content
    this.corruptBackups = new Map();
  }

  writeAtomic(filePath, contentString) {
    const tmpPath = `${filePath}.tmp`;
    this.storage.set(tmpPath, contentString);
    this.storage.set(filePath, contentString);
    this.storage.delete(tmpPath);
  }

  read(filePath) {
    return this.storage.get(filePath) || null;
  }

  loadSettings(filePath) {
    const content = this.read(filePath);
    if (!content) {
      return getDefaultAppSettings();
    }

    const cleanContent = content.startsWith(UTF8_BOM)
      ? content.slice(1)
      : content;

    try {
      const parsed = JSON.parse(cleanContent);
      return this.mergeWithDefaults(parsed);
    } catch (err) {
      const backupPath = `${filePath}.corrupt`;
      this.corruptBackups.set(backupPath, content);
      this.storage.delete(filePath);
      return getDefaultAppSettings();
    }
  }

  saveSettings(filePath, settings, includeBOM = false) {
    const json = JSON.stringify(settings, null, 2);
    const content = includeBOM ? UTF8_BOM + json : json;
    this.writeAtomic(filePath, content);
  }

  mergeWithDefaults(partial) {
    const defaults = getDefaultAppSettings();
    if (!partial || typeof partial !== "object") return defaults;

    return {
      appearance: { ...defaults.appearance, ...(partial.appearance || {}) },
      motion: { ...defaults.motion, ...(partial.motion || {}) },
      behavior: { ...defaults.behavior, ...(partial.behavior || {}) },
      layout: {
        visible_tabs: {
          ...defaults.layout.visible_tabs,
          ...((partial.layout && partial.layout.visible_tabs) || {}),
        },
        idle_indicators: {
          ...defaults.layout.idle_indicators,
          ...((partial.layout && partial.layout.idle_indicators) || {}),
        },
      },
      window: {
        ...defaults.window,
        ...(partial.window || {}),
        x_offsets_by_monitor: {
          ...defaults.window.x_offsets_by_monitor,
          ...((partial.window && partial.window.x_offsets_by_monitor) || {}),
        },
      },
      live_activities: {
        ...defaults.live_activities,
        ...(partial.live_activities || {}),
      },
    };
  }
}
