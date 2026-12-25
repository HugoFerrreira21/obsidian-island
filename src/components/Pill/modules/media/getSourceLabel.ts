// Cache singleton du label de source (partagé par tout le module média).
const sourceLabelCache = new Map<string, string | null>();

export function isSpotifyMediaSource(appName: string | undefined): boolean {
  return Boolean(appName?.toLowerCase().includes("spotify"));
}

export function getSourceLabel(appName: string | undefined): string | null {
  if (!appName?.trim()) return null;
  const cached = sourceLabelCache.get(appName);
  if (cached !== undefined) return cached;

  const lower = appName.toLowerCase();
  let result: string | null;
  if (lower.includes("youtube")) result = "YouTube";
  else if (lower.includes("spotify")) result = "Spotify";
  else if (lower.includes("apple") || lower.includes("itunes")) result = "Apple Music";
  else if (lower.includes("chrome")) result = "Chrome";
  else if (lower.includes("firefox")) result = "Firefox";
  else if (lower.includes("edge")) result = "Edge";
  else if (lower.includes("vlc")) result = "VLC";
  else result = appName.length > 16 ? `${appName.slice(0, 16)}…` : appName;

  if (sourceLabelCache.size > 50) sourceLabelCache.clear();
  sourceLabelCache.set(appName, result);
  return result;
}
