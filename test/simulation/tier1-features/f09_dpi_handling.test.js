// test/simulation/tier1-features/f09_dpi_handling.test.js
import { describe, it, expect, setTestScope } from "../framework/test-engine.js";
import { calculateWindowPosition, toPhysicalPixels, toLogicalPixels } from "../framework/geometry-oracle.js";

setTestScope("tier1", "F09");

describe("Feature 09: Multi-Monitor & DPI Handling", () => {
  it("T1-F09-01: 100% DPI (scale factor 1.0) geometry calculation", () => {
    const monitor = {
      position: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      scaleFactor: 1.0,
    };
    const pos = calculateWindowPosition(monitor, 450.0, 0);
    expect(pos.x).toBe(1920 / 2 - 450 / 2); // 735
    expect(pos.y).toBe(0);
    expect(pos.scale).toBe(1.0);
  });

  it("T1-F09-02: 125% DPI (scale factor 1.25) physical pixel scaling", () => {
    const logical = 200;
    const physical = toPhysicalPixels(logical, 1.25);
    expect(physical).toBe(250);
    expect(toLogicalPixels(physical, 1.25)).toBe(200);
  });

  it("T1-F09-03: 150% DPI (scale factor 1.5) physical pixel scaling", () => {
    const logical = 388;
    const physical = toPhysicalPixels(logical, 1.5);
    expect(physical).toBe(582);
    expect(toLogicalPixels(physical, 1.5)).toBe(388);
  });

  it("T1-F09-04: 200% DPI (scale factor 2.0) physical pixel scaling", () => {
    const logical = 140;
    const physical = toPhysicalPixels(logical, 2.0);
    expect(physical).toBe(280);
    expect(toLogicalPixels(physical, 2.0)).toBe(140);
  });

  it("T1-F09-05: Window centering on secondary monitor with negative origin", () => {
    const secondaryMonitor = {
      position: { x: -1920, y: 0 },
      size: { width: 1920, height: 1080 },
      scaleFactor: 1.0,
    };
    const pos = calculateWindowPosition(secondaryMonitor, 400.0, 10);
    expect(pos.x).toBe(-1920 + 1920 / 2 - 400 / 2); // -1160
    expect(pos.y).toBe(10);
  });
});
