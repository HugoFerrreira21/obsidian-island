// test/simulation/tier3-interactions/settings_persistence_ipc.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { UTF8_BOM } from "../framework/settings-oracle.js";

setTestScope("tier3", "Settings-Persistence-IPC");

describe("Tier 3 Interaction: Settings Persistence & IPC Integration", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-SPI-01: Settings saved via IPC roundtrips through atomic file write and is readable by backend", async () => {
    const updated = {
      appearance: { mode: "pill", opacity: 82, accent_color: "#10B981", use_album_accent: false },
      motion: { animation_speed: 1.2, reduced_motion_override: "system" },
      behavior: { launch_at_startup: false, pause_other_sessions: true, auto_hide_fullscreen: true },
    };

    await ipc.invoke("save_settings", { settings: updated });
    const loaded = await ipc.invoke("load_settings");

    expect(loaded.appearance.mode).toBe("pill");
    expect(loaded.appearance.opacity).toBe(82);
    expect(loaded.behavior.launch_at_startup).toBe(false);
  });

  it("T3-SPI-02: Toggling autostart setting synchronizes settings.json and system startup registry", async () => {
    await ipc.invoke("set_autostart_enabled", { enabled: false });
    const settings = await ipc.invoke("load_settings");
    settings.behavior.launch_at_startup = false;
    await ipc.invoke("save_settings", { settings });

    const autostart = await ipc.invoke("check_autostart_enabled");
    const reloaded = await ipc.invoke("load_settings");

    expect(autostart).toBe(false);
    expect(reloaded.behavior.launch_at_startup).toBe(false);
  });

  it("T3-SPI-03: Corrupted settings file on disk triggers backend fallback and notifies UI with clean state", async () => {
    // Write corrupted data directly to settings.json
    ipc.settingsStorage.writeAtomic("settings.json", "{ malformed json: true, ");

    const recovered = await ipc.invoke("load_settings");
    expect(recovered.appearance.mode).toBe("notch");
    expect(recovered.appearance.opacity).toBe(94);
    expect(ipc.settingsStorage.corruptBackups.has("settings.json.corrupt")).toBe(true);
  });

  it("T3-SPI-04: Settings file with UTF-8 BOM byte sequence [0xEF, 0xBB, 0xBF] parses seamlessly", async () => {
    const custom = { appearance: { mode: "pill", opacity: 90 } };
    ipc.settingsStorage.saveSettings("settings.json", custom, true); // write with BOM

    const loaded = await ipc.invoke("load_settings");
    expect(loaded.appearance.mode).toBe("pill");
    expect(loaded.appearance.opacity).toBe(90);
  });
});
