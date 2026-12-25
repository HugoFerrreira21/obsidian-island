// test/simulation/tier1-features/f18_use_window_sync.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { getPillTargetStyle } from "../framework/geometry-oracle.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F18");

describe("Feature 18: useWindowSync Hook", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F18-01: Target style calculates expanded dimensions (388x236, r:28)", () => {
    const style = getPillTargetStyle("expanded");
    expect(style.width).toBe(388);
    expect(style.height).toBe(236);
    expect(style.borderRadius).toBe(28);
  });

  it("T1-F18-02: Target style calculates collapsed idle dimensions (140x34, r:17)", () => {
    const style = getPillTargetStyle("idle");
    expect(style.width).toBe(140);
    expect(style.height).toBe(34);
    expect(style.borderRadius).toBe(17);
  });

  it("T1-F18-03: Indicators expand width: media (+32), battery (+28), notifications (+50)", () => {
    const withMedia = getPillTargetStyle("idle", { hasMedia: true });
    expect(withMedia.width).toBe(140 + 32);

    const withBattery = getPillTargetStyle("idle", { hasBattery: true });
    expect(withBattery.width).toBe(140 + 28);

    const withNotifs = getPillTargetStyle("idle", { hasNotifications: true });
    expect(withNotifs.width).toBe(140 + 50);
  });

  it("T1-F18-04: Combined battery and notifications adjusts width overlap (-2)", () => {
    const combined = getPillTargetStyle("idle", { hasBattery: true, hasNotifications: true });
    expect(combined.width).toBe(140 + 28 + 50 - 2); // 216
  });

  it("T1-F18-05: IPC resize_and_center dispatched with target dimensions", async () => {
    const target = getPillTargetStyle("expanded");
    await ipc.invoke("resize_and_center", { width: target.width, height: target.height });
    expect(ipc.windowState.width).toBe(388);
    expect(ipc.windowState.height).toBe(236);
  });
});
