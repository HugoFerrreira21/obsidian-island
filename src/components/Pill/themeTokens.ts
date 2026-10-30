import type { AppearanceSettings } from "../../hooks/useAppearance";
import type { MotionSettingsData } from "../../hooks/useSettings";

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
  if (override === "on") return true;
  if (override === "off") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function createPillThemeTokens(appearance: AppearanceSettings): PillThemeTokens {
  const opacity = Math.min(0.72, Math.max(0.40, appearance.opacity / 100));
  const accent = "#5839F2";
  return {
    surfacePrimary: `rgba(10, 10, 16, ${opacity})`,
    surfaceSecondary: "rgba(255, 255, 255, 0.05)",
    borderColor: "rgba(255, 255, 255, 0.10)",
    textPrimary: "#ffffff",
    textMuted: "rgba(255, 255, 255, 0.65)",
    accent,
    accentSoft: `color-mix(in srgb, ${accent} 20%, transparent)`,
    shadow: "none",
  };
}
