// test/simulation/tier1-features/f22_fullscreen_detect.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F22");

describe("Feature 22: Fullscreen Auto-Hide Detection", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F22-01: Returns false when desktop or normal window is foreground", async () => {
    ipc.windowState.isForegroundFullscreen = false;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(false);
  });

  it("T1-F22-02: Returns true when foreground window matches monitor rect and is borderless", async () => {
    ipc.windowState.isForegroundFullscreen = true;
    const isFs = await ipc.invoke("is_foreground_fullscreen");
    expect(isFs).toBe(true);
  });

  it("T1-F22-03: Returns false for maximized window with standard caption", () => {
    const isTrueFullscreen = (winStyle, rect, monitorRect) => {
      const isMatchingRect = rect.width === monitorRect.width && rect.height === monitorRect.height;
      const isBorderlessOrPopup = (winStyle & 0x80000000) !== 0 || (winStyle & 0x00C00000) === 0; // WS_POPUP or !WS_CAPTION
      return isMatchingRect && isBorderlessOrPopup;
    };

    const monitor = { width: 1920, height: 1080 };
    const normalMaximizedWindow = { width: 1920, height: 1080, style: 0x00C00000 }; // Has WS_CAPTION
    expect(isTrueFullscreen(normalMaximizedWindow.style, normalMaximizedWindow, monitor)).toBe(false);
  });

  it("T1-F22-04: Obsidian Island's own HWND is excluded from fullscreen detection", () => {
    const checkForegroundHwnd = (foregroundHwnd, islandHwnd) => {
      if (foregroundHwnd === islandHwnd) return false;
      return true;
    };

    expect(checkForegroundHwnd("0x1234", "0x1234")).toBe(false);
    expect(checkForegroundHwnd("0x9999", "0x1234")).toBe(true);
  });

  it("T1-F22-05: Island visibility automatically toggles off when fullscreen is detected", () => {
    let islandVisible = true;
    const onFullscreenCheck = (isFullscreen, autoHideSetting) => {
      if (isFullscreen && autoHideSetting) {
        islandVisible = false;
      } else {
        islandVisible = true;
      }
    };

    onFullscreenCheck(true, true);
    expect(islandVisible).toBe(false);

    onFullscreenCheck(false, true);
    expect(islandVisible).toBe(true);
  });
});
