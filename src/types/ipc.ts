import type { DeepPartial } from "./settings";

/**
 * Shared IPC payload shape for backend `media://update` and `get_current_media_update`.
 * Lives in `src/types/` to avoid `lib/platform -> hooks/` circular dependencies.
 */
export interface MediaUpdatePayload {
  media: {
    title: string;
    artist: string;
    album?: string | null;
    album_art?: string | null;
    accent_color?: [number, number, number] | null;
    genres?: string[] | null;
    app_name?: string | null;
    appName?: string | null;
    source_app_id?: string | null;
    sourceAppId?: string | null;
    is_playing?: boolean;
    isPlaying?: boolean;
  } | null;
  timeline: {
    position_ms: number;
    duration_ms: number;
    last_updated_at?: number;
    can_seek?: boolean | null;
  } | null;
  playback_info: {
    status?: "Playing" | "Paused" | "Stopped" | "Closed" | string;
    is_playing?: boolean;
    isPlaying?: boolean;
    can_play?: boolean;
    can_pause?: boolean;
    can_skip_next?: boolean;
    can_skip_previous?: boolean;
    shuffle_enabled?: boolean;
    is_shuffle?: boolean;
    repeat_mode?: "None" | "Track" | "List" | "none" | "track" | "list" | string;
    repeat_supported?: boolean;
    shuffle_supported?: boolean;
  } | null;
}

export interface NotificationEventPayload {
  id: number;
  app_name: string;
  title: string;
  body: string;
  timestamp: number;
  aumid?: string | null;
  icon?: string | null;
}

export type PartialSettingsPatch = DeepPartial<import("./settings").AppSettings>;
