// test/simulation/tier1-features/f04_lru_cache.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F04");

describe("Feature 04: Album Art & Palette LRU Cache", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
    ipc.maxCacheSize = 3; // Small size for testing eviction deterministically
  });

  it("T1-F04-01: Cache miss fetches new accent color and stores entry", async () => {
    const res = await ipc.invoke("extract_accent_color", {
      title: "Hotel California",
      artist: "Eagles",
      thumbnail: "data:image/png;base64,sample1",
    });

    expect(res).toBeTruthy();
    expect(res.r).toBe(220);
    expect(res.g).toBe(38);
    expect(res.b).toBe(38);
    expect(ipc.mediaCache.has("Hotel California::Eagles")).toBe(true);
  });

  it("T1-F04-02: Cache hit returns cached accent color without recomputation", async () => {
    await ipc.invoke("extract_accent_color", {
      title: "Song A",
      artist: "Artist A",
      thumbnail: "data:image/png;base64,A",
    });

    // Mutate internal cached entry
    ipc.mediaCache.get("Song A::Artist A").r = 99;

    const hit = await ipc.invoke("extract_accent_color", {
      title: "Song A",
      artist: "Artist A",
    });

    expect(hit.r).toBe(99);
  });

  it("T1-F04-03: Eviction of oldest entry when cache capacity is exceeded", async () => {
    await ipc.invoke("extract_accent_color", { title: "Track 1", artist: "Artist 1" });
    await ipc.invoke("extract_accent_color", { title: "Track 2", artist: "Artist 2" });
    await ipc.invoke("extract_accent_color", { title: "Track 3", artist: "Artist 3" });

    expect(ipc.mediaCache.size).toBe(3);
    expect(ipc.mediaCache.has("Track 1::Artist 1")).toBe(true);

    // 4th insertion causes eviction of Track 1
    await ipc.invoke("extract_accent_color", { title: "Track 4", artist: "Artist 4" });

    expect(ipc.mediaCache.size).toBe(3);
    expect(ipc.mediaCache.has("Track 1::Artist 1")).toBe(false);
    expect(ipc.mediaCache.has("Track 4::Artist 4")).toBe(true);
  });

  it("T1-F04-04: Valid base64 data URI format stored and retrieved", async () => {
    const res = await ipc.invoke("extract_accent_color", {
      title: "Art Track",
      artist: "Art Artist",
      thumbnail: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
    });

    expect(res.thumbnail.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("T1-F04-05: RGB accent color triplet validation [r, g, b] in 0..255", async () => {
    const res = await ipc.invoke("extract_accent_color", {
      title: "Color Track",
      artist: "Color Artist",
    });

    expect(res.r >= 0 && res.r <= 255).toBe(true);
    expect(res.g >= 0 && res.g <= 255).toBe(true);
    expect(res.b >= 0 && res.b <= 255).toBe(true);
  });
});
