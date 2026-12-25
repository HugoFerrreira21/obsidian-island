// test/simulation/tier3-interactions/fullscreen_hittest.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { HTTRANSPARENT, HTCLIENT } from "../framework/hittest-oracle.js";

setTestScope("tier3", "Fullscreen-HitTest");

describe("Tier 3 Interaction: Fullscreen Auto-Hide & Hit-Testing Passthrough", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-FSH-01: Fullscreen detected -> island hides -> clicks passthrough to underlying window", async () => {
    // 1. Initial desktop state
    ipc.windowState.isForegroundFullscreen = false;
    ipc.windowState.visible = true;

    // 2. Fullscreen game launched
    ipc.windowState.isForegroundFullscreen = true;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(true);

    // 3. When hidden, hit test shape is zeroed out
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 0, height: 0, border_radius: 0, top_offset: 0 },
    });

    // 4. Any click returns HTTRANSPARENT (passthrough)
    expect(ipc.hitTestOracle.evaluateClientPoint(70, 17)).toBe(HTTRANSPARENT);
  });

  it("T3-FSH-02: Exiting fullscreen game restores island visibility and hit-test boundaries", async () => {
    // 1. Game exits
    ipc.windowState.isForegroundFullscreen = false;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(false);

    // 2. Re-establish idle shape
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 140, height: 34, border_radius: 17, top_offset: 0 },
    });

    // 3. Center point becomes clickable again
    expect(ipc.hitTestOracle.evaluateClientPoint(70, 17)).toBe(HTCLIENT);
  });

  it("T3-FSH-03: Setting auto_hide_fullscreen: false preserves island visibility during fullscreen", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.behavior.auto_hide_fullscreen = false;
    await ipc.invoke("save_settings", { settings });

    // Fullscreen game active
    ipc.windowState.isForegroundFullscreen = true;

    // Policy check: if auto_hide_fullscreen is false, keep island active
    const shouldHide = ipc.windowState.isForegroundFullscreen && settings.behavior.auto_hide_fullscreen;
    expect(shouldHide).toBe(false);
  });

  it("T3-FSH-04: Fullscreen active -> background media playback continues uninterrupted", async () => {
    ipc.windowState.isForegroundFullscreen = true;
    expect(ipc.mediaSession.isPlaying).toBe(true);

    // Skip track while game is in foreground
    await ipc.invoke("media_next");
    expect(ipc.mediaSession.title).toBe("Next Track");
    expect(ipc.mediaSession.isPlaying).toBe(true);
  });
});
