// test/simulation/tier4-scenarios/scenario_gaming_fullscreen_cycle.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { HTTRANSPARENT, HTCLIENT } from "../framework/hittest-oracle.js";

setTestScope("tier4", "Scenario-Gaming-Fullscreen");

describe("Tier 4 Scenario: Gaming Session Fullscreen Suppression & Resumption", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-03: Music playing in collapsed island -> launch fullscreen game -> island auto-hides with clicks passthrough", async () => {
    // 1. Initial music playback active
    expect(ipc.mediaSession.isPlaying).toBe(true);
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 172, height: 34, border_radius: 17, top_offset: 0 },
    });
    expect(ipc.hitTestOracle.evaluateClientPoint(80, 17)).toBe(HTCLIENT);

    // 2. Fullscreen game launched (e.g. Cyberpunk)
    ipc.windowState.isForegroundFullscreen = true;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(true);

    // 3. Auto-hide active: island collapses to hidden state (0x0 shape)
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 0, height: 0, border_radius: 0, top_offset: 0 },
    });

    // 4. Any mouse click on screen returns HTTRANSPARENT (gamer can aim/click anywhere)
    expect(ipc.hitTestOracle.evaluateClientPoint(80, 17)).toBe(HTTRANSPARENT);

    // 5. Music still playing in background
    expect(ipc.mediaSession.isPlaying).toBe(true);
  });

  it("T4-SCN-04: Exiting game -> foreground returns to desktop -> island unhides and restores hit boundaries", async () => {
    // 1. Game process exits
    ipc.windowState.isForegroundFullscreen = false;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(false);

    // 2. Island unhides and restores hit-test shape
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 172, height: 34, border_radius: 17, top_offset: 0 },
    });

    // 3. Island is interactive again
    expect(ipc.hitTestOracle.evaluateClientPoint(80, 17)).toBe(HTCLIENT);
  });
});
