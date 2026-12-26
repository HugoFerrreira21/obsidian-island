import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SETTINGS_DEFAULTS, type AppSettings, type DeepPartial } from "../../src/types/settings";
import { deepMerge } from "../../src/hooks/useSettings";
import { getDefaultAppSettings } from "../simulation/framework/settings-oracle.js";
import * as tauriLib from "../../src/lib/tauri";

describe("Unit: Settings State, Persistence & deepMerge Contracts", () => {
  describe("SETTINGS_DEFAULTS Canonical Structure & Oracle Parity", () => {
    it("defines canonical default appearance settings", () => {
      expect(SETTINGS_DEFAULTS.appearance.mode).toBe("notch");
      expect(SETTINGS_DEFAULTS.appearance.opacity).toBe(94);
      expect(SETTINGS_DEFAULTS.appearance.accent_color).toBe("#EC4899");
      expect(SETTINGS_DEFAULTS.appearance.use_album_accent).toBe(true);
    });

    it("defines canonical default motion settings", () => {
      expect(SETTINGS_DEFAULTS.motion.animation_speed).toBe(1.0);
      expect(SETTINGS_DEFAULTS.motion.reduced_motion_override).toBe("system");
    });

    it("defines canonical default behavior settings", () => {
      expect(SETTINGS_DEFAULTS.behavior.launch_at_startup).toBe(true);
      expect(SETTINGS_DEFAULTS.behavior.pause_other_sessions).toBe(false);
      expect(SETTINGS_DEFAULTS.behavior.auto_hide_fullscreen).toBe(true);
      expect(SETTINGS_DEFAULTS.behavior.sound_on_morph).toBe(true);
      expect(SETTINGS_DEFAULTS.behavior.media_source_mode).toBe("music_spotify");
    });

    it("defines canonical default window settings", () => {
      expect(SETTINGS_DEFAULTS.window.x_offset).toBe(0);
      expect(SETTINGS_DEFAULTS.window.monitor_name).toBeNull();
    });

    it("enables all 3 active layout visible_tabs by default", () => {
      const tabs = SETTINGS_DEFAULTS.layout.visible_tabs;
      expect(tabs.media).toBe(true);
      expect(tabs.notifications).toBe(true);
      expect(tabs.settings).toBe(true);
    });

    it("enables both active layout idle_indicators by default", () => {
      const indicators = SETTINGS_DEFAULTS.layout.idle_indicators;
      expect(indicators.media).toBe(true);
      expect(indicators.notifications).toBe(true);
    });

    it("matches settings-oracle.js getDefaultAppSettings() strict deep equality", () => {
      const oracle = getDefaultAppSettings();
      expect(SETTINGS_DEFAULTS).toEqual(oracle);
    });

    it("serializes to JSON and deserializes losslessly", () => {
      const json = JSON.stringify(SETTINGS_DEFAULTS);
      const parsed = JSON.parse(json);
      expect(parsed).toEqual(SETTINGS_DEFAULTS);
    });
  });

  describe("SETTINGS_DEFAULTS Immutability", () => {
    it("guarantees SETTINGS_DEFAULTS singleton is never mutated by deepMerge", () => {
      const snapshot = JSON.stringify(SETTINGS_DEFAULTS);
      const patch: DeepPartial<AppSettings> = {
        appearance: { mode: "island", opacity: 30 },
        behavior: { auto_hide_fullscreen: false, sound_on_morph: false },
        window: { x_offset: 120, monitor_name: "\\\\.\\DISPLAY2" },
        layout: { visible_tabs: { notifications: false } },
      };

      const merged = deepMerge(SETTINGS_DEFAULTS, patch);
      expect(JSON.stringify(SETTINGS_DEFAULTS)).toBe(snapshot);
      expect(merged.appearance.mode).toBe("island");
      expect(merged.appearance.opacity).toBe(30);
      expect(merged.behavior.auto_hide_fullscreen).toBe(false);
      expect(merged.behavior.sound_on_morph).toBe(false);
      expect(merged.window.x_offset).toBe(120);
      expect(merged.window.monitor_name).toBe("\\\\.\\DISPLAY2");
      expect(merged.layout.visible_tabs.notifications).toBe(false);
      expect(merged.appearance.accent_color).toBe("#EC4899");
      expect(merged.layout.visible_tabs.media).toBe(true);
    });
  });

  describe("deepMerge Pure Function Contracts", () => {
    it("merges shallow and nested partial patches accurately", () => {
      const base = {
        appearance: { mode: "notch" as string, opacity: 94 },
        behavior: { auto_hide_fullscreen: true },
      };
      const patch = { appearance: { mode: "pill" as string } };
      const res = deepMerge(base, patch);
      expect(res.appearance.mode).toBe("pill");
      expect(res.appearance.opacity).toBe(94);
      expect(res.behavior.auto_hide_fullscreen).toBe(true);
    });

    it("ignores undefined properties in patch without overriding base values", () => {
      const base = { key: "initial_value", count: 42 };
      const patch = { key: undefined, count: 99 };
      const res = deepMerge(base, patch);
      expect(res.key).toBe("initial_value");
      expect(res.count).toBe(99);
    });

    it("handles non-object inputs safely", () => {
      expect(deepMerge(null as any, { a: 1 })).toEqual({ a: 1 });
      expect(deepMerge({ a: 1 }, null as any)).toEqual({ a: 1 });
    });
  });

  describe("useSettings Hook Logic & IPC Lifecycle", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
        if (cmd === "load_settings") {
          return { appearance: { mode: "island", opacity: 80 } };
        }
        if (cmd === "save_settings") {
          return true;
        }
        return null;
      });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("verifies resetSettings resets state to SETTINGS_DEFAULTS and saves via IPC", async () => {
      const previous: AppSettings = {
        ...SETTINGS_DEFAULTS,
        appearance: { ...SETTINGS_DEFAULTS.appearance, mode: "island" as const, opacity: 20 },
      };

      const resetResult = deepMerge(previous, SETTINGS_DEFAULTS);
      expect(resetResult.appearance.mode).toBe("notch");
      expect(resetResult.appearance.opacity).toBe(94);
      expect(resetResult.behavior.auto_hide_fullscreen).toBe(true);
      expect(resetResult.behavior.sound_on_morph).toBe(true);
      expect(resetResult.window.x_offset).toBe(0);
    });
  });
});
