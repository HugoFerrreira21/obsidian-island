import { isTauriAvailable, tauriInvoke } from "../tauri";
import { UNKNOWN_CAPABILITIES, type MonitorInfo, type PlatformCapabilities } from "./types";
import type { WorkflowActionId } from "../../types/workflows";
import type { MediaUpdatePayload } from "../../hooks/useMediaSession";

let cachedCapabilities: PlatformCapabilities | null = null;

function inferCapabilitiesFromUserAgent(): PlatformCapabilities {
  const ua = navigator.userAgent.toLowerCase();
  const platform: PlatformCapabilities["platform"] = ua.includes("windows")
    ? "windows"
    : ua.includes("mac os")
    ? "macos"
    : ua.includes("linux")
    ? "linux"
    : "unknown";

  // Capabilities must come from the backend. A user-agent only identifies the
  // platform; it must never enable native features that could be unavailable.
  return { ...UNKNOWN_CAPABILITIES, platform };
}

export const platformApi = {
  async getCapabilities(): Promise<PlatformCapabilities> {
    if (!isTauriAvailable()) return UNKNOWN_CAPABILITIES;
    if (cachedCapabilities) return cachedCapabilities;
    try {
      const fromBackend = await tauriInvoke<PlatformCapabilities>("get_platform_capabilities");
      if (fromBackend) {
        cachedCapabilities = fromBackend;
        return fromBackend;
      }
      return inferCapabilitiesFromUserAgent();
    } catch {
      // A transient IPC failure must not latch native features off until restart.
      return inferCapabilitiesFromUserAgent();
    }
  },

  async listMonitors(): Promise<MonitorInfo[]> {
    try {
      const list = await tauriInvoke<MonitorInfo[]>("list_monitors");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
  async setTargetMonitor(monitorName: string | null, width?: number): Promise<number | null> {
    return tauriInvoke<number>("set_target_monitor", {
      monitor_name: monitorName,
      width,
    });
  },

  async getCurrentMediaUpdate() {
    return tauriInvoke<MediaUpdatePayload | null>("get_current_media_update");
  },
  async getMediaSession() {
    return tauriInvoke<{
      title: string;
      artist: string;
      album?: string;
      is_playing: boolean;
      app_name?: string;
    } | null>("get_media_session");
  },
  async getMediaTimeline() {
    return tauriInvoke<{ position_ms: number; duration_ms: number; can_seek: boolean } | null>(
      "get_media_timeline"
    );
  },
  async getMediaPlaybackInfo() {
    return tauriInvoke<{ repeat_mode: string; is_shuffle: boolean } | null>(
      "get_media_playback_info"
    );
  },
  async mediaPlayPause() {
    return tauriInvoke("media_play_pause");
  },
  async mediaPause() {
    return tauriInvoke("media_pause");
  },
  async mediaNext() {
    return tauriInvoke("media_next");
  },
  async mediaPrevious() {
    return tauriInvoke("media_previous");
  },
  async mediaToggleRepeat() {
    return tauriInvoke<string>("media_toggle_repeat");
  },
  async mediaToggleShuffle() {
    return tauriInvoke<boolean>("media_toggle_shuffle");
  },
  async seekMedia(positionMs: number) {
    return tauriInvoke("seek_media", { positionMs });
  },
  async pauseOtherSessions() {
    return tauriInvoke("pause_other_sessions");
  },

  async checkNotificationAccess() {
    return tauriInvoke<boolean>("check_notification_access");
  },
  async getNotifications() {
    return tauriInvoke<
      Array<{
        id: number;
        app_name: string;
        title: string;
        body: string;
        timestamp: number;
        aumid: string | null;
        icon: string | null;
      }>
    >("get_notifications");
  },
  async dismissNotification(id: number) {
    return tauriInvoke("dismiss_notification", { id });
  },
  async activateNotification(id: number) {
    return tauriInvoke("activate_notification", { id });
  },
  async activateAppByAumid(aumid: string) {
    return tauriInvoke("activate_app_by_aumid", { aumid });
  },

  async getSystemVolume() {
    return tauriInvoke<{ level: number; is_muted: boolean }>("get_system_volume");
  },
  async setSystemVolume(level: number) {
    return tauriInvoke("set_system_volume", { level });
  },
  async toggleMute() {
    return tauriInvoke<boolean>("toggle_mute");
  },
  async dispatchWorkflowAction(actionId: WorkflowActionId, args?: Record<string, unknown>) {
    return tauriInvoke("dispatch_workflow_action", { actionId, args });
  },
};
