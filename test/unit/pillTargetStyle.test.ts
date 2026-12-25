import { describe, it, expect } from "vitest";
import { getPillTargetStyle } from "../../src/components/Pill/hooks/useWindowSync";
import { getPillTargetStyle as oracleGetPillTargetStyle } from "../simulation/framework/geometry-oracle.js";

describe("Unit: getPillTargetStyle Dimension & Style Contracts", () => {
  describe("Base Visual States", () => {
    it("should compute idle state dimensions (140x34, r:17, blur:14)", () => {
      const style = getPillTargetStyle("idle");
      expect(style.width).toBe(140);
      expect(style.height).toBe(34);
      expect(style.borderRadius).toBe(17);
      expect(style.blur).toBe(14);
      expect(style.shadow).toBe(0);
    });

    it("should compute hover state dimensions identical to idle", () => {
      const style = getPillTargetStyle("hover");
      expect(style.width).toBe(140);
      expect(style.height).toBe(34);
      expect(style.borderRadius).toBe(17);
      expect(style.blur).toBe(14);
      expect(style.shadow).toBe(0);
    });

    it("should compute notification state dimensions (356x78, r:24, blur:18)", () => {
      const style = getPillTargetStyle("notification");
      expect(style.width).toBe(356);
      expect(style.height).toBe(78);
      expect(style.borderRadius).toBe(24);
      expect(style.blur).toBe(18);
      expect(style.shadow).toBe(0);
    });

    it("should compute default expanded state dimensions (388x236, r:28, blur:20)", () => {
      const style = getPillTargetStyle("expanded");
      expect(style.width).toBe(388);
      expect(style.height).toBe(236);
      expect(style.borderRadius).toBe(28);
      expect(style.blur).toBe(20);
      expect(style.shadow).toBe(0);
    });

    it("should compute peek state dimensions (110x6, r:4, blur:10)", () => {
      const style = getPillTargetStyle("peek");
      expect(style.width).toBe(110);
      expect(style.height).toBe(6);
      expect(style.borderRadius).toBe(4);
      expect(style.blur).toBe(10);
      expect(style.shadow).toBe(0);
    });

    it("strictly matches the geometry oracle across every state and option family", () => {
      const cases: Array<[string, Parameters<typeof getPillTargetStyle>[1]]> = [
        ["idle", {}],
        ["idle", { has12HourClock: true }],
        ["hover", { has12HourClock: true, hasMedia: true }],
        ["hover", { hasMedia: true, hasBattery: true, hasNotifications: true }],
        ["peek", {}],
        ["peek", { customWidth: 120, customHeight: 8 }],
        ["notification", { customWidth: 360, customHeight: 80 }],
        ["expanded", {}],
        ["expanded", { activeTab: "media_tall" }],
        ["expanded", { activeTab: "notifications_compact" }],
        ["expanded", { customWidth: 460, customHeight: 250 }],
        ["volume_hud", {}],
        ["volume_hud", { customWidth: 250 }],
        ["bluetooth", {}],
        ["idle", { hasPrivacy: true }],
        ["idle", { hasPrivacy: true, hasBothPrivacy: true }],
        ["idle", { hasDownload: true }],
        ["idle", { hasMedia: true, hasPrivacy: true, hasDownload: true, hasNotifications: true }],
        ["idle", { customWidth: 200, customHeight: 40 }],
      ];

      for (const [state, options] of cases) {
        expect(getPillTargetStyle(state, options)).toEqual(oracleGetPillTargetStyle(state, options));
      }
    });
  });

  describe("Expanded Tab Presets", () => {
    it("should compute media_tall expanded dimensions (420x280, r:28)", () => {
      const style = getPillTargetStyle("expanded", { activeTab: "media_tall" });
      expect(style.width).toBe(420);
      expect(style.height).toBe(280);
      expect(style.borderRadius).toBe(28);
      expect(style.blur).toBe(20);
    });

    it("should compute notifications_compact expanded dimensions (420x220, r:28)", () => {
      const style = getPillTargetStyle("expanded", { activeTab: "notifications_compact" });
      expect(style.width).toBe(420);
      expect(style.height).toBe(220);
      expect(style.borderRadius).toBe(28);
      expect(style.blur).toBe(20);
    });

    it("should fallback other activeTab strings to default expanded dimensions", () => {
      const style = getPillTargetStyle("expanded", { activeTab: "settings" });
      expect(style.width).toBe(388);
      expect(style.height).toBe(236);
    });
  });

  describe("Indicator Additive Width Permutations in Idle State", () => {
    // Exact 8 combinations of (hasMedia: +32, hasBattery: +28, hasNotifications: +50, overlap: -2)
    const permutations = [
      { opts: {}, expectedW: 140, label: "No indicators active" },
      { opts: { hasMedia: true }, expectedW: 172, label: "Media only (+32)" },
      { opts: { hasBattery: true }, expectedW: 168, label: "Battery only (+28)" },
      { opts: { hasNotifications: true }, expectedW: 190, label: "Notifications only (+50)" },
      { opts: { hasMedia: true, hasBattery: true }, expectedW: 200, label: "Media + Battery (+32 +28)" },
      { opts: { hasMedia: true, hasNotifications: true }, expectedW: 222, label: "Media + Notifications (+32 +50)" },
      { opts: { hasBattery: true, hasNotifications: true }, expectedW: 216, label: "Battery + Notifications (+28 +50 -2 overlap)" },
      { opts: { hasMedia: true, hasBattery: true, hasNotifications: true }, expectedW: 248, label: "All indicators (+32 +28 +50 -2)" },
    ];

    for (const { opts, expectedW, label } of permutations) {
      it(`computes ${label} -> width: ${expectedW}`, () => {
        const style = getPillTargetStyle("idle", opts);
        expect(style.width).toBe(expectedW);
        expect(style.height).toBe(34);
        expect(style.borderRadius).toBe(17);
        expect(style.blur).toBe(14);
      });
    }
  });

  describe("Island vs Notch Mode Dimensions", () => {
    it("shares identical base width and height between island and notch modes", () => {
      const island = getPillTargetStyle("idle", { islandMode: "island" });
      const notch = getPillTargetStyle("idle", { islandMode: "notch" });
      expect(island.width).toBe(notch.width);
      expect(island.height).toBe(notch.height);
      expect(island.borderRadius).toBe(notch.borderRadius);
    });
  });

  describe("Custom Overrides & Robust Fallbacks", () => {
    it("allows customWidth and customHeight overrides in expanded state", () => {
      const style = getPillTargetStyle("expanded", { customWidth: 460, customHeight: 250 });
      expect(style.width).toBe(460);
      expect(style.height).toBe(250);
    });

    it("falls back to idle dimensions for unknown state string", () => {
      const style = getPillTargetStyle("invalid_state_xyz");
      expect(style.width).toBe(140);
      expect(style.height).toBe(34);
      expect(style.borderRadius).toBe(17);
    });

    it("falls back to idle dimensions for empty string, null, or undefined", () => {
      expect(getPillTargetStyle("").width).toBe(140);
      expect(getPillTargetStyle(null as any).width).toBe(140);
      expect(getPillTargetStyle(undefined as any).width).toBe(140);
    });

    it("never produces NaN or negative values for any computed property", () => {
      const states = ["idle", "hover", "notification", "volume_hud", "bluetooth", "expanded", "unknown"];
      for (const st of states) {
        const style = getPillTargetStyle(st, { hasMedia: true, hasBattery: true, hasNotifications: true });
        expect(Number.isFinite(style.width)).toBe(true);
        expect(Number.isFinite(style.height)).toBe(true);
        expect(Number.isFinite(style.borderRadius)).toBe(true);
        expect(style.width).toBeGreaterThan(0);
        expect(style.height).toBeGreaterThan(0);
        expect(style.borderRadius).toBeGreaterThan(0);
      }
    });
  });

  describe("Live Activities Dimensions & Multi-Badge Expansion", () => {
    it("computes hybrid Volume HUD preset (240x38)", () => {
      const style = getPillTargetStyle("volume_hud");
      expect(style.width).toBe(240);
      expect(style.height).toBe(38);
      expect(style.borderRadius).toBe(19);
    });

    it("computes AirPods-style Bluetooth toast preset (310x68)", () => {
      const style = getPillTargetStyle("bluetooth");
      expect(style.width).toBe(310);
      expect(style.height).toBe(68);
      expect(style.borderRadius).toBe(24);
    });

    it("expands idle width additively for privacy + downloads multi-badges", () => {
      expect(getPillTargetStyle("idle", { hasPrivacy: true }).width).toBe(166);
      expect(getPillTargetStyle("idle", { hasPrivacy: true, hasBothPrivacy: true }).width).toBe(178);
      expect(getPillTargetStyle("idle", { hasDownload: true }).width).toBe(186);
      expect(
        getPillTargetStyle("idle", {
          hasMedia: true,
          hasPrivacy: true,
          hasDownload: true,
          hasNotifications: true,
        }).width
      ).toBe(294);
    });
  });
});
