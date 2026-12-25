// test/simulation/tier1-features/f11_rust_core.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F11");

describe("Feature 11: Rust Core Submodule (core/)", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F11-01: Core module exports window management interfaces", async () => {
    // resize_and_center, get_scale_factor
    await ipc.invoke("resize_and_center", { width: 300, height: 100 });
    expect(ipc.windowState.width).toBe(300);
    expect(ipc.windowState.height).toBe(100);

    const scale = await ipc.invoke("get_scale_factor");
    expect(scale).toBe(1.0);
  });

  it("T1-F11-02: Core module exports settings persistence interfaces", async () => {
    const settings = await ipc.invoke("load_settings");
    expect(settings).toBeTruthy();
    expect(settings.appearance).toBeTruthy();
    expect(settings.appearance.mode).toBe("notch");
  });

  it("T1-F11-03: Core module exports fullscreen detection interfaces", async () => {
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(typeof isFs).toBe("boolean");
  });

  it("T1-F11-04: Core module exports multi-monitor and workflow dispatch interfaces", async () => {
    const monitors = await ipc.invoke("list_monitors");
    expect(Array.isArray(monitors)).toBe(true);
    expect(monitors.length >= 1).toBe(true);

    let workflowAction = null;
    ipc.listen("workflow-action", (ev) => {
      workflowAction = ev.payload;
    });

    await ipc.invoke("dispatch_workflow_action", {
      actionId: "toggle_expand",
      source: "tray",
    });

    expect(workflowAction).toBeTruthy();
    expect(workflowAction.actionId).toBe("toggle_expand");
    expect(workflowAction.source).toBe("tray");
  });

  it("T1-F11-05: Core subsystem initialization does not panic", () => {
    expect(() => {
      const coreSim = new IpcSimulator();
      expect(coreSim.windowState.visible).toBe(true);
    }).not.toThrow();
  });
});
