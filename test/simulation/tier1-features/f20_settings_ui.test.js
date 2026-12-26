// test/simulation/tier1-features/f20_settings_ui.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F20");

describe("Feature 20: Settings UI Panel", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F20-01: Settings panel reads current appearance settings", async () => {
    const settings = await ipc.invoke("load_settings");
    expect(settings.appearance.mode).toBe("notch");
    expect(settings.appearance.opacity).toBe(94);
    expect(settings.appearance.accent_color).toBe("#EC4899");
  });

  it("T1-F20-02: Mode toggle switches between notch and pill", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.mode = "pill";
    await ipc.invoke("save_settings", { settings });

    const updated = await ipc.invoke("load_settings");
    expect(updated.appearance.mode).toBe("pill");
  });

  it("T1-F20-03: Opacity slider adjusts window transparency", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.opacity = 80;
    await ipc.invoke("save_settings", { settings });

    const updated = await ipc.invoke("load_settings");
    expect(updated.appearance.opacity).toBe(80);
  });

  it("T1-F20-04: Accent color picker updates hex color", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.accent_color = "#3B82F6"; // Blue
    await ipc.invoke("save_settings", { settings });

    const updated = await ipc.invoke("load_settings");
    expect(updated.appearance.accent_color).toBe("#3B82F6");
  });

  it("T1-F20-05: Autostart toggle updates behavior setting and system state", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.behavior.launch_at_startup = false;
    await ipc.invoke("save_settings", { settings });
    await ipc.invoke("set_autostart_enabled", { enabled: false });

    const autostart = await ipc.invoke("check_autostart_enabled");
    expect(autostart).toBe(false);
  });
});
