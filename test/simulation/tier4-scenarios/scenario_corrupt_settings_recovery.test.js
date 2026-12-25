// test/simulation/tier4-scenarios/scenario_corrupt_settings_recovery.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { UTF8_BOM } from "../framework/settings-oracle.js";

setTestScope("tier4", "Scenario-CorruptRecovery");

describe("Tier 4 Scenario: Corrupted Settings Recovery & Resilient Persistence", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-11: Cold boot with truncated/corrupted settings.json recovers defaults and preserves backup", async () => {
    // Simulate sudden power interruption truncating settings.json mid-write
    ipc.settingsStorage.writeAtomic("settings.json", "{\"appearance\": { \"mode\": \"not");

    // Load settings must not panic; recovers defaults
    const recovered = await ipc.invoke("load_settings");
    expect(recovered).toBeTruthy();
    expect(recovered.appearance.mode).toBe("notch");
    expect(recovered.appearance.opacity).toBe(94);

    // Corrupted file preserved for troubleshooting
    expect(ipc.settingsStorage.corruptBackups.has("settings.json.corrupt")).toBe(true);
    expect(ipc.settingsStorage.corruptBackups.get("settings.json.corrupt")).toBe("{\"appearance\": { \"mode\": \"not");
  });

  it("T4-SCN-12: Saving valid preferences after recovery writes clean file with UTF-8 BOM", async () => {
    const updated = {
      appearance: { mode: "pill", opacity: 85, accent_color: "#3B82F6", use_album_accent: true },
      motion: { animation_speed: 1.0, reduced_motion_override: "system" },
      behavior: { launch_at_startup: true, pause_other_sessions: false, auto_hide_fullscreen: true },
    };

    await ipc.invoke("save_settings", { settings: updated, withBOM: true });

    // Raw file has UTF-8 BOM
    const raw = ipc.settingsStorage.read("settings.json");
    expect(raw.startsWith(UTF8_BOM)).toBe(true);

    // Subsequent load succeeds
    const loaded = await ipc.invoke("load_settings");
    expect(loaded.appearance.mode).toBe("pill");
    expect(loaded.appearance.opacity).toBe(85);
  });
});
