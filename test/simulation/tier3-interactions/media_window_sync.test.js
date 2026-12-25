// test/simulation/tier3-interactions/media_window_sync.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { getPillTargetStyle } from "../framework/geometry-oracle.js";
import { formatTime } from "../framework/time-oracle.js";
import { HTCLIENT } from "../framework/hittest-oracle.js";

setTestScope("tier3", "Media-Window-Sync");

describe("Tier 3 Interaction: Media Playback & Window Synchronization", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-INT-01: Media starts playing -> idle pill expands width from 140 to 172 -> hit test shape updates", async () => {
    // 1. Initial idle without media
    const idleStyle = getPillTargetStyle("idle", { hasMedia: false });
    expect(idleStyle.width).toBe(140);

    // 2. Media arrives
    const playingStyle = getPillTargetStyle("idle", { hasMedia: true });
    expect(playingStyle.width).toBe(172);

    // 3. Sync hit-test shape
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: playingStyle.width, height: playingStyle.height, border_radius: playingStyle.borderRadius, top_offset: 0 },
    });

    // 4. Point at cx = 160 is now inside hit test area!
    expect(ipc.hitTestOracle.evaluateClientPoint(160, 17)).toBe(HTCLIENT);
  });

  it("T3-INT-02: User scrubs seekbar in expanded music tab -> formatTime updates UI -> seek_media updates backend", async () => {
    // 1. Expanded tab style
    const expandedStyle = getPillTargetStyle("expanded");
    expect(expandedStyle.width).toBe(388);

    // 2. User drags seekbar to 210,000ms
    const targetMs = 210000;
    const timeFormatted = formatTime(targetMs);
    expect(timeFormatted).toBe("3:30");

    // 3. IPC command dispatched
    await ipc.invoke("seek_media", { positionMs: targetMs });
    expect(ipc.mediaSession.positionMs).toBe(targetMs);
  });

  it("T3-INT-03: Track skip triggers LRU album art cache and accent color propagation", async () => {
    // 1. Skip track
    await ipc.invoke("media_next");

    // 2. Extract accent color for new track
    const color = await ipc.invoke("extract_accent_color", {
      title: ipc.mediaSession.title,
      artist: ipc.mediaSession.artist,
      thumbnail: "data:image/png;base64,newArt",
    });

    expect(color.r).toBe(220);
    expect(ipc.mediaCache.has("Next Track::Next Artist")).toBe(true);
  });

  it("T3-INT-04: Media session termination collapses width back to 140px and updates hit-test", async () => {
    // 1. End media session
    ipc.mediaSession = null;
    ipc.broadcastMediaUpdate();

    // 2. Target style reverts
    const revertedStyle = getPillTargetStyle("idle", { hasMedia: false });
    expect(revertedStyle.width).toBe(140);

    // 3. Hit-test shape synchronized
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: revertedStyle.width, height: revertedStyle.height, border_radius: revertedStyle.borderRadius, top_offset: 0 },
    });
    expect(ipc.hitTestOracle.getShape().width).toBe(140);
  });
});
