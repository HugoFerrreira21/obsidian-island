import type { AppearanceSettingsData, MotionSettingsData } from "../../types/settings";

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

export function createPillThemeTokens(
  appearance: Pick<AppearanceSettingsData, "opacity"> & {
    accent_color?: string;
    accentColor?: string;
  }
): PillThemeTokens {
  const opacity = Math.min(0.98, Math.max(0.25, (appearance.opacity ?? 94) / 100));
  const accent = appearance.accentColor || appearance.accent_color || "#EC4899";
  return {
    surfacePrimary: `rgba(255, 250, 253, ${Math.min(0.97, opacity * 0.94).toFixed(2)})`,
    surfaceSecondary: "rgba(244, 114, 182, 0.08)",
    borderColor: "rgba(236, 72, 153, 0.22)",
    textPrimary: "#2A1823",
    textMuted: "rgba(74, 42, 62, 0.68)",
    accent,
    accentSoft: `color-mix(in srgb, ${accent} 18%, transparent)`,
    shadow: "0 8px 24px rgba(236, 72, 153, 0.12)",
  };
}
