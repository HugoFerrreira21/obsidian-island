/**
 * Authoritative AppSettings TypeScript Definitions
 * Aligned with Rust src-tauri/src/core/settings.rs & test/simulation/framework/settings-oracle.js
 */

export type PillMode = "notch" | "island" | "pill";
export type ReducedMotionOverride = "system" | "on" | "off" | "reduce";
export type MediaSourceMode = "music_spotify" | "spotify_only" | "all";
export type ClockFormat = "24h" | "12h";

export interface AppearanceSettingsData {
  mode: PillMode;
  opacity: number;
  accent_color: string;
  use_album_accent: boolean;
  vinyl_cover: boolean;
}

export interface MotionSettingsData {
  animation_speed: number;
  reduced_motion_override: ReducedMotionOverride;
}

export interface BehaviorSettingsData {
  launch_at_startup: boolean;
  pause_other_sessions: boolean;
  auto_hide_fullscreen: boolean;
  sound_on_morph: boolean;
  auto_peek: boolean;
  remove_notifications_from_windows: boolean;
  pet_sound_enabled?: boolean;
  pet_sound_volume?: number;
  fullscreen_always_hide_apps: string[];
  fullscreen_never_hide_apps: string[];
  media_source_mode: MediaSourceMode;
}

export interface LayoutVisibleTabsData {
  media: boolean;
  notifications: boolean;
  settings: boolean;
}

export interface LayoutIdleIndicatorsData {
  media: boolean;
  notifications: boolean;
  clock: boolean;
  clock_format: ClockFormat;
  clock_date: boolean;
}

export interface LayoutSettingsData {
  visible_tabs: LayoutVisibleTabsData;
  idle_indicators: LayoutIdleIndicatorsData;
}

export interface WindowSettingsData {
  x_offset: number;
  y_offset: number;
  monitor_name: string | null;
  x_offsets_by_monitor: Record<string, number>;
}

export interface LiveActivitiesSettingsData {
  volume_hud: boolean;
  bluetooth_toast: boolean;
  mic_cam_indicator: boolean;
  downloads_progress: boolean;
}

export interface AppSettings {
  appearance: AppearanceSettingsData;
  motion: MotionSettingsData;
  behavior: BehaviorSettingsData;
  layout: LayoutSettingsData;
  window: WindowSettingsData;
  live_activities: LiveActivitiesSettingsData;
}

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends readonly unknown[]
    ? T[P]
    : T[P] extends object
    ? DeepPartial<T[P]>
    : T[P];
};

export const SETTINGS_DEFAULTS: AppSettings = {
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
