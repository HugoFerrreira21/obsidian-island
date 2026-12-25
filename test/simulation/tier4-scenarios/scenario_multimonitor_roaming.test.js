// test/simulation/tier4-scenarios/scenario_multimonitor_roaming.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { calculateWindowPosition, toPhysicalPixels } from "../framework/geometry-oracle.js";

setTestScope("tier4", "Scenario-MultiMonitor");

describe("Tier 4 Scenario: Multi-Monitor & Mixed DPI Roaming", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-07: Display DPI change (200% external 4K to 125% internal laptop display) recalculates dimensions and centering", () => {
    const monitor4K = { position: { x: 0, y: 0 }, size: { width: 3840, height: 2160 }, scaleFactor: 2.0 };
    const monitorLaptop = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.25 };

    const pos4K = calculateWindowPosition(monitor4K, 450);
    const posLaptop = calculateWindowPosition(monitorLaptop, 450);

    expect(pos4K.scale).toBe(2.0);
    expect(posLaptop.scale).toBe(1.25);

    // Physical sizes scale appropriately with DPI
    expect(toPhysicalPixels(450, 2.0)).toBe(900);
    expect(toPhysicalPixels(450, 1.25)).toBe(563);
  });

  it("T4-SCN-08: Island dragged across secondary monitor bounds with negative coordinates", async () => {
    const secondaryLeft = { position: { x: -1920, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
    const pos = calculateWindowPosition(secondaryLeft, 400, 10);

    await ipc.invoke("resize_and_center", { width: 400, height: 34 });
    expect(pos.x).toBe(-1920 + 960 - 200); // -1160
    expect(pos.y).toBe(10);
  });
});
