export interface PlatformCapabilities {
  platform: "windows" | "macos" | "linux" | "unknown";
  mediaSession: boolean;
  mediaControls: boolean;
  notifications: boolean;
  systemVolume: boolean;
}

export interface MonitorInfo {
  name: string;
  label: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export const UNKNOWN_CAPABILITIES: PlatformCapabilities = {
  platform: "unknown",
  mediaSession: false,
  mediaControls: false,
  notifications: false,
  systemVolume: false,
};
