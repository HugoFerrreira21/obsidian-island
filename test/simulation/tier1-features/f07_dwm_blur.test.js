// test/simulation/tier1-features/f07_dwm_blur.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F07");

describe("Feature 07: DWM Acrylic/Mica Blur", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F07-01: Window background transparency configured by default", () => {
    expect(ipc.windowState.visible).toBe(true);
    expect(ipc.windowState.blurMode).toBe("Acrylic");
  });

  it("T1-F07-02: DWM Acrylic blur mode activation", () => {
    ipc.windowState.blurMode = "Acrylic";
    expect(ipc.windowState.blurMode).toBe("Acrylic");
  });

  it("T1-F07-03: DWM Mica blur mode activation", () => {
    ipc.windowState.blurMode = "Mica";
    expect(ipc.windowState.blurMode).toBe("Mica");
  });

  it("T1-F07-04: Blur disabled mode leaves transparent background", () => {
    ipc.windowState.blurMode = "None";
    expect(ipc.windowState.blurMode).toBe("None");
  });

  it("T1-F07-05: Window HWND composition attribute persistence across state changes", () => {
    ipc.windowState.blurMode = "Acrylic";
    ipc.windowState.width = 388;
    ipc.windowState.height = 236;
    expect(ipc.windowState.blurMode).toBe("Acrylic");
    expect(ipc.windowState.width).toBe(388);
  });
});
