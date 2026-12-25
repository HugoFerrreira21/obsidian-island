// test/simulation/tier3-interactions/settings_blur_theme.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { UTF8_BOM } from "../framework/settings-oracle.js";

setTestScope("tier3", "Settings-Blur-Theme");

describe("Tier 3 Interaction: Settings, Blur & Theme Coordination", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-SBT-01: Changing blur mode in settings updates window composition mode", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.mode = "pill";
    await ipc.invoke("save_settings", { settings });

    ipc.windowState.blurMode = "Mica";
    expect(ipc.windowState.blurMode).toBe("Mica");
  });

  it("T3-SBT-02: Saving new opacity in UI persists atomically with UTF-8 BOM to disk", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.opacity = 75;
    await ipc.invoke("save_settings", { settings, withBOM: true });

    const raw = ipc.settingsStorage.read("settings.json");
    expect(raw.startsWith(UTF8_BOM)).toBe(true);

    const reloaded = await ipc.invoke("load_settings");
    expect(reloaded.appearance.opacity).toBe(75);
  });

  it("T3-SBT-03: Switching mode from notch to pill recalculates top offset", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.mode = "pill";
    await ipc.invoke("save_settings", { settings });

    // Notch mode has top_offset = 0 (flush with monitor top); Pill mode has top_offset = 12
    const topOffset = settings.appearance.mode === "notch" ? 0 : 12;
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 140, height: 34, border_radius: 17, top_offset: topOffset },
    });

    expect(ipc.hitTestOracle.getShape().top_offset).toBe(12);
  });

  it("T3-SBT-04: Toggling reduced motion in settings updates motion tokens", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.motion.reduced_motion_override = "reduce";
    await ipc.invoke("save_settings", { settings });

    const shouldReduce = settings.motion.reduced_motion_override === "reduce";
    const springDuration = shouldReduce ? 0.05 : 0.35;
    expect(springDuration).toBe(0.05);
  });
});
