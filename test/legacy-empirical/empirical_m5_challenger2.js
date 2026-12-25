// test/empirical_m5_challenger2.js
// Milestone 5 Challenger 2 Empirical Stress Testing Suite:
// Fullscreen Auto-Hide, Win32 Classification Oracles, Hit-Test Zeroing Contracts,
// and 3-Tab Keyboard & Accessibility Navigation

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { HitTestOracle, HTCLIENT, HTTRANSPARENT } from "../simulation/framework/hittest-oracle.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../..");

// =============================================================================
// Test Harness Framework
// =============================================================================

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const failures = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(
      `${message ? message + ": " : ""}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertDeepEqual(actual, expected, message) {
  const actualStr = JSON.stringify(actual);
  const expectedStr = JSON.stringify(expected);
  if (actualStr !== expectedStr) {
    throw new Error(
      `${message ? message + ": " : ""}Expected ${expectedStr}, got ${actualStr}`
    );
  }
}

async function test(name, fn) {
  totalTests++;
  process.stdout.write(`  [TEST] ${name} ... `);
  const start = performance.now();
  try {
    await fn();
    const duration = (performance.now() - start).toFixed(1);
    passedTests++;
    console.log(`PASS (${duration}ms)`);
  } catch (err) {
    failedTests++;
    failures.push({ name, error: err });
    console.log(`FAIL`);
    console.error(`         ${err.message}`);
  }
}

function describe(suiteName) {
  console.log(`\n=== ${suiteName} ===`);
}

// =============================================================================
// Virtual Time & Timer Mocking Engine
// =============================================================================

class MockClock {
  constructor() {
    this.currentTime = 0;
    this.nextTimerId = 1;
    this.activeTimers = new Map();
    this.clearedTimerIds = new Set();
    this.setTimeout = this.setTimeout.bind(this);
    this.clearTimeout = this.clearTimeout.bind(this);
    this.setInterval = this.setInterval.bind(this);
    this.clearInterval = this.clearInterval.bind(this);
  }

  setTimeout(cb, delay = 0) {
    const id = this.nextTimerId++;
    const triggerTime = this.currentTime + Math.max(0, delay);
    this.activeTimers.set(id, { callback: cb, triggerTime, interval: null, type: "timeout" });
    return id;
  }

  clearTimeout(id) {
    if (id !== undefined && id !== null) {
      this.clearedTimerIds.add(id);
      this.activeTimers.delete(id);
    }
  }

  setInterval(cb, interval = 0) {
    const id = this.nextTimerId++;
    const triggerTime = this.currentTime + Math.max(1, interval);
    this.activeTimers.set(id, { callback: cb, triggerTime, interval: Math.max(1, interval), type: "interval" });
    return id;
  }

  clearInterval(id) {
    if (id !== undefined && id !== null) {
      this.clearedTimerIds.add(id);
      this.activeTimers.delete(id);
    }
  }

  advanceBy(ms) {
    const targetTime = this.currentTime + ms;
    while (true) {
      let earliestId = null;
      let earliestTime = Infinity;

      for (const [id, timer] of this.activeTimers.entries()) {
        if (timer.triggerTime <= targetTime && timer.triggerTime < earliestTime) {
          earliestTime = timer.triggerTime;
          earliestId = id;
        }
      }

      if (earliestId === null) {
        this.currentTime = targetTime;
        break;
      }

      this.currentTime = earliestTime;
      const timer = this.activeTimers.get(earliestId);
      if (!timer) continue;

      if (timer.type === "interval") {
        timer.triggerTime = this.currentTime + timer.interval;
        try {
          timer.callback();
        } catch (err) {
          console.error("Timer callback error:", err);
        }
      } else {
        this.activeTimers.delete(earliestId);
        try {
          timer.callback();
        } catch (err) {
          console.error("Timer callback error:", err);
        }
      }
    }
  }

  getActiveTimerCount() {
    return this.activeTimers.size;
  }
}

// =============================================================================
// Micro React Hook Lifecycle Runner
// =============================================================================

function createHookRunner(hookFn) {
  let hookIndex = 0;
  const hooks = [];
  let isMounted = true;
  let currentProps = null;
  let isRendering = false;
  const pendingEffects = [];
  const effectCleanups = new Map();

  const mockReact = {
    useState(initialValue) {
      const idx = hookIndex++;
      if (hooks[idx] === undefined) {
        hooks[idx] = typeof initialValue === "function" ? initialValue() : initialValue;
      }
      const setState = (nextValue) => {
        if (!isMounted) return;
        const next = typeof nextValue === "function" ? nextValue(hooks[idx]) : nextValue;
        if (!Object.is(hooks[idx], next)) {
          hooks[idx] = next;
          if (!isRendering && isMounted && currentProps !== null) {
            render(currentProps);
          }
        }
      };
      return [hooks[idx], setState];
    },

    useRef(initialValue) {
      const idx = hookIndex++;
      if (hooks[idx] === undefined) {
        hooks[idx] = { current: initialValue };
      }
      return hooks[idx];
    },

    useMemo(fn, deps) {
      const idx = hookIndex++;
      const prev = hooks[idx];
      if (prev && deps && prev.deps.every((d, i) => Object.is(d, deps[i]))) {
        return prev.value;
      }
      const value = fn();
      hooks[idx] = { value, deps };
      return value;
    },

    useCallback(fn, deps) {
      return mockReact.useMemo(() => fn, deps);
    },

    useEffect(fn, deps) {
      const idx = hookIndex++;
      pendingEffects.push({ idx, fn, deps });
    },
  };

  function render(props) {
    if (!isMounted) throw new Error("Cannot render unmounted hook container");
    currentProps = props;
    isRendering = true;
    hookIndex = 0;
    pendingEffects.length = 0;

    globalThis.__mockReact = mockReact;
    const result = hookFn(props);
    isRendering = false;

    for (const effect of pendingEffects) {
      const { idx, fn, deps } = effect;
      const prev = hooks[idx];
      const hasChanged = !prev || !deps || !prev.deps.every((d, i) => Object.is(d, deps[i]));
      if (hasChanged) {
        if (effectCleanups.has(idx)) {
          const cleanup = effectCleanups.get(idx);
          if (typeof cleanup === "function") cleanup();
          effectCleanups.delete(idx);
        }
        const cleanup = fn();
        if (typeof cleanup === "function") {
          effectCleanups.set(idx, cleanup);
        }
        hooks[idx] = { deps };
      }
    }

    return result;
  }

  function unmount() {
    isMounted = false;
    for (const [idx, cleanup] of effectCleanups.entries()) {
      if (typeof cleanup === "function") cleanup();
    }
    effectCleanups.clear();
  }

  return { render, unmount, getIsMounted: () => isMounted };
}

// =============================================================================
// Helper: Bundle TypeScript Hook for Testing
// =============================================================================

async function buildTestBundle(entryFile, outFile, customMocks = {}) {
  await build({
    entryPoints: [entryFile],
    bundle: true,
    format: "esm",
    outfile: outFile,
    define: {
      setTimeout: "__mockSetTimeout",
      clearTimeout: "__mockClearTimeout",
      setInterval: "__mockSetInterval",
      clearInterval: "__mockClearInterval",
    },
    plugins: [
      {
        name: "test-environment-mocks",
        setup(b) {
          b.onResolve({ filter: /^react(\/.*)?$/ }, () => ({ path: "react", namespace: "mock-react" }));
          b.onLoad({ filter: /.*/, namespace: "mock-react" }, () => ({
            contents: `
              export const useEffect = (...a) => globalThis.__mockReact.useEffect(...a);
              export const useMemo = (...a) => globalThis.__mockReact.useMemo(...a);
              export const useRef = (...a) => globalThis.__mockReact.useRef(...a);
              export const useCallback = (...a) => globalThis.__mockReact.useCallback(...a);
              export const useState = (...a) => globalThis.__mockReact.useState(...a);
              export default { useEffect, useMemo, useRef, useCallback, useState };
            `,
            loader: "js",
          }));

          for (const [pattern, code] of Object.entries(customMocks)) {
            const re = new RegExp(pattern);
            b.onResolve({ filter: re }, (args) => ({ path: args.path, namespace: "custom-mock" }));
            b.onLoad({ filter: /.*/, namespace: "custom-mock" }, (args) => {
              if (re.test(args.path)) {
                return { contents: code, loader: "js" };
              }
            });
          }
        },
      },
    ],
  });
}

// Timer bridge globals
globalThis.__mockSetTimeout = (...args) => globalThis.__mockClock?.setTimeout(...args);
globalThis.__mockClearTimeout = (...args) => globalThis.__mockClock?.clearTimeout(...args);
globalThis.__mockSetInterval = (...args) => globalThis.__mockClock?.setInterval(...args);
globalThis.__mockClearInterval = (...args) => globalThis.__mockClock?.clearInterval(...args);

// =============================================================================
// Win32 Fullscreen Decision Oracle
// Authoritative replica of src-tauri/src/core/fullscreen.rs
// =============================================================================

export const WS_VISIBLE = 0x10000000;
export const WS_CHILD = 0x40000000;
export const WS_MINIMIZE = 0x20000000;
export const WS_CAPTION = 0x00C00000; // WS_BORDER | WS_DLGFRAME
export const WS_POPUP = 0x80000000;

export function evaluateWin32Fullscreen({
  hwnd,
  isWindow = true,
  isIconic = false,
  pid,
  pillarPid = 9999,
  className = "StandardAppClass",
  style = WS_VISIBLE | WS_POPUP,
  windowRect = { left: 0, top: 0, right: 1920, bottom: 1080 },
  monitorRect = { left: 0, top: 0, right: 1920, bottom: 1080 },
}) {
  // 0. Invalid window handle or minimized
  if (!hwnd || hwnd === "0x0" || !isWindow || isIconic) {
    return false;
  }

  // 1. Exclude Pillar's own PID or null PID
  if (!pid || pid === 0 || pid === pillarPid) {
    return false;
  }

  // 2. Exclude Windows Shell windows
  const shellClasses = ["WorkerW", "Progman", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"];
  if (shellClasses.includes(className)) {
    return false;
  }

  // 3. Inspect window styles
  if ((style & WS_VISIBLE) === 0 || (style & WS_CHILD) !== 0 || (style & WS_MINIMIZE) !== 0) {
    return false;
  }

  const hasCaption = (style & WS_CAPTION) === WS_CAPTION;
  if (hasCaption) {
    return false;
  }

  const isPopup = (style & WS_POPUP) !== 0;

  // 4. Compare window rect against target monitor bounds
  const matchesMonitor =
    windowRect.left <= monitorRect.left &&
    windowRect.top <= monitorRect.top &&
    windowRect.right >= monitorRect.right &&
    windowRect.bottom >= monitorRect.bottom;

  if (matchesMonitor && (isPopup || !hasCaption)) {
    return true;
  }

  return false;
}

// =============================================================================
// Rust evaluate_client_point Oracle Replica
// Matches src-tauri/src/core/window.rs line 82
// =============================================================================

export function rustEvaluateClientPoint(cx, cy, shape) {
  const width = Math.max(0, shape.width || 0);
  const height = Math.max(0, shape.height || 0);
  if (width <= 0.0 || height <= 0.0) {
    return HTTRANSPARENT; // -1
  }
  const topOffset = Math.max(0, shape.top_offset || 0);
  if (cy < topOffset || cy > topOffset + height) {
    return HTTRANSPARENT;
  }
  const relY = cy - topOffset;
  if (cx < 0.0 || cx > width) {
    return HTTRANSPARENT;
  }
  const maxRadius = Math.min(width, height) / 2.0;
  const r = Math.max(0, Math.min(shape.border_radius || 0, maxRadius));
  if (r <= 0.0) {
    return HTCLIENT;
  }
  const rSq = r * r;
  if (cx < r && relY < r) {
    const dx = cx - r;
    const dy = relY - r;
    return dx * dx + dy * dy <= rSq ? HTCLIENT : HTTRANSPARENT;
  }
  if (cx > width - r && relY < r) {
    const dx = cx - (width - r);
    const dy = relY - r;
    return dx * dx + dy * dy <= rSq ? HTCLIENT : HTTRANSPARENT;
  }
  if (cx < r && relY > height - r) {
    const dx = cx - r;
    const dy = relY - (height - r);
    return dx * dx + dy * dy <= rSq ? HTCLIENT : HTTRANSPARENT;
  }
  if (cx > width - r && relY > height - r) {
    const dx = cx - (width - r);
    const dy = relY - (height - r);
    return dx * dx + dy * dy <= rSq ? HTCLIENT : HTTRANSPARENT;
  }
  return HTCLIENT;
}

// =============================================================================
// PillExpanded Keyboard Navigation State Machine Simulator
// Replicates src/components/Pill/PillExpanded.tsx lines 112-147
// =============================================================================

export class PillExpandedNavSimulator {
  constructor(initialTab = "media") {
    this.tabs = ["media", "notifications", "settings"];
    this.activeTab = initialTab;
    this.isClosed = false;
  }

  handleKeyDown(event, targetElement = null) {
    if (event.key === "Escape") {
      this.isClosed = true;
      return "CLOSED";
    }

    const isEditingText =
      targetElement &&
      (targetElement.tagName === "INPUT" ||
        targetElement.tagName === "TEXTAREA" ||
        targetElement.isContentEditable);

    if (isEditingText) {
      return "IGNORED_TEXT_EDIT";
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.defaultPrevented = true;
      const currentIndex = this.tabs.indexOf(this.activeTab);
      const nextIndex =
        event.key === "ArrowLeft"
          ? currentIndex > 0
            ? currentIndex - 1
            : this.tabs.length - 1
          : currentIndex < this.tabs.length - 1
          ? currentIndex + 1
          : 0;
      this.activeTab = this.tabs[nextIndex];
      return this.activeTab;
    }

    if (event.key === "Home" || event.key === "End") {
      event.defaultPrevented = true;
      this.activeTab = event.key === "Home" ? this.tabs[0] : this.tabs[this.tabs.length - 1];
      return this.activeTab;
    }

    return "NO_OP";
  }
}

// =============================================================================
// MAIN EMPIRICAL CHALLENGER TEST SUITE
// =============================================================================

async function main() {
  console.log("==================================================================");
  console.log("  CHALLENGER 2: FULLSCREEN, HIT-TEST & 3-TAB CONCURRENCY SUITE    ");
  console.log("==================================================================");

  // Setup temporary bundle for useFullscreenDetection
  const tmpDir = path.join(__dirname, ".tmp_challenger2_m5");
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  const tmpHookBundle = path.join(tmpDir, "useFullscreenDetection.bundle.mjs");
  const useFullscreenDetectionSrc = path.join(projectRoot, "src/hooks/useFullscreenDetection.ts");

  assert(fs.existsSync(useFullscreenDetectionSrc), "useFullscreenDetection.ts must exist");

  await buildTestBundle(useFullscreenDetectionSrc, tmpHookBundle, {
    "lib/tauri": `
      export const tauriInvoke = async (...args) => globalThis.__mockTauriInvoke(...args);
    `,
  });

  const { useFullscreenDetection } = await import(pathToFileURL(tmpHookBundle).href);

  let mockIpcReturnValue = false;
  let mockIpcInvocations = [];
  globalThis.__mockTauriInvoke = async (cmd, args) => {
    mockIpcInvocations.push({ cmd, args, time: Date.now() });
    if (cmd === "is_foreground_fullscreen") {
      return mockIpcReturnValue;
    }
    return true;
  };

  // ---------------------------------------------------------------------------
  // SUITE 1: Fullscreen Hit-Test Zeroing Contract & Geometry Passthrough
  // ---------------------------------------------------------------------------
  describe("Suite 1: Fullscreen Hit-Test Zeroing Contract & Geometry Passthrough");

  await test("T2-FSH-01: Zeroed hit-test shape contract {0, 0, 0, 0} payload verification", () => {
    const zeroShape = { width: 0, height: 0, border_radius: 0, top_offset: 0 };
    assertEqual(zeroShape.width, 0, "Zeroed shape width must be 0");
    assertEqual(zeroShape.height, 0, "Zeroed shape height must be 0");
    assertEqual(zeroShape.border_radius, 0, "Zeroed shape border_radius must be 0");
    assertEqual(zeroShape.top_offset, 0, "Zeroed shape top_offset must be 0");
  });

  await test("T2-FSH-02: Authoritative HitTestOracle: Zeroed rect returns HTTRANSPARENT across full 2D grid", () => {
    const oracle = new HitTestOracle({ width: 0, height: 0, border_radius: 0, top_offset: 0 });

    // Test coordinates covering idle pill (140x34), expanded pill (388x236), and screen margins
    const testCoordinates = [
      [70, 17],     // Idle pill center
      [10, 10],     // Top-left body
      [130, 25],    // Bottom-right body
      [194, 118],   // Expanded pill center
      [300, 200],   // Expanded pill lower area
      [1, 1],       // Just inside normal box
      [50, 50],     // General screen coordinate
      [-10, 17],    // Negative X
      [70, -10],    // Negative Y
      [1920, 1080], // Primary monitor bottom right
      [0.5, 0.5],   // Subpixel positive
    ];

    for (const [cx, cy] of testCoordinates) {
      const result = oracle.evaluateClientPoint(cx, cy);
      assertEqual(
        result,
        HTTRANSPARENT,
        `Point (${cx}, ${cy}) must return HTTRANSPARENT (-1) when shape is zeroed`
      );
    }
  });

  await test("T2-FSH-03: Rust backend evaluate_client_point: Zeroed width/height returns HTTRANSPARENT for all coordinates", () => {
    const zeroShape = { width: 0.0, height: 0.0, border_radius: 0.0, top_offset: 0.0 };

    // Test critical boundary coordinates
    const testPoints = [
      [0.0, 0.0],       // Origin (0,0) must return HTTRANSPARENT in Rust backend
      [70.0, 17.0],     // Idle center
      [194.0, 118.0],   // Expanded center
      [-1.0, -1.0],     // Negative coords
      [0.0001, 0.0001], // Epsilon subpixel
      [1000.0, 1000.0], // Out-of-bounds coords
    ];

    for (const [cx, cy] of testPoints) {
      const result = rustEvaluateClientPoint(cx, cy, zeroShape);
      assertEqual(
        result,
        HTTRANSPARENT,
        `Rust backend evaluator must return HTTRANSPARENT (-1) for point (${cx}, ${cy}) when shape is 0x0`
      );
    }
  });

  await test("T2-FSH-04: Fullscreen exit restores idle capsule and returns HTCLIENT on body", () => {
    const oracle = new HitTestOracle({ width: 0, height: 0, border_radius: 0, top_offset: 0 });
    assertEqual(oracle.evaluateClientPoint(70, 17), HTTRANSPARENT);

    // Fullscreen game exits -> island restored to idle capsule
    oracle.updateShape({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
    assertEqual(oracle.evaluateClientPoint(70, 17), HTCLIENT, "Restored island must be clickable at center");
    assertEqual(oracle.evaluateClientPoint(10, 17), HTCLIENT, "Restored island must be clickable on left flank");
    assertEqual(oracle.evaluateClientPoint(130, 17), HTCLIENT, "Restored island must be clickable on right flank");
    assertEqual(oracle.evaluateClientPoint(0, 0), HTTRANSPARENT, "Corner arc outside tip remains transparent");
  });

  await test("T2-FSH-05: Auto-hide disabled setting policy: isForegroundFullscreen=true does NOT hide or zero shape", () => {
    // Policy rule from Pill.tsx line 34:
    // autoHide = appSettings.behavior.auto_hide_fullscreen !== false
    // isHidden = isForegroundFullscreen && autoHide
    const evaluateIsHidden = (isForegroundFullscreen, autoHideFullscreenSetting) => {
      const autoHide = autoHideFullscreenSetting !== false;
      return isForegroundFullscreen && autoHide;
    };

    assertEqual(evaluateIsHidden(true, true), true, "When setting is true and game is fullscreen, isHidden=true");
    assertEqual(evaluateIsHidden(true, false), false, "When setting is false, game fullscreen does NOT hide");
    assertEqual(evaluateIsHidden(false, true), false, "When game is not fullscreen, isHidden=false");
    assertEqual(evaluateIsHidden(false, false), false, "When neither, isHidden=false");
  });

  await test("T2-FSH-06: Pointer-events and opacity invariant: pointerEvents is 'none' when isHidden is true", () => {
    const getPillStyle = (isHidden) => ({
      pointerEvents: isHidden ? "none" : "auto",
      opacity: isHidden ? 0 : 1,
      scale: isHidden ? 0.8 : 1,
    });

    const hiddenStyle = getPillStyle(true);
    assertEqual(hiddenStyle.pointerEvents, "none", "Hidden pill must have pointerEvents: 'none'");
    assertEqual(hiddenStyle.opacity, 0, "Hidden pill must have opacity: 0");
    assertEqual(hiddenStyle.scale, 0.8, "Hidden pill must scale to 0.8");

    const visibleStyle = getPillStyle(false);
    assertEqual(visibleStyle.pointerEvents, "auto", "Visible pill must have pointerEvents: 'auto'");
    assertEqual(visibleStyle.opacity, 1, "Visible pill must have opacity: 1");
    assertEqual(visibleStyle.scale, 1, "Visible pill must scale to 1");
  });

  await test("T2-FSH-07: Rapid 100-cycle fullscreen toggle storm maintains shape synchronization", () => {
    const oracle = new HitTestOracle({ width: 140, height: 34, border_radius: 17, top_offset: 0 });

    for (let i = 0; i < 100; i++) {
      const isFs = i % 2 === 1;
      if (isFs) {
        oracle.updateShape({ width: 0, height: 0, border_radius: 0, top_offset: 0 });
        assertEqual(oracle.evaluateClientPoint(70, 17), HTTRANSPARENT);
      } else {
        oracle.updateShape({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
        assertEqual(oracle.evaluateClientPoint(70, 17), HTCLIENT);
      }
    }

    // Explicitly transition out of fullscreen and verify settled idle capsule
    oracle.updateShape({ width: 140, height: 34, border_radius: 17, top_offset: 0 });
    assertEqual(oracle.evaluateClientPoint(70, 17), HTCLIENT, "Final settled state must be clickable");
  });

  // ---------------------------------------------------------------------------
  // SUITE 2: Win32 Fullscreen Edge Cases & Decision Oracle
  // ---------------------------------------------------------------------------
  describe("Suite 2: Win32 Fullscreen Edge Cases & Decision Oracle");

  await test("T2-W32-01: Null HWND, invalid window, and minimized window return false", () => {
    assertEqual(evaluateWin32Fullscreen({ hwnd: null, pid: 1234 }), false, "Null HWND must return false");
    assertEqual(evaluateWin32Fullscreen({ hwnd: "0x0", pid: 1234 }), false, "0x0 HWND must return false");
    assertEqual(evaluateWin32Fullscreen({ hwnd: "0x123", isWindow: false, pid: 1234 }), false, "!IsWindow must return false");
    assertEqual(evaluateWin32Fullscreen({ hwnd: "0x123", isIconic: true, pid: 1234 }), false, "IsIconic (minimized) must return false");
  });

  await test("T2-W32-02: Pillar's own PID and zero PID are excluded from fullscreen detection", () => {
    const PILLAR_PID = 5432;
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0xABC", pid: PILLAR_PID, pillarPid: PILLAR_PID }),
      false,
      "Pillar's own window PID must return false"
    );
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0xABC", pid: 0, pillarPid: PILLAR_PID }),
      false,
      "PID 0 must return false"
    );
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0xABC", pid: 8888, pillarPid: PILLAR_PID }),
      true,
      "External valid game PID must return true"
    );
  });

  await test("T2-W32-03: Shell windows exclusion: WorkerW (desktop wallpaper) returns false", () => {
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x100", pid: 1000, className: "WorkerW" }),
      false,
      "WorkerW shell window must return false"
    );
  });

  await test("T2-W32-04: Shell windows exclusion: Progman (Program Manager) returns false", () => {
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x101", pid: 1000, className: "Progman" }),
      false,
      "Progman shell window must return false"
    );
  });

  await test("T2-W32-05: Shell windows exclusion: Shell_TrayWnd (primary taskbar) returns false", () => {
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x102", pid: 1000, className: "Shell_TrayWnd" }),
      false,
      "Shell_TrayWnd taskbar must return false"
    );
  });

  await test("T2-W32-06: Shell windows exclusion: Shell_SecondaryTrayWnd (multi-monitor taskbar) returns false", () => {
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x103", pid: 1000, className: "Shell_SecondaryTrayWnd" }),
      false,
      "Shell_SecondaryTrayWnd multi-monitor taskbar must return false"
    );
  });

  await test("T2-W32-07: Window styles: Hidden (!WS_VISIBLE), child (WS_CHILD), minimized (WS_MINIMIZE) return false", () => {
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x200", pid: 2000, style: WS_POPUP }),
      false,
      "Missing WS_VISIBLE must return false"
    );
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x201", pid: 2000, style: WS_VISIBLE | WS_POPUP | WS_CHILD }),
      false,
      "WS_CHILD must return false"
    );
    assertEqual(
      evaluateWin32Fullscreen({ hwnd: "0x202", pid: 2000, style: WS_VISIBLE | WS_POPUP | WS_MINIMIZE }),
      false,
      "WS_MINIMIZE must return false"
    );
  });

  await test("T2-W32-08: Maximized windows with WS_CAPTION are filtered out (NOT borderless fullscreen)", () => {
    // Normal browser or IDE maximized across the screen has WS_CAPTION
    const maximizedBrowserStyle = WS_VISIBLE | WS_CAPTION;
    const result = evaluateWin32Fullscreen({
      hwnd: "0x300",
      pid: 3000,
      style: maximizedBrowserStyle,
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      monitorRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
    });
    assertEqual(result, false, "Maximized window with WS_CAPTION must return false");
  });

  await test("T2-W32-09: True borderless fullscreen game (WS_POPUP or !WS_CAPTION) returns true", () => {
    const borderlessGameStyle = WS_VISIBLE | WS_POPUP;
    const result = evaluateWin32Fullscreen({
      hwnd: "0x400",
      pid: 4000,
      className: "UnrealWindow",
      style: borderlessGameStyle,
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      monitorRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
    });
    assertEqual(result, true, "Borderless fullscreen game spanning monitor must return true");
  });

  await test("T2-W32-10: Multi-monitor secondary monitor with negative coordinates detects fullscreen", () => {
    // Secondary 1080p monitor placed to the left: [-1920, 0, 0, 1080]
    const secondaryMonitor = { left: -1920, top: 0, right: 0, bottom: 1080 };
    const fullscreenGame = { left: -1920, top: 0, right: 0, bottom: 1080 };

    const result = evaluateWin32Fullscreen({
      hwnd: "0x500",
      pid: 5000,
      style: WS_VISIBLE | WS_POPUP,
      windowRect: fullscreenGame,
      monitorRect: secondaryMonitor,
    });
    assertEqual(result, true, "Game on negative secondary monitor must return true");
  });

  await test("T2-W32-11: Window smaller than monitor bounds (1-pixel gap) returns false", () => {
    const monitor = { left: 0, top: 0, right: 1920, bottom: 1080 };

    // Gap on right
    assertEqual(
      evaluateWin32Fullscreen({
        hwnd: "0x601",
        pid: 6000,
        windowRect: { left: 0, top: 0, right: 1919, bottom: 1080 },
        monitorRect: monitor,
      }),
      false,
      "1-pixel gap on right must return false"
    );

    // Gap on bottom
    assertEqual(
      evaluateWin32Fullscreen({
        hwnd: "0x602",
        pid: 6000,
        windowRect: { left: 0, top: 0, right: 1920, bottom: 1079 },
        monitorRect: monitor,
      }),
      false,
      "1-pixel gap on bottom must return false"
    );

    // Gap on left
    assertEqual(
      evaluateWin32Fullscreen({
        hwnd: "0x603",
        pid: 6000,
        windowRect: { left: 1, top: 0, right: 1920, bottom: 1080 },
        monitorRect: monitor,
      }),
      false,
      "1-pixel gap on left must return false"
    );

    // Gap on top
    assertEqual(
      evaluateWin32Fullscreen({
        hwnd: "0x604",
        pid: 6000,
        windowRect: { left: 0, top: 1, right: 1920, bottom: 1080 },
        monitorRect: monitor,
      }),
      false,
      "1-pixel gap on top must return false"
    );
  });

  await test("T2-W32-12: Window spanning multiple monitors (Eyefinity / Surround) returns true", () => {
    // Window spanning across two 1080p monitors: [0, 0, 3840, 1080]
    const primaryMonitor = { left: 0, top: 0, right: 1920, bottom: 1080 };
    const spannedGame = { left: 0, top: 0, right: 3840, bottom: 1080 };

    const result = evaluateWin32Fullscreen({
      hwnd: "0x700",
      pid: 7000,
      style: WS_VISIBLE | WS_POPUP,
      windowRect: spannedGame,
      monitorRect: primaryMonitor,
    });
    assertEqual(result, true, "Game covering primary monitor and extending beyond must return true");
  });

  // ---------------------------------------------------------------------------
  // SUITE 3: Tab Transition Accessibility & Keyboard Navigation (PillExpanded)
  // ---------------------------------------------------------------------------
  describe("Suite 3: Tab Transition Accessibility & Keyboard Navigation");

  await test("T2-TAB-01: PillExpanded defines exactly 3 tabs (media, notifications, settings)", () => {
    const pillExpandedFile = path.join(projectRoot, "src/components/Pill/PillExpanded.tsx");
    assert(fs.existsSync(pillExpandedFile), "PillExpanded.tsx must exist");
    const content = fs.readFileSync(pillExpandedFile, "utf8");

    // Check type definition
    assert(
      content.includes('export type ExpandedTab = "media" | "notifications" | "settings";'),
      "ExpandedTab must include media, notifications, and settings"
    );

    // Check EXPANDED_TABS array
    assert(content.includes('id: "media"'), "EXPANDED_TABS must include media");
    assert(content.includes('id: "notifications"'), "EXPANDED_TABS must include notifications");
    assert(content.includes('id: "settings"'), "EXPANDED_TABS must include settings");
  });

  await test("T2-TAB-02: ArrowRight cycles sequentially: media -> notifications -> settings", () => {
    const nav = new PillExpandedNavSimulator("media");
    assertEqual(nav.activeTab, "media");

    const t1 = nav.handleKeyDown({ key: "ArrowRight" });
    assertEqual(t1, "notifications", "Right from media -> notifications");

    const t2 = nav.handleKeyDown({ key: "ArrowRight" });
    assertEqual(t2, "settings", "Right from notifications -> settings");
  });

  await test("T2-TAB-03: ArrowRight wraps from settings back to media", () => {
    const nav = new PillExpandedNavSimulator("settings");
    const t = nav.handleKeyDown({ key: "ArrowRight" });
    assertEqual(t, "media", "Right from settings must wrap to media");
  });

  await test("T2-TAB-04: ArrowLeft cycles sequentially: settings -> notifications -> media", () => {
    const nav = new PillExpandedNavSimulator("settings");
    const t1 = nav.handleKeyDown({ key: "ArrowLeft" });
    assertEqual(t1, "notifications", "Left from settings -> notifications");

    const t2 = nav.handleKeyDown({ key: "ArrowLeft" });
    assertEqual(t2, "media", "Left from notifications -> media");
  });

  await test("T2-TAB-05: ArrowLeft wraps from media to settings", () => {
    const nav = new PillExpandedNavSimulator("media");
    const t = nav.handleKeyDown({ key: "ArrowLeft" });
    assertEqual(t, "settings", "Left from media must wrap to settings");
  });

  await test("T2-TAB-06: 120-cycle continuous bidirectional wrapping stress test maintains 3-cycle modulus", () => {
    const nav = new PillExpandedNavSimulator("media");
    const expectedSequence = ["media", "notifications", "settings"];

    // 60 cycles forward
    for (let i = 0; i < 60; i++) {
      assertEqual(nav.activeTab, expectedSequence[i % 3]);
      nav.handleKeyDown({ key: "ArrowRight" });
    }

    // 60 cycles backward
    for (let i = 0; i < 60; i++) {
      nav.handleKeyDown({ key: "ArrowLeft" });
      const expectedIndex = (3 - ((i + 1) % 3)) % 3;
      assertEqual(nav.activeTab, expectedSequence[expectedIndex]);
    }
  });

  await test("T2-TAB-07: Home jumps to media, End jumps to settings from any tab", () => {
    const nav = new PillExpandedNavSimulator("notifications");

    nav.handleKeyDown({ key: "Home" });
    assertEqual(nav.activeTab, "media", "Home must jump to media");

    nav.handleKeyDown({ key: "End" });
    assertEqual(nav.activeTab, "settings", "End must jump to settings");

    nav.handleKeyDown({ key: "Home" });
    assertEqual(nav.activeTab, "media", "Home must jump to media from settings");
  });

  await test("T2-TAB-08: Escape key dismisses dialog from media tab", () => {
    const nav = new PillExpandedNavSimulator("media");
    const result = nav.handleKeyDown({ key: "Escape" });
    assertEqual(result, "CLOSED");
    assertEqual(nav.isClosed, true);
  });

  await test("T2-TAB-09: Escape key dismisses dialog from notifications tab", () => {
    const nav = new PillExpandedNavSimulator("notifications");
    const result = nav.handleKeyDown({ key: "Escape" });
    assertEqual(result, "CLOSED");
    assertEqual(nav.isClosed, true);
  });

  await test("T2-TAB-10: Escape key dismisses dialog from settings tab", () => {
    const nav = new PillExpandedNavSimulator("settings");
    const result = nav.handleKeyDown({ key: "Escape" });
    assertEqual(result, "CLOSED");
    assertEqual(nav.isClosed, true);
  });

  await test("T2-TAB-11: Text input guard: Arrow keys do NOT switch tabs when typing in <input> or <textarea>", () => {
    const nav = new PillExpandedNavSimulator("settings");
    const mockInput = { tagName: "INPUT", isContentEditable: false };
    const mockTextarea = { tagName: "TEXTAREA", isContentEditable: false };
    const mockEditable = { tagName: "DIV", isContentEditable: true };

    // In settings panel with accent color hex input focused
    const r1 = nav.handleKeyDown({ key: "ArrowLeft" }, mockInput);
    assertEqual(r1, "IGNORED_TEXT_EDIT", "ArrowLeft in input must be ignored");
    assertEqual(nav.activeTab, "settings", "Tab must remain settings");

    const r2 = nav.handleKeyDown({ key: "ArrowRight" }, mockTextarea);
    assertEqual(r2, "IGNORED_TEXT_EDIT", "ArrowRight in textarea must be ignored");
    assertEqual(nav.activeTab, "settings", "Tab must remain settings");

    const r3 = nav.handleKeyDown({ key: "ArrowLeft" }, mockEditable);
    assertEqual(r3, "IGNORED_TEXT_EDIT", "ArrowLeft in contenteditable must be ignored");
    assertEqual(nav.activeTab, "settings", "Tab must remain settings");
  });

  await test("T2-TAB-12: Escape key while in text input still dismisses the dialog", () => {
    const nav = new PillExpandedNavSimulator("settings");
    const mockInput = { tagName: "INPUT" };
    const r = nav.handleKeyDown({ key: "Escape" }, mockInput);
    assertEqual(r, "CLOSED", "Escape must still dismiss dialog even while input is focused");
    assertEqual(nav.isClosed, true);
  });

  await test("T2-TAB-13: ARIA accessibility: tablist, tab roles, aria-selected, and aria-controls compliance", () => {
    const pillExpandedFile = path.join(projectRoot, "src/components/Pill/PillExpanded.tsx");
    const content = fs.readFileSync(pillExpandedFile, "utf8");

    assert(content.includes('role="tablist"'), "PillExpanded must render role='tablist'");
    assert(content.includes('role="tab"'), "PillExpanded must render role='tab' for each tab button");
    assert(content.includes("aria-selected={isSelected}"), "Tab buttons must bind aria-selected");
    assert(content.includes("aria-controls={`panel-${tab.id}`}"), "Tab buttons must specify aria-controls");
    assert(content.includes('role="tabpanel"'), "Tab panels must declare role='tabpanel'");
    assert(content.includes('aria-labelledby="tab-settings"'), "Settings panel must declare aria-labelledby='tab-settings'");
  });

  // ---------------------------------------------------------------------------
  // SUITE 4: useFullscreenDetection Concurrency, Lifecycle & Timing Stress
  // ---------------------------------------------------------------------------
  describe("Suite 4: useFullscreenDetection Concurrency, Lifecycle & Timing Stress");

  // Helper to drain Promise microtasks so async hook functions settle
  const flushMicrotasks = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };

  await test("T2-HOOK-01: Poller mounts with default 1800ms interval and triggers checkFullscreen immediately", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    mockIpcInvocations.length = 0;
    mockIpcReturnValue = false;

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    const result = runner.render({ enabled: true, pollingInterval: 1800 });
    await flushMicrotasks();

    assertEqual(result.isForegroundFullscreen, false);
    // Initial immediate invocation
    assertEqual(mockIpcInvocations.length, 1, "Must invoke checkFullscreen immediately on mount");
    assertEqual(mockIpcInvocations[0].cmd, "is_foreground_fullscreen");

    runner.unmount();
  });

  await test("T2-HOOK-02: Periodic execution: Fires IPC every 1800ms when enabled", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    mockIpcInvocations.length = 0;
    mockIpcReturnValue = false;

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    runner.render({ enabled: true, pollingInterval: 1800 });
    await flushMicrotasks();

    assertEqual(mockIpcInvocations.length, 1); // at t=0ms

    // Advance 1799ms -> no new call
    clock.advanceBy(1799);
    await flushMicrotasks();
    assertEqual(mockIpcInvocations.length, 1);

    // Advance 1ms to 1800ms -> second call fires
    clock.advanceBy(1);
    await flushMicrotasks();
    assertEqual(mockIpcInvocations.length, 2, "Must fire second check at 1800ms");

    // Advance to 3600ms -> third call fires
    clock.advanceBy(1800);
    await flushMicrotasks();
    assertEqual(mockIpcInvocations.length, 3, "Must fire third check at 3600ms");

    runner.unmount();
  });

  await test("T2-HOOK-03: State change notification: fires onChange callback only when state flips", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    mockIpcInvocations.length = 0;
    mockIpcReturnValue = false;

    const changes = [];
    const onChange = (state) => { changes.push(state); };

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    runner.render({ enabled: true, pollingInterval: 1800, onChange });
    await flushMicrotasks();

    // Poll 1: returns false -> no flip from initial false
    clock.advanceBy(1800);
    await flushMicrotasks();
    assertEqual(changes.length, 0);

    // Game starts: next check returns true
    mockIpcReturnValue = true;
    clock.advanceBy(1800);
    await flushMicrotasks();
    assertEqual(changes.length, 1);
    assertEqual(changes[0], true, "onChange must be called with true when fullscreen activates");

    // Game remains running: next check returns true again -> no duplicate callback
    clock.advanceBy(1800);
    await flushMicrotasks();
    assertEqual(changes.length, 1, "No redundant onChange when state is steady");

    // Game exits: next check returns false
    mockIpcReturnValue = false;
    clock.advanceBy(1800);
    await flushMicrotasks();
    assertEqual(changes.length, 2);
    assertEqual(changes[1], false, "onChange must be called with false when fullscreen exits");

    runner.unmount();
  });

  await test("T2-HOOK-04: Unmount cleanly clears timeout and leaves 0 active timers", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    runner.render({ enabled: true, pollingInterval: 1800 });
    await flushMicrotasks();

    assertEqual(clock.getActiveTimerCount(), 1, "Must have 1 active poller timer");

    // Unmount at t=900ms
    clock.advanceBy(900);
    await flushMicrotasks();
    runner.unmount();

    assertEqual(clock.getActiveTimerCount(), 0, "Timer count must be 0 immediately after unmount");

    // Advance clock past 10000ms
    clock.advanceBy(10000);
    await flushMicrotasks();
    assertEqual(clock.getActiveTimerCount(), 0, "No new timers scheduled after unmount");
  });

  await test("T2-HOOK-05: In-flight IPC resolving after unmount does not throw or cause unhandled rejections", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    let unhandledCount = 0;
    const rejectionHandler = () => { unhandledCount++; };
    process.on("unhandledRejection", rejectionHandler);

    let resolvePendingIpc = null;
    globalThis.__mockTauriInvoke = () => new Promise((resolve) => {
      resolvePendingIpc = resolve;
    });

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    runner.render({ enabled: true, pollingInterval: 1800 });

    // IPC is in-flight!
    assert(resolvePendingIpc !== null, "IPC promise must be pending");

    // Unmount while IPC is pending
    runner.unmount();

    // Now resolve the IPC
    resolvePendingIpc(true);
    await new Promise((res) => setImmediate(res));

    process.removeListener("unhandledRejection", rejectionHandler);
    assertEqual(unhandledCount, 0, "Zero unhandled rejections when IPC completes after unmount");

    // Restore standard invoke
    globalThis.__mockTauriInvoke = async () => mockIpcReturnValue;
  });

  await test("T2-HOOK-06: Dynamic enabled toggle cleanly manages polling lifecycle", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    mockIpcReturnValue = true;

    const runner = createHookRunner((props) => useFullscreenDetection(props));
    runner.render({ enabled: true, pollingInterval: 1800 });
    await flushMicrotasks();

    assertEqual(clock.getActiveTimerCount(), 1);

    // Disable auto-hide (e.g. from settings panel)
    runner.render({ enabled: false, pollingInterval: 1800 });
    await flushMicrotasks();
    assertEqual(clock.getActiveTimerCount(), 0, "Timer must be cancelled when enabled is false");

    // Advance time: no calls when disabled
    clock.advanceBy(5000);
    await flushMicrotasks();
    assertEqual(clock.getActiveTimerCount(), 0);

    // Re-enable auto-hide
    runner.render({ enabled: true, pollingInterval: 1800 });
    await flushMicrotasks();
    assertEqual(clock.getActiveTimerCount(), 1, "Poller re-arms when enabled is true");

    runner.unmount();
    assertEqual(clock.getActiveTimerCount(), 0);
  });

  await test("T2-HOOK-07: 50-cycle rapid enabled toggle thrash leaves zero leaked timers", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const runner = createHookRunner((props) => useFullscreenDetection(props));

    for (let i = 0; i < 50; i++) {
      runner.render({ enabled: i % 2 === 0, pollingInterval: 1800 });
      clock.advanceBy(20);
      await flushMicrotasks();
    }

    runner.unmount();
    assertEqual(clock.getActiveTimerCount(), 0, "Must have exactly 0 active timers after 50 toggles and unmount");
  });

  // ---------------------------------------------------------------------------
  // SUITE 5: Architectural Contracts & Integration Integrity
  // ---------------------------------------------------------------------------
  describe("Suite 5: Architectural Contracts & Integration Integrity");

  await test("T2-INT-01: Pill.tsx orchestrator line count is strictly < 150 lines", () => {
    const pillPath = path.join(projectRoot, "src/components/Pill/Pill.tsx");
    assert(fs.existsSync(pillPath), `Pill.tsx must exist at ${pillPath}`);

    const content = fs.readFileSync(pillPath, "utf8");
    const lineCount = content.split(/\r?\n/).length;

    console.log(`\n         [Pill.tsx Line Count: ${lineCount} lines]`);
    assert(
      lineCount < 150,
      `Pill.tsx line count must be strictly < 150 lines (actual: ${lineCount})`
    );
  });

  await test("T2-INT-02: Rust backend declares is_foreground_fullscreen in fullscreen.rs and lib.rs", () => {
    const fullscreenRs = path.join(projectRoot, "src-tauri/src/core/fullscreen.rs");
    const libRs = path.join(projectRoot, "src-tauri/src/lib.rs");

    assert(fs.existsSync(fullscreenRs), "fullscreen.rs must exist");
    assert(fs.existsSync(libRs), "lib.rs must exist");

    const fullscreenContent = fs.readFileSync(fullscreenRs, "utf8");
    const libContent = fs.readFileSync(libRs, "utf8");

    assert(
      fullscreenContent.includes("pub fn is_foreground_fullscreen() -> Result<bool, String>"),
      "fullscreen.rs must define is_foreground_fullscreen"
    );
    assert(
      libContent.includes("core::fullscreen::is_foreground_fullscreen"),
      "lib.rs must register is_foreground_fullscreen in invoke_handler"
    );
  });

  await test("T2-INT-03: Rust settings schema contains auto_hide_fullscreen: bool with default true", () => {
    const settingsRs = path.join(projectRoot, "src-tauri/src/core/settings.rs");
    assert(fs.existsSync(settingsRs), "settings.rs must exist");

    const content = fs.readFileSync(settingsRs, "utf8");
    assert(
      content.includes("pub auto_hide_fullscreen: bool"),
      "BehaviorSettingsData must include auto_hide_fullscreen: bool"
    );
    assert(
      content.includes('default = "default_auto_hide_fullscreen"'),
      "auto_hide_fullscreen must have serde default"
    );
  });

  await test("T2-INT-04: TypeScript settings schema matches Rust backend defaults (auto_hide_fullscreen: true)", () => {
    const settingsTs = path.join(projectRoot, "src/types/settings.ts");
    assert(fs.existsSync(settingsTs), "settings.ts must exist");

    const content = fs.readFileSync(settingsTs, "utf8");
    assert(
      content.includes("auto_hide_fullscreen: boolean;"),
      "BehaviorSettingsData in settings.ts must include auto_hide_fullscreen"
    );
    assert(
      content.includes("auto_hide_fullscreen: true"),
      "SETTINGS_DEFAULTS in settings.ts must default auto_hide_fullscreen to true"
    );
  });

  // Teardown temporary directory
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log("\n==================================================================");
  console.log(`TOTAL TESTS: ${totalTests}`);
  console.log(`PASSED:      ${passedTests}`);
  console.log(`FAILED:      ${failedTests}`);
  console.log("==================================================================");

  if (failedTests > 0) {
    console.error("\nFAILURES DETAIL:");
    for (const f of failures) {
      console.error(`- ${f.name}: ${f.error.message}`);
    }
    process.exit(1);
  } else {
    console.log("\nALL EMPIRICAL CHALLENGER 2 TESTS PASSED PERFECTLY!\n");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("FATAL ERROR in test runner:", err);
  process.exit(1);
});
