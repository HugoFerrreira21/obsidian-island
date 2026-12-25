// test/simulation/tier3-interactions/dpi_hittest_resize.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { calculateWindowPosition, toPhysicalPixels } from "../framework/geometry-oracle.js";
import { HTCLIENT, HTTRANSPARENT } from "../framework/hittest-oracle.js";

setTestScope("tier3", "DPI-HitTest-Resize");

describe("Tier 3 Interaction: DPI Scaling & Hit-Test Resizing", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-DHR-01: Display DPI switch from 1.0 to 1.5 scales physical hit test dimensions proportionally", () => {
    const logicalShape = { width: 140, height: 34, border_radius: 17, top_offset: 0 };
    const physical100 = {
      width: toPhysicalPixels(logicalShape.width, 1.0),
      height: toPhysicalPixels(logicalShape.height, 1.0),
    };
    const physical150 = {
      width: toPhysicalPixels(logicalShape.width, 1.5),
      height: toPhysicalPixels(logicalShape.height, 1.5),
    };

    expect(physical100.width).toBe(140);
    expect(physical150.width).toBe(210);
  });

  it("T3-DHR-02: Multi-monitor mouse movement across monitor boundary properly maps coordinates", () => {
    const primaryMonitor = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
    const secondaryMonitor = { position: { x: 1920, y: 0 }, size: { width: 2560, height: 1440 }, scaleFactor: 1.25 };

    const posPrimary = calculateWindowPosition(primaryMonitor, 400);
    const posSecondary = calculateWindowPosition(secondaryMonitor, 400);

    expect(posPrimary.x).toBe(760);
    expect(posSecondary.x).toBe(1920 / 1.25 + (2560 / 1.25) / 2 - 200);
  });

  it("T3-DHR-03: Window resize on high-DPI monitor maintains hit-test circular corner bounds", async () => {
    // High DPI expanded state: 388x236 with radius 28
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 388, height: 236, border_radius: 28, top_offset: 0 },
    });

    // Center point inside
    expect(ipc.hitTestOracle.evaluateClientPoint(194, 118)).toBe(HTCLIENT);
    // Extreme corner outside curvature
    expect(ipc.hitTestOracle.evaluateClientPoint(2, 2)).toBe(HTTRANSPARENT);
  });

  it("T3-DHR-04: Moving window between monitors centers correctly without jumping", () => {
    const monA = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
    const monB = { position: { x: 0, y: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };

    const posA = calculateWindowPosition(monA, 300);
    const posB = calculateWindowPosition(monB, 300);

    expect(posA.x).toBe(posB.x); // Same horizontal center
    expect(posB.y).toBe(1080); // Vertically on top edge of secondary monitor
  });
});
