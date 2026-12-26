import type { AppSettings, DeepPartial } from "../../../types/settings";

export type SettingsCategory =
  | "appearance"
  | "behavior"
  | "media"
  | "live_activities"
  | "system";

/** Shared signature of the settings update callback passed down to sections. */
export type UpdateSettingsFn = (
  partial: DeepPartial<AppSettings>,
  debounceMs?: number
) => Promise<void>;

export const ACCENT_SWATCHES = [
  { label: "Sakura", value: "#EC4899" },
  { label: "Pétale", value: "#F472B6" },
  { label: "Lilas", value: "#A855F7" },
  { label: "Ciel", value: "#38BDF8" },
  { label: "Pêche", value: "#FB7185" },
] as const;

export function sanitizeHexColor(hex: string, fallback = "#EC4899"): string {
  const trimmed = hex.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return /^#[0-9A-Fa-f]{6}$/.test(withHash) ? withHash.toUpperCase() : fallback;
}

export function sanitizeOpacity(val: number | string): number {
  const num = typeof val === "number" ? val : parseFloat(val);
  if (isNaN(num)) return 94;
  const scaled = num <= 1.0 && num > 0 ? Math.round(num * 100) : Math.round(num);
  return Math.max(20, Math.min(100, scaled));
}
