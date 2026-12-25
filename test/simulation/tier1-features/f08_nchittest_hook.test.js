// test/simulation/tier1-features/f08_nchittest_hook.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { HitTestOracle, HTCLIENT, HTTRANSPARENT } from "../framework/hittest-oracle.js";

setTestScope("tier1", "F08");

describe("Feature 08: Win32 WM_NCHITTEST Subclass Hook", () => {
  let oracle;

  beforeEach(() => {
    // Standard idle pill shape: 140x34 with radius 17
    oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 10 });
  });

  it("T1-F08-01: Point strictly inside island body returns HTCLIENT", () => {
    // Center of the island: cx = 70, cy = 10 + 17 = 27
    const result = oracle.evaluateClientPoint(70, 27);
    expect(result).toBe(HTCLIENT);
  });

  it("T1-F08-02: Point strictly outside island boundary returns HTTRANSPARENT", () => {
    // Above the island
    expect(oracle.evaluateClientPoint(70, 5)).toBe(HTTRANSPARENT);
    // Below the island
    expect(oracle.evaluateClientPoint(70, 55)).toBe(HTTRANSPARENT);
    // Left of the island
    expect(oracle.evaluateClientPoint(-10, 27)).toBe(HTTRANSPARENT);
    // Right of the island
    expect(oracle.evaluateClientPoint(200, 27)).toBe(HTTRANSPARENT);
  });

  it("T1-F08-03: Point in top offset buffer zone returns HTTRANSPARENT", () => {
    // Within top offset: cy = 5 (between 0 and 10)
    expect(oracle.evaluateClientPoint(70, 5)).toBe(HTTRANSPARENT);
  });

  it("T1-F08-04: Point inside corner radius curve returns HTCLIENT", () => {
    // Inside the left curved cap: cx = 10, cy = 10 + 17 = 27 (dx = -7, dy = 0 -> 49 <= 289)
    expect(oracle.evaluateClientPoint(10, 27)).toBe(HTCLIENT);
  });

  it("T1-F08-05: Point in corner outside curve returns HTTRANSPARENT", () => {
    // Top-left corner outside circle: cx = 2, relY = 2 (dx = -15, dy = -15 -> 225 + 225 = 450 > 289)
    const cy = 10 + 2;
    expect(oracle.evaluateClientPoint(2, cy)).toBe(HTTRANSPARENT);
  });
});
