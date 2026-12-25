import { describe, it, expect } from "vitest";
import {
  getPillTargetStyle,
  PILL_BASE_DIMENSIONS,
} from "../../src/components/Pill/hooks/useWindowSync";
import { SETTINGS_DEFAULTS } from "../../src/types/settings";
import { deepMerge } from "../../src/hooks/useSettings";
import {
  clampHorizontalOffset,
  computeMaxHorizontalOffset,
} from "../../src/utils/geometry";

describe("Horizontal Position & Drag Constraints (real source)", () => {
  describe("Real pill dimensions used as OS window minimums", () => {
    it("exposes the idle dimensions (140x34) that executeWindowResize clamps to", () => {
      expect(PILL_BASE_DIMENSIONS.idle.width).toBe(140);
      expect(PILL_BASE_DIMENSIONS.idle.height).toBe(34);
    });

    it("keeps the boot dot below the idle minimums", () => {
      const boot = PILL_BASE_DIMENSIONS.boot;
      expect(boot.width).toBeLessThan(PILL_BASE_DIMENSIONS.idle.width);
      expect(boot.height).toBeLessThan(PILL_BASE_DIMENSIONS.idle.height);
    });

    it("returns real idle and expanded targets from getPillTargetStyle", () => {
      const idle = getPillTargetStyle("idle");
      const expanded = getPillTargetStyle("expanded");
      expect(idle.width).toBe(PILL_BASE_DIMENSIONS.idle.width);
      expect(idle.height).toBe(PILL_BASE_DIMENSIONS.idle.height);
      expect(expanded.width).toBeGreaterThan(idle.width);
      expect(expanded.height).toBeGreaterThan(idle.height);
    });
  });

  describe("Horizontal offset persistence via real settings code", () => {
    it("defaults to a centered offset", () => {
      expect(SETTINGS_DEFAULTS.window.x_offset).toBe(0);
      expect(SETTINGS_DEFAULTS.window.x_offsets_by_monitor).toEqual({});
    });

    it("stores an offset through deepMerge without clobbering other window settings", () => {
      const updated = deepMerge(SETTINGS_DEFAULTS, { window: { x_offset: 185 } });
      expect(updated.window.x_offset).toBe(185);
      expect(updated.window.y_offset).toBe(SETTINGS_DEFAULTS.window.y_offset);
      expect(updated.window.monitor_name).toBe(SETTINGS_DEFAULTS.window.monitor_name);
      expect(SETTINGS_DEFAULTS.window.x_offset).toBe(0);
    });

    it("stores negative offsets and per-monitor profiles", () => {
      const updated = deepMerge(SETTINGS_DEFAULTS, {
        window: { x_offset: -210, x_offsets_by_monitor: { "DISPLAY1|1920x1080": -210 } },
      });
      expect(updated.window.x_offset).toBe(-210);
      expect(updated.window.x_offsets_by_monitor["DISPLAY1|1920x1080"]).toBe(-210);
    });

    it("resets the offset to center", () => {
      const moved = deepMerge(SETTINGS_DEFAULTS, { window: { x_offset: 350 } });
      const reset = deepMerge(moved, { window: SETTINGS_DEFAULTS.window });
      expect(reset.window.x_offset).toBe(0);
    });
  });

  describe("Shared drag clamp implementation", () => {
    it("computes bounds from the real target width", () => {
      const idleWidth = getPillTargetStyle("idle").width;
      const expandedWidth = getPillTargetStyle("expanded").width;
      const idleMax = computeMaxHorizontalOffset(1920, idleWidth);
      const expandedMax = computeMaxHorizontalOffset(1920, expandedWidth);

      expect(idleMax).toBe(878);
      expect(expandedMax).toBeLessThan(idleMax);
    });

    it("clamps both directions and rounds like the backend", () => {
      expect(clampHorizontalOffset(1500, 878)).toBe(878);
      expect(clampHorizontalOffset(-1500, 878)).toBe(-878);
      expect(clampHorizontalOffset(12.6, 878)).toBe(13);
      expect(clampHorizontalOffset(Number.NaN, 878)).toBe(0);
    });

    it("never forces a positive offset on a monitor narrower than the pill", () => {
      expect(computeMaxHorizontalOffset(100, 140)).toBe(0);
      expect(clampHorizontalOffset(500, 0)).toBe(0);
    });
  });
});
