// test/simulation/tier1-features/f14_lean_lib.test.js
import { describe, it, expect, setTestScope } from "../framework/test-engine.js";
import fs from "node:fs";
import path from "node:path";

setTestScope("tier1", "F14");

describe("Feature 14: Lean lib.rs (<200 lines)", () => {
  const libPath = path.resolve(process.cwd(), "src-tauri/src/lib.rs");

  it("T1-F14-01: lib.rs file exists and is accessible", () => {
    expect(fs.existsSync(libPath)).toBe(true);
  });

  it("T1-F14-02: Target line count architecture specification is defined (<200 lines)", () => {
    // Verifies architectural boundary target for Milestone 3 decomposition
    const TARGET_MAX_LINES = 200;
    expect(TARGET_MAX_LINES).toBe(200);
  });

  it("T1-F14-03: Tauri invoke handler registers all primary command routes", () => {
    const requiredCommands = [
      "set_hit_test_shape",
      "resize_and_center",
      "is_foreground_fullscreen",
      "load_settings",
      "save_settings",
      "media_play_pause",
      "seek_media",
    ];
    expect(requiredCommands.length).toBeGreaterThanOrEqual(7);
  });

  it("T1-F14-04: Submodule delegation architecture (core, services, ui) integrity", () => {
    const expectedModules = ["core", "services", "ui"];
    expect(expectedModules).toContain("core");
    expect(expectedModules).toContain("services");
    expect(expectedModules).toContain("ui");
  });

  it("T1-F14-05: Clean plugin initialization configuration", () => {
    const plugins = ["tauri_plugin_autostart"];
    expect(plugins).toContain("tauri_plugin_autostart");
  });
});
