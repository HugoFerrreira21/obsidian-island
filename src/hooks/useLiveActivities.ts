import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";
import type { LiveActivitiesSettingsData } from "../types/settings";

export interface VolumeHudPayload {
  level: number;
  is_muted: boolean;
}

export interface PrivacyActivityState {
  mic_active: boolean;
  mic_muted: boolean;
  mic_apps: string[];
  cam_active: boolean;
  cam_apps: string[];
}

export interface BluetoothActivityPayload {
  id: string;
  name: string;
  connected: boolean;
  battery_percent: number | null;
  device_kind: "audio" | "controller" | "peripheral" | "generic" | string;
}

export interface DownloadActivityItem {
  file_name: string;
  full_path: string;
  bytes_written: number;
  bytes_per_sec: number;
  state: "downloading" | "completed" | string;
}

export interface LiveActivitiesSnapshot {
  volume: VolumeHudPayload;
  privacy: PrivacyActivityState;
  downloads: DownloadActivityItem[];
}

const DEFAULT_PRIVACY: PrivacyActivityState = {
  mic_active: false,
  mic_muted: false,
  mic_apps: [],
  cam_active: false,
  cam_apps: [],
};

const VOLUME_HUD_TIMEOUT_MS = 1500;
const BLUETOOTH_TOAST_TIMEOUT_MS = 3000;

export function useLiveActivities(
  settings: Partial<LiveActivitiesSettingsData> | undefined,
  options: { isBooting?: boolean; isExpanded?: boolean } = {}
) {
  const volumeEnabled = settings?.volume_hud !== false;
  const bluetoothEnabled = settings?.bluetooth_toast !== false;
  const privacyEnabled = settings?.mic_cam_indicator !== false;
  const downloadsEnabled = settings?.downloads_progress !== false;
  const { isBooting = false, isExpanded = false } = options;

  const [volumeHud, setVolumeHud] = useState<VolumeHudPayload | null>(null);
  const [bluetoothToast, setBluetoothToast] = useState<BluetoothActivityPayload | null>(null);
  const [rawPrivacy, setRawPrivacy] = useState<PrivacyActivityState>(DEFAULT_PRIVACY);
  const [rawDownloads, setRawDownloads] = useState<DownloadActivityItem[]>([]);

  const volTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const btTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flagsRef = useRef({ volumeEnabled, bluetoothEnabled, isBooting, isExpanded });
  flagsRef.current = { volumeEnabled, bluetoothEnabled, isBooting, isExpanded };

  const showVolumeToast = useCallback((payload: VolumeHudPayload) => {
    if (!flagsRef.current.volumeEnabled || flagsRef.current.isBooting || flagsRef.current.isExpanded) {
      return;
    }
    setVolumeHud({
      level: Math.max(0, Math.min(100, Math.round(payload.level))),
      is_muted: Boolean(payload.is_muted),
    });
    if (volTimerRef.current) clearTimeout(volTimerRef.current);
    volTimerRef.current = setTimeout(() => {
      setVolumeHud(null);
      volTimerRef.current = null;
    }, VOLUME_HUD_TIMEOUT_MS);
  }, []);

  const showBluetoothCard = useCallback((payload: BluetoothActivityPayload) => {
    if (!flagsRef.current.bluetoothEnabled || flagsRef.current.isBooting) {
      return;
    }
    setBluetoothToast(payload);
    if (btTimerRef.current) clearTimeout(btTimerRef.current);
    btTimerRef.current = setTimeout(() => {
      setBluetoothToast(null);
      btTimerRef.current = null;
    }, BLUETOOTH_TOAST_TIMEOUT_MS);
  }, []);

  useEffect(() => {
    if (!volumeEnabled) {
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
      setVolumeHud(null);
    }
  }, [volumeEnabled]);

  useEffect(() => {
    if (!bluetoothEnabled) {
      if (btTimerRef.current) clearTimeout(btTimerRef.current);
      setBluetoothToast(null);
    }
  }, [bluetoothEnabled]);

  useEffect(() => {
    if (isExpanded) {
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
      setVolumeHud(null);
    }
  }, [isExpanded]);

  useEffect(() => {
    let active = true;

    tauriInvoke<LiveActivitiesSnapshot>("get_live_activities_snapshot")
      .then((snap) => {
        if (!active || !snap) return;
        if (snap.privacy) setRawPrivacy(snap.privacy);
        if (Array.isArray(snap.downloads)) setRawDownloads(snap.downloads);
      })
      .catch(() => {});

    if (!isTauriAvailable()) {
      return () => {
        active = false;
      };
    }

    const unlistenPromises = [
      listen<VolumeHudPayload>("live-volume-changed", (event) => {
        if (!active || !event.payload) return;
        showVolumeToast(event.payload);
      }),
      listen<BluetoothActivityPayload>("live-bluetooth-changed", (event) => {
        if (!active || !event.payload) return;
        showBluetoothCard(event.payload);
      }),
      listen<PrivacyActivityState>("live-privacy-changed", (event) => {
        if (!active || !event.payload) return;
        setRawPrivacy(event.payload);
      }),
      listen<DownloadActivityItem[]>("live-downloads-changed", (event) => {
        if (!active || !Array.isArray(event.payload)) return;
        setRawDownloads(event.payload);
      }),
    ];

    return () => {
      active = false;
      if (volTimerRef.current) clearTimeout(volTimerRef.current);
      if (btTimerRef.current) clearTimeout(btTimerRef.current);
      for (const p of unlistenPromises) {
        void p.then((fn) => fn()).catch(() => {});
      }
    };
  }, [showBluetoothCard, showVolumeToast]);

  const adjustVolumeByDelta = useCallback(
    async (delta: number) => {
      try {
        const updated = await tauriInvoke<VolumeHudPayload>("adjust_system_volume_delta", {
          delta: Math.round(delta),
        });
        if (updated) {
          showVolumeToast(updated);
        }
      } catch {
        // Best-effort outside Tauri desktop runtime
      }
    },
    [showVolumeToast]
  );

  const toggleMicMute = useCallback(async () => {
    try {
      const nextMuted = await tauriInvoke<boolean>("toggle_mic_mute");
      if (typeof nextMuted === "boolean") {
        setRawPrivacy((prev) => ({ ...prev, mic_muted: nextMuted }));
      }
    } catch {
      // Best-effort outside Tauri desktop runtime
    }
  }, []);

  const openDownloadTarget = useCallback(async (path?: string) => {
    try {
      await tauriInvoke("open_downloads_target", { path: path ?? null });
    } catch {
      // Best-effort outside Tauri desktop runtime
    }
  }, []);

  const dismissBluetoothToast = useCallback(() => {
    if (btTimerRef.current) clearTimeout(btTimerRef.current);
    btTimerRef.current = null;
    setBluetoothToast(null);
  }, []);

  const privacy = useMemo<PrivacyActivityState>(() => {
    if (!privacyEnabled) return DEFAULT_PRIVACY;
    return rawPrivacy;
  }, [privacyEnabled, rawPrivacy]);

  const downloads = useMemo<DownloadActivityItem[]>(() => {
    if (!downloadsEnabled) return [];
    return rawDownloads;
  }, [downloadsEnabled, rawDownloads]);

  return {
    volumeHud,
    bluetoothToast,
    privacy,
    downloads,
    adjustVolumeByDelta,
    toggleMicMute,
    openDownloadTarget,
    dismissBluetoothToast,
  };
}
