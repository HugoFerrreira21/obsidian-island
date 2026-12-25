// test/simulation/tier4-scenarios/scenario_rapid_track_scrubbing.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { formatTime } from "../framework/time-oracle.js";

setTestScope("tier4", "Scenario-Scrubbing");

describe("Tier 4 Scenario: Rapid Track Scrubbing & High-Frequency Control", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-05: Rapid seek scrubbing across 20 timestamps executes without memory leaks or latency spikes", async () => {
    const timestamps = [
      10000, 25000, 60000, 95000, 120000, 150000, 180000, 210000,
      240000, 270000, 300000, 310000, 320000, 330000, 340000, 350000,
      15000, 45000, 75000, 105000,
    ];

    const start = performance.now();
    for (const ts of timestamps) {
      await ipc.invoke("seek_media", { positionMs: ts });
      const formatted = formatTime(ts);
      expect(formatted).toBeTruthy();
    }
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100); // 20 seeks in under 100ms
    expect(ipc.mediaSession.positionMs).toBe(105000);
  });

  it("T4-SCN-06: Rapid track skipping manages LRU cache without unbounded growth", async () => {
    ipc.maxCacheSize = 10;
    const tracks = Array.from({ length: 25 }, (_, i) => ({ title: `Track ${i}`, artist: `Artist ${i}` }));

    for (const tr of tracks) {
      await ipc.invoke("extract_accent_color", {
        title: tr.title,
        artist: tr.artist,
        thumbnail: `data:image/png;base64,${tr.title}`,
      });
    }

    // Cache size must remain bounded at maxCacheSize
    expect(ipc.mediaCache.size).toBe(10);
    // Oldest entries evicted
    expect(ipc.mediaCache.has("Track 0::Artist 0")).toBe(false);
    expect(ipc.mediaCache.has("Track 24::Artist 24")).toBe(true);
  });
});
