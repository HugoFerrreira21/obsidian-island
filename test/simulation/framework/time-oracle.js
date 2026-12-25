// test/simulation/framework/time-oracle.js
// Authoritative Pure formatTime Mathematical Oracle (0 memory allocation)

export function formatTime(ms) {
  if (typeof ms !== "number" || isNaN(ms) || !isFinite(ms)) {
    return "0:00";
  }

  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.floor(safeMs / 1000);

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const paddedSeconds = seconds < 10 ? `0${seconds}` : `${seconds}`;

  if (hours > 0) {
    const paddedMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${paddedMinutes}:${paddedSeconds}`;
  }

  return `${minutes}:${paddedSeconds}`;
}
