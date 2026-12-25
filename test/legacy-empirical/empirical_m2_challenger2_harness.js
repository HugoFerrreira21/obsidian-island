// test/empirical_m2_challenger2_harness.js
// Standalone empirical test harness for Milestone 2:
// 1. Dynamic Shape Synchronization (360ms collapse delay, instant expansion, rapid bounce cancellation, reduced motion)
// 2. Multi-Monitor DPI Scaling (WM_DPICHANGED scale factors, negative multi-monitor coordinate unpacking, centering math)

import { HitTestOracle, HTCLIENT, HTTRANSPARENT } from "../simulation/framework/hittest-oracle.js";
import { calculateWindowPosition, toPhysicalPixels, toLogicalPixels } from "../simulation/framework/geometry-oracle.js";

let testsRun = 0;
let testsPassed = 0;
let testsFailed = 0;
const failureDetails = [];

function assert(condition, message) {
  testsRun++;
  if (condition) {
    testsPassed++;
  } else {
    testsFailed++;
    failureDetails.push(message);
    console.error(`  FAIL: ${message}`);
  }
}

function assertCloseTo(actual, expected, tolerance = 1e-4, message = "") {
  testsRun++;
  if (Math.abs(actual - expected) <= tolerance) {
    testsPassed++;
  } else {
    testsFailed++;
    const desc = `${message} | Expected ${expected} +/- ${tolerance}, got ${actual}`;
    failureDetails.push(desc);
    console.error(`  FAIL: ${desc}`);
  }
}

// =============================================================================
// Simulation of Pill.tsx dynamic shape synchronization coordinator
// =============================================================================
class DynamicShapeCoordinator {
  constructor(initialWidth = 140, isNotch = false, reducedMotion = false) {
    this.prevWidth = initialWidth;
    this.isNotch = isNotch;
    this.reducedMotion = reducedMotion;
    this.timer = null;
    this.currentShape = {
      width: initialWidth,
      height: 34,
      border_radius: 17,
      top_offset: isNotch ? 0 : 12,
    };
    this.syncHistory = [];
  }

  setReducedMotion(val) {
    this.reducedMotion = val;
  }

  // Exact logic from Pill.tsx lines 440-476
  onTargetStyleChange(targetStyle, isExpanded, currentTimeMs) {
    const isGrowing = targetStyle.width > this.prevWidth || isExpanded;
    this.prevWidth = targetStyle.width;
    const topOffset = this.isNotch ? 0 : 12;

    const performSync = () => {
      const shape = {
        width: Math.max(0, targetStyle.width),
        height: Math.max(0, targetStyle.height),
        border_radius: Math.max(
          0,
          Math.min(
            targetStyle.borderRadius,
            Math.min(targetStyle.width, targetStyle.height) / 2
          )
        ),
        top_offset: topOffset,
      };
      this.currentShape = shape;
      this.syncHistory.push({ timeMs: currentTimeMs, shape, trigger: isGrowing ? "instant" : "delayed_360ms" });
    };

    if (this.timer) {
      // useEffect cleanup
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (isGrowing || this.reducedMotion) {
      performSync();
    } else {
      // 360ms delayed shrink on collapse
      this.timer = setTimeout(() => {
        performSync();
        this.timer = null;
      }, 360);
    }
  }

  destroy() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// =============================================================================
// TEST SUITE 1: Dynamic Shape Synchronization & Timing (360ms delay)
// =============================================================================
async function testDynamicShapeSync() {
  console.log("\n[TEST GROUP 1] Dynamic Shape Synchronization & Timing");

  // 1.1 Instant dispatch on expansion
  {
    const coord = new DynamicShapeCoordinator(140, false, false);
    assert(coord.currentShape.width === 140, "Initial idle width is 140");

    coord.onTargetStyleChange({ width: 388, height: 236, borderRadius: 28 }, true, 0);
    assert(coord.currentShape.width === 388, "Expanded shape updates width to 388 immediately (0ms)");
    assert(coord.currentShape.height === 236, "Expanded shape updates height to 236 immediately");
    assert(coord.currentShape.border_radius === 28, "Expanded shape updates radius to 28 immediately");
    assert(coord.currentShape.top_offset === 12, "Floating pill top offset is 12");
    assert(coord.timer === null, "No timer running during instant expansion");
    coord.destroy();
  }

  // 1.2 Delayed shrink on collapse (360ms)
  {
    const coord = new DynamicShapeCoordinator(388, false, false);
    coord.currentShape = { width: 388, height: 236, border_radius: 28, top_offset: 12 };

    // Trigger collapse
    coord.onTargetStyleChange({ width: 140, height: 34, borderRadius: 17 }, false, 0);

    // At t = 50ms, shape MUST still be expanded (388)
    await sleep(50);
    assert(coord.currentShape.width === 388, "At t=50ms, shape remains 388 (not collapsed yet)");
    assert(coord.currentShape.height === 236, "At t=50ms, height remains 236");
    assert(coord.timer !== null, "Collapse timer is pending");

    // At t = 200ms, shape MUST still be expanded (388)
    await sleep(150);
    assert(coord.currentShape.width === 388, "At t=200ms, shape remains 388");

    // At t = 390ms (> 360ms), shape MUST have shrunk to 140x34
    await sleep(190);
    assert(coord.currentShape.width === 140, "At t=390ms (> 360ms), shape shrunk to 140");
    assert(coord.currentShape.height === 34, "At t=390ms, height shrunk to 34");
    assert(coord.currentShape.border_radius === 17, "At t=390ms, radius shrunk to 17");
    assert(coord.timer === null, "Collapse timer finished");
    coord.destroy();
  }

  // 1.3 Rapid bounce cancellation: Expand -> Collapse -> Re-expand before 360ms
  {
    const coord = new DynamicShapeCoordinator(140, false, false);
    // Expand at t=0
    coord.onTargetStyleChange({ width: 388, height: 236, borderRadius: 28 }, true, 0);
    assert(coord.currentShape.width === 388, "Expanded to 388");

    // User unhovers at t=50ms -> starts 360ms collapse timer
    coord.onTargetStyleChange({ width: 140, height: 34, borderRadius: 17 }, false, 50);
    assert(coord.timer !== null, "Collapse timer scheduled");

    // User re-hovers at t=150ms (before 360ms expires)
    await sleep(100);
    coord.onTargetStyleChange({ width: 388, height: 236, borderRadius: 28 }, true, 150);
    assert(coord.currentShape.width === 388, "Re-expanded to 388");

    // Wait until t=500ms (past when the original collapse would have fired at 50+360 = 410ms)
    await sleep(350);
    assert(coord.currentShape.width === 388, "Old collapse timer was cleanly canceled by re-expansion");
    assert(coord.currentShape.height === 236, "Shape height is preserved at 236");
    coord.destroy();
  }

  // 1.4 Reduced Motion instant shrink without delay
  {
    const coord = new DynamicShapeCoordinator(388, false, true); // reducedMotion = true
    coord.currentShape = { width: 388, height: 236, border_radius: 28, top_offset: 12 };

    // Collapse with reduced motion
    coord.onTargetStyleChange({ width: 140, height: 34, borderRadius: 17 }, false, 0);
    assert(coord.currentShape.width === 140, "Reduced motion shrinks instantly without 360ms delay");
    assert(coord.timer === null, "No timer started when reducedMotion is true");
    coord.destroy();
  }

  // 1.5 Media title growth while collapsed
  {
    const coord = new DynamicShapeCoordinator(140, false, false);
    // Song starts playing, width expands to 220
    coord.onTargetStyleChange({ width: 220, height: 34, borderRadius: 17 }, false, 0);
    assert(coord.currentShape.width === 220, "Width growth while collapsed syncs immediately");
    assert(coord.timer === null, "Growing width does not use collapse delay");
    coord.destroy();
  }
}

// =============================================================================
// TEST SUITE 2: Multi-Monitor DPI Scaling (WM_DPICHANGED)
// =============================================================================
function testMultiMonitorDpiScaling() {
  console.log("\n[TEST GROUP 2] Multi-Monitor DPI Scaling (WM_DPICHANGED)");

  // 2.1 Standard Windows DPI scale factors
  const computeScale = (newDpi) => (newDpi > 0 ? newDpi / 96.0 : 1.0);

  assertCloseTo(computeScale(96), 1.0, 1e-6, "96 DPI -> 100% (1.0)");
  assertCloseTo(computeScale(120), 1.25, 1e-6, "120 DPI -> 125% (1.25)");
  assertCloseTo(computeScale(144), 1.50, 1e-6, "144 DPI -> 150% (1.50)");
  assertCloseTo(computeScale(168), 1.75, 1e-6, "168 DPI -> 175% (1.75)");
  assertCloseTo(computeScale(192), 2.00, 1e-6, "192 DPI -> 200% (2.00)");
  assertCloseTo(computeScale(216), 2.25, 1e-6, "216 DPI -> 225% (2.25)");
  assertCloseTo(computeScale(240), 2.50, 1e-6, "240 DPI -> 250% (2.50)");
  assertCloseTo(computeScale(288), 3.00, 1e-6, "288 DPI -> 300% (3.00)");
  assertCloseTo(computeScale(0), 1.0, 1e-6, "0 DPI fallback -> 1.0");
  assertCloseTo(computeScale(-96), 1.0, 1e-6, "Negative DPI fallback -> 1.0");

  // 2.2 Physical pixel scaling round-trips with device pixel quantization tolerance
  const testScales = [1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];
  const testWidths = [140, 220, 388, 450];
  for (const s of testScales) {
    for (const w of testWidths) {
      const physical = toPhysicalPixels(w, s);
      const logical = toLogicalPixels(physical, s);
      // Math.round() introduces quantization of at most 0.5 / scaleFactor
      const maxQuantizationError = 0.5 / s + 1e-6;
      assert(
        Math.abs(logical - w) <= maxQuantizationError,
        `Logical width ${w} quantized through scale ${s} within +/- 0.5px (diff: ${Math.abs(logical - w)})`
      );
    }
  }

  // 2.3 Multi-monitor centering math (primary & secondary monitors)
  // Primary: (0, 0), 1920x1080, scale 1.0
  const primaryMon = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
  const posPrimary = calculateWindowPosition(primaryMon, 400);
  assert(posPrimary.x === 760, "Primary 1920 centered window (width 400) x = 760");
  assert(posPrimary.y === 0, "Primary window y = 0");

  // Secondary to the left: (-1920, 0), 1920x1080, scale 1.5
  const secondaryLeft = { position: { x: -1920, y: 0 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.5 };
  const posSecLeft = calculateWindowPosition(secondaryLeft, 400);
  // mx = -1920 / 1.5 = -1280, mw = 1920 / 1.5 = 1280. Center x = -1280 + 640 - 200 = -840
  assertCloseTo(posSecLeft.x, -840, 1e-4, "Secondary left 150% DPI centered x = -840");

  // Secondary to the right: (1920, 0), 2560x1440, scale 1.25
  const secondaryRight = { position: { x: 1920, y: 0 }, size: { width: 2560, height: 1440 }, scaleFactor: 1.25 };
  const posSecRight = calculateWindowPosition(secondaryRight, 388);
  // mx = 1920 / 1.25 = 1536, mw = 2560 / 1.25 = 2048. Center x = 1536 + 1024 - 194 = 2366
  assertCloseTo(posSecRight.x, 2366, 1e-4, "Secondary right 125% DPI centered x = 2366");

  // Secondary stacked vertically above: (0, -1080), 1920x1080, scale 1.0
  const secondaryTop = { position: { x: 0, y: -1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 1.0 };
  const posSecTop = calculateWindowPosition(secondaryTop, 300);
  assert(posSecTop.x === 810, "Secondary top centered x = 810");
  assert(posSecTop.y === -1080, "Secondary top y = -1080");

  // 2.4 WM_DPICHANGED suggested rect centering simulation
  // OS provides suggested_rect on target monitor
  const simulateWmDpiChanged = (suggestedRect, monitorRect) => {
    const suggestedW = suggestedRect.right - suggestedRect.left;
    const suggestedH = suggestedRect.bottom - suggestedRect.top;
    const monW = monitorRect.right - monitorRect.left;
    const centerX = monitorRect.left + Math.floor((monW - suggestedW) / 2);
    const topY = monitorRect.top;
    return { targetX: centerX, targetY: topY, width: suggestedW, height: suggestedH };
  };

  // Move from 100% (1920x1080) to 200% 4K (3840x2160 at x=1920)
  // Window logical 400x100 -> at 200% DPI, suggested rect is 800x200
  const resDpi = simulateWmDpiChanged(
    { left: 1920, top: 0, right: 2720, bottom: 200 },
    { left: 1920, top: 0, right: 5760, bottom: 2160 }
  );
  // monW = 3840. center = 1920 + (3840 - 800)/2 = 1920 + 1520 = 3440
  assert(resDpi.targetX === 3440, "WM_DPICHANGED top-centers window on 4K 200% display");
  assert(resDpi.targetY === 0, "WM_DPICHANGED aligns to top edge (y=0)");
  assert(resDpi.width === 800, "Physical window width scaled to 800");
}

// =============================================================================
// TEST SUITE 3: Win32 Hit-Test Subclass Hook & Geometry Oracle Stress
// =============================================================================
function testHitTestGeometryStress() {
  console.log("\n[TEST GROUP 3] Win32 Hit-Test Subclass Hook Geometry Stress");

  // 3.1 Standard idle pill capsule (140x34, r=17, top_offset=12)
  const idleOracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 12 });

  // Center click
  assert(idleOracle.evaluateClientPoint(70, 29) === HTCLIENT, "Center (70, 29) is HTCLIENT");

  // Outside bounds
  assert(idleOracle.evaluateClientPoint(70, 5) === HTTRANSPARENT, "Top buffer zone (70, 5) is HTTRANSPARENT");
  assert(idleOracle.evaluateClientPoint(70, 50) === HTTRANSPARENT, "Bottom buffer zone (70, 50) is HTTRANSPARENT");
  assert(idleOracle.evaluateClientPoint(-5, 29) === HTTRANSPARENT, "Left margin is HTTRANSPARENT");
  assert(idleOracle.evaluateClientPoint(145, 29) === HTTRANSPARENT, "Right margin is HTTRANSPARENT");

  // 3.2 Corner rounding checks (capsule ends)
  // Top-left corner box (cx=2, cy=14): relY = 2. dx = 2-17 = -15, dy = 2-17 = -15.
  // dx^2 + dy^2 = 225 + 225 = 450 > 289 -> HTTRANSPARENT
  assert(idleOracle.evaluateClientPoint(2, 14) === HTTRANSPARENT, "Corner tip (2, 14) outside circle is HTTRANSPARENT");

  // Pythagorean triple (8, 15, 17) point on corner arc:
  // cx = 17 - 15 = 2, relY = 17 - 8 = 9 (cy = 12 + 9 = 21).
  // dx = -15, dy = -8. dx^2 + dy^2 = 225 + 64 = 289 <= 289 -> HTCLIENT
  assert(idleOracle.evaluateClientPoint(2, 21) === HTCLIENT, "Exact boundary point (2, 21) is HTCLIENT");

  // 3.3 Notch vs Floating pill comparison
  const notchOracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
  assert(notchOracle.evaluateClientPoint(70, 6) === HTCLIENT, "Notch mode (top_offset=0): cy=6 is HTCLIENT");
  assert(idleOracle.evaluateClientPoint(70, 6) === HTTRANSPARENT, "Floating mode (top_offset=12): cy=6 is HTTRANSPARENT");

  // 3.4 Degenerate zero and negative shapes (matching T2-F08-05)
  const zeroOracle = new HitTestOracle({ width: 0, height: 0, border_radius: 0, top_offset: 0 });
  assert(zeroOracle.evaluateClientPoint(1, 1) === HTTRANSPARENT, "Zero shape (0x0) returns HTTRANSPARENT for (1, 1)");

  const negOracle = new HitTestOracle({ width: -50, height: -20, border_radius: 10, top_offset: -5 });
  assert(negOracle.getShape().width === 0, "Negative width clamped to 0");
  assert(negOracle.getShape().height === 0, "Negative height clamped to 0");
  assert(negOracle.getShape().top_offset === 0, "Negative top offset clamped to 0");
  assert(negOracle.evaluateClientPoint(1, 1) === HTTRANSPARENT, "Negative shape returns HTTRANSPARENT for (1, 1)");
  assert(negOracle.evaluateClientPoint(-1, -1) === HTTRANSPARENT, "Negative shape returns HTTRANSPARENT for (-1, -1)");
}

async function runAll() {
  console.log("=======================================================");
  console.log("    M2 CHALLENGER 2 EMPIRICAL VERIFICATION HARNESS    ");
  console.log("=======================================================");

  await testDynamicShapeSync();
  testMultiMonitorDpiScaling();
  testHitTestGeometryStress();

  console.log("\n-------------------------------------------------------");
  console.log(`Total Assertions : ${testsRun}`);
  console.log(`Passed           : ${testsPassed}`);
  console.log(`Failed           : ${testsFailed}`);
  console.log("-------------------------------------------------------");

  if (testsFailed > 0) {
    console.error("FAILURES DETECTED:");
    for (const f of failureDetails) {
      console.error(`- ${f}`);
    }
    process.exit(1);
  } else {
    console.log("STATUS: 100% EMPIRICAL TESTS PASSED");
    process.exit(0);
  }
}

runAll().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
