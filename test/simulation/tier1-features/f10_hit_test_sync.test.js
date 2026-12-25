// test/simulation/tier1-features/f10_hit_test_sync.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { HTCLIENT, HTTRANSPARENT } from "../framework/hittest-oracle.js";

setTestScope("tier1", "F10");

describe("Feature 10: Dynamic Hit-Test Region Sync", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F10-01: set_hit_test_shape updates active width and height", async () => {
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 388, height: 236, border_radius: 28, top_offset: 0 },
    });

    const shape = ipc.hitTestOracle.getShape();
    expect(shape.width).toBe(388);
    expect(shape.height).toBe(236);
  });

  it("T1-F10-02: set_hit_test_shape updates border radius", async () => {
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 300, height: 100, border_radius: 20, top_offset: 0 },
    });

    expect(ipc.hitTestOracle.getShape().border_radius).toBe(20);
  });

  it("T1-F10-03: set_hit_test_shape updates top offset", async () => {
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 200, height: 40, border_radius: 20, top_offset: 15 },
    });

    expect(ipc.hitTestOracle.getShape().top_offset).toBe(15);
  });

  it("T1-F10-04: Intermediate animation frame dimensions apply immediately", async () => {
    // Intermediate morphing step: 250x120
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 250, height: 120, border_radius: 25, top_offset: 5 },
    });

    expect(ipc.hitTestOracle.evaluateClientPoint(125, 65)).toBe(HTCLIENT);
    expect(ipc.hitTestOracle.evaluateClientPoint(260, 65)).toBe(HTTRANSPARENT);
  });

  it("T1-F10-05: Shape update reflects immediately in hit-test evaluation", async () => {
    // Initially idle 140x34
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 140, height: 34, border_radius: 17, top_offset: 0 },
    });
    // Point at cx=200 is outside
    expect(ipc.hitTestOracle.evaluateClientPoint(200, 17)).toBe(HTTRANSPARENT);

    // Expand to 388x236
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: 388, height: 236, border_radius: 28, top_offset: 0 },
    });
    // Now cx=200 is inside!
    expect(ipc.hitTestOracle.evaluateClientPoint(200, 17)).toBe(HTCLIENT);
  });
});
