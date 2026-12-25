import { useEffect, useMemo, useState } from "react";
import { platformApi } from "../../../lib/platform";
import type { MonitorInfo } from "../../../lib/platform/types";
import { clampHorizontalOffset, computeMaxHorizontalOffset } from "../../../utils/geometry";

export interface MonitorMetrics {
  monitors: MonitorInfo[];
  maxOffset: number;
  clampedHorizontalOffset: number;
}

/**
 * Monitor list + horizontal offset geometry. Invoked from SettingsPanel at panel
 * level so the listMonitors fetch (mount effect, [] deps), the monitors state and
 * the offset memos keep the exact lifetime of the original component: fetch at
 * panel mount, state persisted across activeCategory switches.
 */
export function useMonitorMetrics(
  selectedMonitorName: string,
  currentWidth: number,
  horizontalOffset: number
): MonitorMetrics {
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);

  useEffect(() => {
    let active = true;
    platformApi.listMonitors().then((list) => {
      if (active) setMonitors(list);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const activeMonitor = useMemo(() => {
    if (monitors.length === 0) return null;
    if (selectedMonitorName) {
      const matched = monitors.find((m) => m.name === selectedMonitorName);
      if (matched) return matched;
    }
    return monitors.find((m) => m.isPrimary) ?? monitors[0];
  }, [monitors, selectedMonitorName]);

  const maxOffset = useMemo(() => {
    const logicalMonitorWidth = activeMonitor
      ? activeMonitor.width / (activeMonitor.scaleFactor || 1)
      : typeof window !== "undefined"
      ? window.screen?.availWidth || 1920
      : 1920;
    return computeMaxHorizontalOffset(logicalMonitorWidth, currentWidth);
  }, [activeMonitor, currentWidth]);

  const clampedHorizontalOffset = clampHorizontalOffset(horizontalOffset, maxOffset);

  return { monitors, maxOffset, clampedHorizontalOffset };
}
