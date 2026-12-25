/**
 * Format milliseconds into M:SS or H:MM:SS string.
 * Pure arithmetic implementation — zero allocations, zero caching overhead.
 * Handles negative, NaN, infinite, and out-of-range inputs safely.
 */
export function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "0:00";
  }

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const secStr = seconds < 10 ? `0${seconds}` : `${seconds}`;

  if (hours > 0) {
    const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${minStr}:${secStr}`;
  }

  return `${minutes}:${secStr}`;
}
