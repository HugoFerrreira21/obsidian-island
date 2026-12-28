import { useEffect, useState } from "react";
import type { AppearanceSettingsData, MotionSettingsData } from "../../types/settings";

export const DEFAULT_ACCENT_COLOR = "#EB0028";

export interface PillThemeTokens {
  surfacePrimary: string;
  surfaceSecondary: string;
  borderColor: string;
  textPrimary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  shadow: string;
}

export function resolveReducedMotion(override: MotionSettingsData["reduced_motion_override"]): boolean {
  if (override === "on" || override === "reduce") return true;
  if (override === "off") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useReducedMotionPreference(
  override: MotionSettingsData["reduced_motion_override"]
): boolean {
  const [prefersReduced, setPrefersReduced] = useState<boolean>(() =>
    resolveReducedMotion(override)
  );

  useEffect(() => {
    setPrefersReduced(resolveReducedMotion(override));
    if (override === "on" || override === "reduce" || override === "off") return;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [override]);

  return prefersReduced;
}

export function createPillThemeTokens(
  appearance: Pick<AppearanceSettingsData, "opacity"> & {
    accent_color?: string;
    accentColor?: string;
  }
): PillThemeTokens {
  const opacity = Math.min(0.95, Math.max(0.20, (appearance.opacity ?? 94) / 100));
  const accent = appearance.accentColor || appearance.accent_color || DEFAULT_ACCENT_COLOR;
  return {
    surfacePrimary: `rgba(10, 10, 16, ${(opacity * 0.72).toFixed(2)})`,
    surfaceSecondary: "rgba(255, 255, 255, 0.05)",
    borderColor: "rgba(255, 255, 255, 0.10)",
    textPrimary: "#ffffff",
    textMuted: "rgba(255, 255, 255, 0.65)",
    accent,
    accentSoft: `color-mix(in srgb, ${accent} 20%, transparent)`,
    shadow: "none",
  };
}
