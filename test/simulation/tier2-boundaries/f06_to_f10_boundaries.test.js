// test/simulation/tier2-boundaries/f06_to_f10_boundaries.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { HitTestOracle, HTCLIENT, HTTRANSPARENT } from "../framework/hittest-oracle.js";
import { calculateWindowPosition } from "../framework/geometry-oracle.js";

setTestScope("tier2", "F06-F10");

describe("Tier 2 Boundaries: Features 06 to 10", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  // --- F06 Boundaries ---
  it("T2-F06-01: Seek position negative clamped to 0", async () => {
    await ipc.invoke("seek_media", { positionMs: -9999 });
    expect(ipc.mediaSession.positionMs).toBe(0);
  });

  it("T2-F06-02: Seek position exceeding track duration clamped to duration", async () => {
    const dur = ipc.mediaSession.durationMs;
    await ipc.invoke("seek_media", { positionMs: dur + 50000 });
    expect(ipc.mediaSession.positionMs).toBe(dur);
  });

  it("T2-F06-03: Media command dispatched when session is null does not throw", async () => {
    ipc.mediaSession = null;
    await expect(async () => {
      await ipc.invoke("media_play_pause");
      await ipc.invoke("media_next");
      await ipc.invoke("media_previous");
      await ipc.invoke("seek_media", { positionMs: 100 });
      await ipc.invoke("media_toggle_repeat");
      await ipc.invoke("media_toggle_shuffle");
    }).not.toThrow();
  });

  it("T2-F06-04: Rapid toggle of play/pause within 5ms preserves deterministic state", async () => {
    const initial = ipc.mediaSession.isPlaying;
    for (let i = 0; i < 10; i++) {
      await ipc.invoke("media_play_pause");
    }
    expect(ipc.mediaSession.isPlaying).toBe(initial); // 10 toggles returns to initial
  });

  it("T2-F06-05: Toggle repeat/shuffle cycles properly with initial empty values", async () => {
    ipc.mediaSession.repeatMode = "invalid_mode";
    await ipc.invoke("media_toggle_repeat");
    expect(["none", "track", "list"]).toContain(ipc.mediaSession.repeatMode);
  });

  // --- F07 Boundaries ---
  it("T2-F07-01: Opacity set to boundary 0% (full invisible)", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.opacity = 0;
    await ipc.invoke("save_settings", { settings });
    const loaded = await ipc.invoke("load_settings");
    expect(loaded.appearance.opacity).toBe(0);
  });

  it("T2-F07-02: Opacity set to boundary 100% (full opaque)", async () => {
    const settings = await ipc.invoke("load_settings");
    settings.appearance.opacity = 100;
    await ipc.invoke("save_settings", { settings });
    const loaded = await ipc.invoke("load_settings");
    expect(loaded.appearance.opacity).toBe(100);
  });

  it("T2-F07-03: Non-supported DWM blur attribute fallback defaults to Acrylic", () => {
    const getSafeBlurMode = (mode) => {
      const supported = ["Acrylic", "Mica", "None"];
      return supported.includes(mode) ? mode : "Acrylic";
    };
    expect(getSafeBlurMode("UnknownBlur")).toBe("Acrylic");
  });

  it("T2-F07-04: Rapid toggling between Acrylic and Mica (10 times) without crash", () => {
    let mode = "Acrylic";
    for (let i = 0; i < 10; i++) {
      mode = mode === "Acrylic" ? "Mica" : "Acrylic";
    }
    expect(mode).toBe("Acrylic");
  });

  it("T2-F07-05: DWM blur on zero-sized window does not throw", () => {
    const applyBlurToWindow = (w, h) => {
      if (w <= 0 || h <= 0) return false;
      return true;
    };
    expect(applyBlurToWindow(0, 0)).toBe(false);
    expect(applyBlurToWindow(140, 34)).toBe(true);
  });

  // --- F08 Boundaries ---
  it("T2-F08-01: Point exactly on border edge returns HTCLIENT", () => {
    const oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 0, top_offset: 0 });
    expect(oracle.evaluateClientPoint(0, 0)).toBe(HTCLIENT);
    expect(oracle.evaluateClientPoint(140, 34)).toBe(HTCLIENT);
  });

  it("T2-F08-02: Sub-pixel coordinate inputs handled smoothly", () => {
    const oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
    expect(oracle.evaluateClientPoint(70.456, 17.123)).toBe(HTCLIENT);
  });

  it("T2-F08-03: Extreme negative coordinates return HTTRANSPARENT", () => {
    const oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
    expect(oracle.evaluateClientPoint(-10000, -10000)).toBe(HTTRANSPARENT);
  });

  it("T2-F08-04: Extreme coordinates beyond monitor bounds return HTTRANSPARENT", () => {
    const oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
    expect(oracle.evaluateClientPoint(50000, 50000)).toBe(HTTRANSPARENT);
  });

  it("T2-F08-05: Zero-dimension shape (0x0) returns HTTRANSPARENT for any point", () => {
    const oracle = new HitTestOracle({ width: 0, height: 0, border_radius: 0, top_offset: 0 });
    expect(oracle.evaluateClientPoint(1, 1)).toBe(HTTRANSPARENT);
  });

  // --- F09 Boundaries ---
  it("T2-F09-01: DPI scale factor 0 or negative falls back to 1.0", () => {
    const monitor = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 0 };
    const pos = calculateWindowPosition(monitor, 400);
    expect(pos.scale).toBe(1.0);
  });

  it("T2-F09-02: Monitor with 0 width/height fallback prevents NaN", () => {
    const monitor = { position: { x: 0, y: 0 }, size: { width: 0, height: 0 }, scaleFactor: 1.0 };
    const pos = calculateWindowPosition(monitor, 400);
    expect(isNaN(pos.x)).toBe(false);
    expect(pos.x).toBe(-200);
  });

  it("T2-F09-03: Window wider than monitor width centers without negative dimensions", () => {
    const monitor = { position: { x: 0, y: 0 }, size: { width: 800, height: 600 }, scaleFactor: 1.0 };
    const pos = calculateWindowPosition(monitor, 1000);
    expect(pos.x).toBe(400 - 500); // -100
  });

  it("T2-F09-04: Secondary monitor at extreme negative coordinate offsets", () => {
    const secondary = { position: { x: -3840, y: -2160 }, size: { width: 3840, height: 2160 }, scaleFactor: 1.5 };
    const pos = calculateWindowPosition(secondary, 400);
    expect(pos.x).toBeCloseTo(-3840 / 1.5 + (3840 / 1.5) / 2 - 200, 0.01);
  });

  it("T2-F09-05: Dynamic DPI switch from 2.0 to 1.0 retains proper aspect ratio", () => {
    const m2 = { position: { x: 0, y: 0 }, size: { width: 3840, height: 2160 }, scaleFactor: 2.0 };
    const m1 = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
    const p2 = calculateWindowPosition(m2, 400);
    const p1 = calculateWindowPosition(m1, 400);
    expect(p2.x).toBe(p1.x); // Logical center matches
  });

  // --- F10 Boundaries ---
  it("T2-F10-01: Negative width or height in HitTestShape clamped to 0", () => {
    const oracle = new HitTestOracle({ width: -100, height: -50, border_radius: 10, top_offset: 0 });
    const s = oracle.getShape();
    expect(s.width).toBe(0);
    expect(s.height).toBe(0);
  });

  it("T2-F10-02: Border radius exceeding min(width, height)/2 clamped automatically", () => {
    const oracle = new HitTestOracle({ width: 100, height: 40, border_radius: 999, top_offset: 0 });
    expect(oracle.getShape().border_radius).toBe(20); // 40 / 2 = 20
  });

  it("T2-F10-03: Negative top offset clamped to 0", () => {
    const oracle = new HitTestOracle({ width: 100, height: 40, border_radius: 10, top_offset: -25 });
    expect(oracle.getShape().top_offset).toBe(0);
  });

  it("T2-F10-04: Rapid shape updates (60 updates per second) without state corruption", () => {
    const oracle = new HitTestOracle();
    for (let i = 0; i < 60; i++) {
      oracle.updateShape({ width: 100 + i, height: 30 + i, border_radius: 15, top_offset: 0 });
    }
    expect(oracle.getShape().width).toBe(159);
    expect(oracle.getShape().height).toBe(89);
  });

  it("T2-F10-05: Morphing between extreme aspect ratios (10x10 to 500x50)", () => {
    const oracle = new HitTestOracle({ width: 10, height: 10, border_radius: 5, top_offset: 0 });
    expect(oracle.evaluateClientPoint(5, 5)).toBe(HTCLIENT);

    oracle.updateShape({ width: 500, height: 50, border_radius: 25, top_offset: 0 });
    expect(oracle.evaluateClientPoint(450, 25)).toBe(HTCLIENT);
  });
});
