// test/simulation/tier1-features/f21_bom_settings.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { MockSettingsStorage, UTF8_BOM } from "../framework/settings-oracle.js";

setTestScope("tier1", "F21");

describe("Feature 21: UTF-8 BOM Settings Persistence", () => {
  let storage;

  beforeEach(() => {
    storage = new MockSettingsStorage();
  });

  it("T1-F21-01: Settings file with UTF-8 BOM parsed cleanly", () => {
    const customSettings = {
      appearance: { mode: "pill", opacity: 88, accent_color: "#10B981" },
    };
    storage.saveSettings("settings.json", customSettings, true); // true = include BOM

    // Verify raw file starts with BOM character
    const raw = storage.read("settings.json");
    expect(raw.startsWith(UTF8_BOM)).toBe(true);

    // Verify loadSettings strips BOM and parses accurately
    const loaded = storage.loadSettings("settings.json");
    expect(loaded.appearance.mode).toBe("pill");
    expect(loaded.appearance.opacity).toBe(88);
  });

  it("T1-F21-02: Settings saved atomically using .tmp and rename", () => {
    const settings = { appearance: { mode: "notch" } };
    storage.saveSettings("settings.json", settings);

    // .tmp file must NOT remain in storage after rename
    expect(storage.read("settings.json.tmp")).toBeNull();
    // target file must exist with content
    expect(storage.read("settings.json")).toBeTruthy();
  });

  it("T1-F21-03: Corrupted settings JSON preserved as .json.corrupt and defaults returned", () => {
    // Write corrupted JSON
    storage.writeAtomic("settings.json", "{ invalid_json_syntax: 123,, }");

    const loaded = storage.loadSettings("settings.json");
    // Defaults returned
    expect(loaded.appearance.mode).toBe("notch");
    expect(loaded.appearance.opacity).toBe(94);
    // Corrupt file preserved
    expect(storage.corruptBackups.has("settings.json.corrupt")).toBe(true);
    // Original corrupt file removed
    expect(storage.read("settings.json")).toBeNull();
  });

  it("T1-F21-04: Non-existent settings file loads defaults without error", () => {
    const loaded = storage.loadSettings("non_existent.json");
    expect(loaded).toBeTruthy();
    expect(loaded.appearance.mode).toBe("notch");
    expect(loaded.behavior.launch_at_startup).toBe(true);
  });

  it("T1-F21-05: Missing fields in partial JSON merged with defaults", () => {
    // Only appearance provided, rest missing
    storage.writeAtomic("settings.json", JSON.stringify({ appearance: { opacity: 50 } }));

    const loaded = storage.loadSettings("settings.json");
    expect(loaded.appearance.opacity).toBe(50);
    expect(loaded.appearance.mode).toBe("notch"); // Default preserved
    expect(loaded.motion.animation_speed).toBe(1.0); // Default preserved
  });
});
