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
  { label: "Bleu", value: "#3B82F6" },
  { label: "Violet", value: "#8B5CF6" },
  { label: "Émeraude", value: "#10B981" },
  { label: "Ambre", value: "#F59E0B" },
  { label: "Carmin", value: "#EB0028" },
] as const;

export function sanitizeHexColor(hex: string, fallback = "#EB0028"): string {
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
