import type { ClockFormat } from "../types/settings";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Formats the pill clock explicitly so the setting does not depend on the OS locale. */
export function formatClockTime(date: Date, format: ClockFormat): string {
  const hours = date.getHours();
  const minutes = pad2(date.getMinutes());
  if (format === "12h") {
    const suffix = hours >= 12 ? "PM" : "AM";
    const hour12 = hours % 12 || 12;
    return `${pad2(hour12)}:${minutes} ${suffix}`;
  }
  return `${pad2(hours)}:${minutes}`;
}

export function formatClockDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatShortClockDate(date: Date): string {
  return date.toLocaleDateString("fr-FR", {
    month: "short",
    day: "numeric",
  });
}
