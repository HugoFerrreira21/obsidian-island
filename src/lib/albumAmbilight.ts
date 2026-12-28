const MAX_CACHE_ENTRIES = 48;
const colorCache = new Map<string, string>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace(/^#/, "");
  const normalized =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return `rgba(235, 0, 40, ${alpha})`;
  }
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

/**
 * Computes the dominant accent RGB color from decoded RGBA pixel buffer,
 * prioritizing vibrant mid-tone pixels for a balanced Ambilight halo.
 */
export function pickDominantRgbFromRgbaPixels(
  pixels: Uint8ClampedArray | number[]
): string {
  let vibR = 0;
  let vibG = 0;
  let vibB = 0;
  let vibWeight = 0;

  let allR = 0;
  let allG = 0;
  let allB = 0;
  let allCount = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];
    if (a < 96) continue;

    allR += r;
    allG += g;
    allB += b;
    allCount += 1;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // Skip near-black shadows and blown-out highlights when finding cover hue
    if (max < 28 || min > 235) continue;

    const sat = (max - min) / 255;
    const weight = Math.pow(sat, 1.35) * 0.88 + 0.12;
    vibR += r * weight;
    vibG += g * weight;
    vibB += b * weight;
    vibWeight += weight;
  }

  let r: number;
  let g: number;
  let b: number;

  if (vibWeight > 0) {
    r = vibR / vibWeight;
    g = vibG / vibWeight;
    b = vibB / vibWeight;
  } else if (allCount > 0) {
    r = allR / allCount;
    g = allG / allCount;
    b = allB / allCount;
  } else {
    return "#EB0028";
  }

  // Lift very dark covers slightly so Ambilight remains visible against obsidian glass
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > 1 && lum < 72) {
    const boost = Math.min(2.2, 78 / lum);
    r *= boost;
    g *= boost;
    b *= boost;
  }

  return rgbToHex(r, g, b);
}

function makeThumbnailCacheKey(url: string): string {
  const len = url.length;
  const mid = Math.floor(len / 2);
  return `${len}:${url.slice(0, 64)}:${url.slice(mid, mid + 64)}:${url.slice(-64)}`;
}

/**
 * Extracts a genuine dominant RGB hex color from an album thumbnail data/blob URL
 * using an offscreen 16x16 canvas. Results are cached by bounded LRU map.
 */
export async function extractDominantColorFromThumbnail(
  thumbnailUrl: string | null | undefined
): Promise<string | null> {
  if (!thumbnailUrl || typeof window === "undefined") return null;

  const key = makeThumbnailCacheKey(thumbnailUrl);
  const cached = colorCache.get(key);
  if (cached) {
    colorCache.delete(key);
    colorCache.set(key, cached);
    return cached;
  }

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 3000);
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      try {
        const size = 16;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const imageData = ctx.getImageData(0, 0, size, size);
        const hex = pickDominantRgbFromRgbaPixels(imageData.data);

        if (colorCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = colorCache.keys().next().value;
          if (oldestKey !== undefined) {
            colorCache.delete(oldestKey);
          }
        }
        colorCache.set(key, hex);
        finish(hex);
      } catch {
        finish(null);
      }
    };

    img.onerror = () => finish(null);
    img.src = thumbnailUrl;
  });
}
