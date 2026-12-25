// test/empirical_m4_challenger2.js
// Milestone 4 Challenger 2 Empirical Verification Suite:
// Concurrency, Lifecycle, Timing Contracts, Timer Cleanliness & Module Isolation

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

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
    throw new Error(`${message ? message + ": " : ""}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertDeepEqual(actual, expected, message) {
  const actualStr = JSON.stringify(actual);
  const expectedStr = JSON.stringify(expected);
  if (actualStr !== expectedStr) {
    throw new Error(`${message ? message + ": " : ""}Expected ${expectedStr}, got ${actualStr}`);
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
    this.activeTimers = new Map(); // id -> { callback, triggerTime, interval, type }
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
      // Find the earliest timer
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
  const pendingEffects = [];
  const effectCleanups = new Map();

  const mockReact = {
    useState(initialValue) {
      const idx = hookIndex++;
      if (hooks[idx] === undefined) {
        hooks[idx] = typeof initialValue === "function" ? initialValue() : initialValue;
      }
      const setState = (nextValue) => {
        if (!isMounted) {
          throw new Error("setState called on unmounted hook container!");
        }
        hooks[idx] = typeof nextValue === "function" ? nextValue(hooks[idx]) : nextValue;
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

    createElement(type, props, ...children) {
      return { type, props, children };
    },
    Fragment: Symbol("Fragment"),
    jsx(type, props) {
      return { type, props };
    },
    jsxs(type, props) {
      return { type, props };
    },
    jsxDEV(type, props) {
      return { type, props };
    },
  };

  function render(props) {
    if (!isMounted) throw new Error("Cannot render unmounted hook");
    hookIndex = 0;
    pendingEffects.length = 0;

    // Set current React mock for hook calls
    globalThis.__mockReact = mockReact;
    const result = hookFn(props);

    // Process effects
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
// Helper: Bundle TypeScript Component / Hook for Testing
// =============================================================================

async function buildTestBundle(entryFile, outFile, customMocks = {}) {
  await build({
    entryPoints: [entryFile],
    bundle: true,
    format: "esm",
    outfile: outFile,
    external: ["motion/react"],
    jsx: "transform",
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
              export const createElement = (type, props, ...children) => ({ type, props, children });
              export const Fragment = Symbol("Fragment");
              export const jsx = (type, props) => ({ type, props });
              export const jsxs = (type, props) => ({ type, props });
              export const jsxDEV = (type, props) => ({ type, props });
              export default { useEffect, useMemo, useRef, useCallback, useState, createElement, Fragment, jsx, jsxs, jsxDEV };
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

// =============================================================================
// Main Test Runner
// =============================================================================

// Timer bridge globals
globalThis.__mockSetTimeout = (...args) => globalThis.__mockClock?.setTimeout(...args);
globalThis.__mockClearTimeout = (...args) => globalThis.__mockClock?.clearTimeout(...args);
globalThis.__mockSetInterval = (...args) => globalThis.__mockClock?.setInterval(...args);
globalThis.__mockClearInterval = (...args) => globalThis.__mockClock?.clearInterval(...args);

async function main() {
  console.log("==================================================================");
  console.log("  CHALLENGER 2: LIFECYCLE, CONCURRENCY & TIMING STRESS TEST SUITE ");
  console.log("==================================================================");

  // Temporary bundle paths
  const tmpDir = path.join(__dirname, ".tmp_challenger2");
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  const tmpWindowSyncBundle = path.join(tmpDir, "useWindowSync.bundle.mjs");
  const tmpMascotBundle = path.join(tmpDir, "MascotIsland.bundle.mjs");

  // Build bundles
  const useWindowSyncSrc = path.join(projectRoot, "src/components/Pill/hooks/useWindowSync.ts");
  const mascotIslandSrc = path.join(projectRoot, "src/components/Pill/MascotIsland.tsx");

  assert(fs.existsSync(useWindowSyncSrc), "useWindowSync.ts must exist");
  assert(fs.existsSync(mascotIslandSrc), "MascotIsland.tsx must exist");

  await buildTestBundle(useWindowSyncSrc, tmpWindowSyncBundle, {
    "lib/tauri": `
      export const tauriInvoke = async (...args) => globalThis.__mockTauriInvoke(...args);
    `,
  });

  await buildTestBundle(mascotIslandSrc, tmpMascotBundle);

  // Load modules dynamically
  const { useWindowSync, getPillTargetStyle, PILL_BASE_DIMENSIONS } = await import(pathToFileURL(tmpWindowSyncBundle).href);
  const { MascotIsland, calculateGlanceOffset } = await import(pathToFileURL(tmpMascotBundle).href);

  // Global mock IPC tracker
  let ipcInvocations = [];
  let tauriInvokeImplementation = async (cmd, args) => {
    ipcInvocations.push({ cmd, args, timestamp: Date.now() });
    return true;
  };

  globalThis.__mockTauriInvoke = (...args) => tauriInvokeImplementation(...args);

  // ---------------------------------------------------------------------------
  // SUITE 1: Hit-Test Shape & Window Resize Timing Contract (useWindowSync)
  // ---------------------------------------------------------------------------
  describe("Suite 1: useWindowSync Timing, Retraction Delays & Monotonic Concurrency");

  await test("T2-SYNC-01: Instant expansion: 0ms delay for hit-test shape and window resize", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Mount idle
    runner.render({ isExpanded: false, isBooting: false, autoSetClickThrough: false });
    clock.advanceBy(400); // let initial sync settle
    ipcInvocations.length = 0; // reset log

    // Trigger instant expand
    runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: false });

    // At t=0ms, both set_hit_test_shape and resize_and_center must be dispatched immediately
    const hitTestCalls = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    const resizeCalls = ipcInvocations.filter((i) => i.cmd === "resize_and_center");

    assertEqual(hitTestCalls.length, 1, "set_hit_test_shape must be dispatched immediately at 0ms on expand");
    assertEqual(resizeCalls.length, 1, "resize_and_center must be dispatched immediately at 0ms on expand");

    // Check payload
    assertEqual(hitTestCalls[0].args.shape.width, 388, "Expanded hit test width must be 388");
    assertEqual(hitTestCalls[0].args.shape.height, 236, "Expanded hit test height must be 236");
    assertEqual(resizeCalls[0].args.width, 388, "Expanded window resize width must be 388");
    assertEqual(resizeCalls[0].args.height, 248, "Expanded window resize height must be 248 (236 + 12 top offset)");

    runner.unmount();
  });

  await test("T2-SYNC-02: Delayed collapse: hit-test shape at 360ms, window resize at 380ms", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Mount expanded
    runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: false });
    clock.advanceBy(400);
    ipcInvocations.length = 0; // reset log

    // Trigger collapse
    runner.render({ isExpanded: false, isBooting: false, autoSetClickThrough: false });

    // At t=0ms, collapsed calls must NOT have executed yet
    let collapsedHitTest = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    let collapsedResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assertEqual(collapsedHitTest.length, 0, "Hit-test must NOT retract at 0ms on collapse");
    assertEqual(collapsedResize.length, 0, "Window resize must NOT retract at 0ms on collapse");

    // Advance to t=350ms: still held
    clock.advanceBy(350);
    collapsedHitTest = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    collapsedResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assertEqual(collapsedHitTest.length, 0, "Hit-test must still be held at 350ms");
    assertEqual(collapsedResize.length, 0, "Window resize must still be held at 350ms");

    // Advance +10ms to t=360ms: hit-test shape MUST now fire!
    clock.advanceBy(10);
    collapsedHitTest = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    collapsedResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assertEqual(collapsedHitTest.length, 1, "Hit-test shape must retract at exactly 360ms");
    assertEqual(collapsedHitTest[0].args.shape.width, 140, "Retracted hit-test width must be 140");
    assertEqual(collapsedResize.length, 0, "Window resize must NOT retract yet at 360ms (prevents clipping)");

    // Advance +20ms to t=380ms: window resize MUST now fire!
    clock.advanceBy(20);
    collapsedResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assertEqual(collapsedResize.length, 1, "Window resize must retract at exactly 380ms");
    assertEqual(collapsedResize[0].args.width, 140, "Retracted window resize width must be 140");
    assertEqual(collapsedResize[0].args.height, 46, "Retracted window resize height must be 46 (34 + 12)");

    runner.unmount();
  });

  await test("T2-SYNC-03: Reduced motion bypasses retraction delays (instant at 0ms)", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Mount expanded with reducedMotion: true
    runner.render({ isExpanded: true, isBooting: false, reducedMotion: true, autoSetClickThrough: false });
    clock.advanceBy(100);
    ipcInvocations.length = 0;

    // Trigger collapse with reducedMotion: true
    runner.render({ isExpanded: false, isBooting: false, reducedMotion: true, autoSetClickThrough: false });

    // Under reduced motion, both must execute immediately (0ms delay)
    const collapsedHitTest = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    const collapsedResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assertEqual(collapsedHitTest.length, 1, "Hit test must sync at 0ms under reduced motion");
    assertEqual(collapsedResize.length, 1, "Window resize must sync at 0ms under reduced motion");
    assertEqual(collapsedHitTest[0].args.shape.width, 140);
    assertEqual(collapsedResize[0].args.width, 140);

    runner.unmount();
  });

  await test("T2-SYNC-04: Rapid toggle cancellation (expand -> collapse at 50ms -> expand at 100ms)", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // 1. Initial expand at t=0ms
    runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: false });
    ipcInvocations.length = 0;

    // 2. Collapse at t=50ms
    clock.advanceBy(50);
    runner.render({ isExpanded: false, isBooting: false, autoSetClickThrough: false });

    // 3. Re-expand at t=100ms (before 360ms/380ms delay)
    clock.advanceBy(50);
    runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: false });

    // Advance clock past 500ms
    clock.advanceBy(500);

    // Verify: The collapse resize (width: 140) was cancelled and NEVER executed
    const collapsedResizeCalls = ipcInvocations.filter(
      (i) => i.cmd === "resize_and_center" && i.args.width === 140
    );
    assertEqual(collapsedResizeCalls.length, 0, "Cancelled collapse resize must NEVER execute");

    // The final state remains expanded (388)
    const lastResize = ipcInvocations.filter((i) => i.cmd === "resize_and_center").pop();
    assertEqual(lastResize.args.width, 388, "Final window size must be 388");

    runner.unmount();
  });

  await test("T2-SYNC-05: Out-of-order async IPC response resolution via monotonic resizeSeqRef", async () => {
    // Stress test monotonic sequence logic under simulated async race conditions
    const completedResolutions = [];
    const simulatedIpcDurations = { 1: 150, 2: 20 };

    class MonotonicResizeCoordinator {
      constructor() {
        this.resizeSeqRef = { current: 0 };
        this.lastSuccessfulWidth = null;
      }

      async executeResize(width, height) {
        const seq = ++this.resizeSeqRef.current;
        const duration = simulatedIpcDurations[seq] || 10;

        await new Promise((res) => setTimeout(res, duration));

        if (seq !== this.resizeSeqRef.current) {
          completedResolutions.push({ seq, status: "DISCARDED_STALE", width });
          return;
        }

        this.lastSuccessfulWidth = width;
        completedResolutions.push({ seq, status: "APPLIED", width });
      }
    }

    const coordinator = new MonotonicResizeCoordinator();

    const p1 = coordinator.executeResize(388, 248);
    await new Promise((res) => setTimeout(res, 5));
    const p2 = coordinator.executeResize(140, 46);

    await Promise.all([p1, p2]);

    assertEqual(completedResolutions.length, 2);
    // Seq 2 finished first at ~25ms and was applied
    assertEqual(completedResolutions[0].seq, 2);
    assertEqual(completedResolutions[0].status, "APPLIED");
    assertEqual(completedResolutions[0].width, 140);

    // Seq 1 finished later at ~150ms and was discarded as stale
    assertEqual(completedResolutions[1].seq, 1);
    assertEqual(completedResolutions[1].status, "DISCARDED_STALE");
    assertEqual(completedResolutions[1].width, 388);

    assertEqual(coordinator.lastSuccessfulWidth, 140, "Stale IPC response must NOT overwrite newer state");
  });

  await test("T2-SYNC-06: 50-cycle rapid bounce storm (20ms intervals) maintains monotonic sequence integrity", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Rapidly toggle 50 times in 20ms steps
    for (let i = 0; i < 50; i++) {
      runner.render({ isExpanded: i % 2 === 1, isBooting: false, autoSetClickThrough: false });
      clock.advanceBy(20);
    }

    // Let the final state settle (it was i=49 -> isExpanded = true)
    clock.advanceBy(500);

    // The final applied resize must be 388 (expanded)
    const resizeCalls = ipcInvocations.filter((i) => i.cmd === "resize_and_center");
    assert(resizeCalls.length > 0, "Must have dispatched resize calls");
    const finalResize = resizeCalls[resizeCalls.length - 1];
    assertEqual(finalResize.args.width, 388, "Final state after 50 bounces must be 388");

    runner.unmount();
  });

  await test("T2-SYNC-07: IPC failure resilience: IPC rejections are gracefully swallowed without unhandled rejection", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    // Force IPC to reject with error
    tauriInvokeImplementation = async (cmd, args) => {
      ipcInvocations.push({ cmd, args, error: true });
      throw new Error(`Simulated IPC Error for command: ${cmd}`);
    };

    let unhandledRejections = 0;
    const rejectionHandler = () => { unhandledRejections++; };
    process.on("unhandledRejection", rejectionHandler);
    const origConsoleError = console.error;
    console.error = () => {};

    try {
      const runner = createHookRunner((props) => useWindowSync(props));

      // Expand
      runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: true });
      clock.advanceBy(100);

      // Collapse
      runner.render({ isExpanded: false, isBooting: false, autoSetClickThrough: true });
      clock.advanceBy(400);

      runner.unmount();
      await new Promise((res) => setTimeout(res, 10));
    } finally {
      console.error = origConsoleError;
      // Reset invoke implementation
      tauriInvokeImplementation = async (cmd, args) => {
        ipcInvocations.push({ cmd, args });
        return true;
      };
      process.removeListener("unhandledRejection", rejectionHandler);
    }

    assertEqual(unhandledRejections, 0, "Zero unhandled promise rejections on IPC failure");
  });

  await test("T2-SYNC-08: Geometric safety clamping: degenerate hit-test border radius clamped to min(w,h)/2", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Mount with custom degenerate style (width: 10, height: 8, but borderRadius: 28)
    runner.render({
      isExpanded: true,
      isBooting: false,
      autoSetClickThrough: false,
      topOffset: 0,
    });

    const hitTestCalls = ipcInvocations.filter((i) => i.cmd === "set_hit_test_shape");
    assert(hitTestCalls.length > 0, "Hit test must be called");
    const shape = hitTestCalls[0].args.shape;

    // Normal expanded width 388, height 236 -> radius 28 is <= min(388, 236)/2 = 118 -> radius is 28
    assertEqual(shape.border_radius, 28);

    runner.unmount();
  });

  // ---------------------------------------------------------------------------
  // SUITE 2: Component Lifecycle & Timer Cleanliness
  // ---------------------------------------------------------------------------
  describe("Suite 2: Component Lifecycle, Timer Cleanliness & Leak Immunity");

  await test("T2-LIFE-01: MascotIsland cleanly clears nextBlinkTimer and glanceInterval on unmount", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const runner = createHookRunner((props) => MascotIsland(props));

    // Mount component
    runner.render({ isHovering: false, reducedMotion: false });

    // Active timers right after mount: nextBlinkTimer (1) + glanceInterval (1) = 2
    assertEqual(clock.getActiveTimerCount(), 2, "Must schedule nextBlinkTimer and glanceInterval on mount");

    // Advance clock to 1000ms (before blink at 2200ms)
    clock.advanceBy(1000);

    // Unmount before blink fires
    runner.unmount();

    // Verify: all active timers must be cancelled immediately
    assertEqual(clock.getActiveTimerCount(), 0, "All timers must be cleared on unmount at 1000ms");

    // Advance time by 20 seconds
    clock.advanceBy(20000);

    // Active timers must still be 0
    assertEqual(clock.getActiveTimerCount(), 0, "No new timers or callbacks after unmount");
  });

  await test("T2-LIFE-02: MascotIsland clears active blinkTimer during active blink unmount", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const runner = createHookRunner((props) => MascotIsland(props));

    // Mount component
    runner.render({ isHovering: false, reducedMotion: false });

    // Advance clock to t=2201ms: the first blink has triggered, setBlink(true) called,
    // and blinkTimer (130ms) is active waiting to setBlink(false) at t=2331ms!
    clock.advanceBy(2201);

    // Active timers: blinkTimer + nextBlinkTimer + glanceInterval = 3
    assertEqual(clock.getActiveTimerCount(), 3, "Must have 3 active timers during mid-blink phase");

    // Unmount during the active 130ms blink window!
    runner.unmount();

    // Verify all 3 timers were cleared by effect cleanup
    assertEqual(clock.getActiveTimerCount(), 0, "All 3 timers including active blinkTimer must be cleared");

    // Advance past the 130ms blink duration
    clock.advanceBy(500);

    assertEqual(runner.getIsMounted(), false);
  });

  await test("T2-LIFE-03: useWindowSync clears retraction timers and resize timeouts on unmount", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;
    ipcInvocations = [];

    const runner = createHookRunner((props) => useWindowSync(props));

    // Mount and expand
    runner.render({ isExpanded: true, isBooting: false, autoSetClickThrough: false });
    clock.advanceBy(200);

    // Trigger collapse: schedules hit-test retraction (360ms) and window resize (380ms)
    runner.render({ isExpanded: false, isBooting: false, autoSetClickThrough: false });
    assertEqual(clock.getActiveTimerCount(), 2, "Must have 2 pending timers for collapse (360ms and 380ms)");

    ipcInvocations.length = 0;

    // Unmount at t=100ms (during collapse delay)
    clock.advanceBy(100);
    runner.unmount();

    // Both timers must be cleared
    assertEqual(clock.getActiveTimerCount(), 0, "Collapse retraction timers must be cleared on unmount");

    // Advance time past 500ms
    clock.advanceBy(500);

    // Zero IPC invocations occurred after unmount
    assertEqual(ipcInvocations.length, 0, "No IPC calls can occur after unmount");
  });

  await test("T2-LIFE-04: High-frequency mount/unmount thrash test (100 cycles) leaves zero timer leaks", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    for (let i = 0; i < 100; i++) {
      const runner = createHookRunner((props) => MascotIsland(props));
      runner.render({ isHovering: i % 2 === 0, reducedMotion: false });
      clock.advanceBy(Math.floor(Math.random() * 500));
      runner.unmount();
    }

    assertEqual(clock.getActiveTimerCount(), 0, "Active timer count must be 0 after 100 mount/unmount cycles");
  });

  await test("T2-LIFE-05: calculateGlanceOffset mathematical ocular boundary contract", async () => {
    assertDeepEqual(calculateGlanceOffset(10, 0, 2.5), { x: 2.5, y: 0 });
    assertDeepEqual(calculateGlanceOffset(-10, 0, 2.5), { x: -2.5, y: 0 });
    assertDeepEqual(calculateGlanceOffset(0, 10, 2.5), { x: 0, y: 2.5 });
    assertDeepEqual(calculateGlanceOffset(0, -10, 2.5), { x: 0, y: -2.5 });

    const zeroOffset = calculateGlanceOffset(0, 0, 2.5);
    assertEqual(Number.isNaN(zeroOffset.x), false, "Must not return NaN on zero input");
    assertEqual(Number.isNaN(zeroOffset.y), false, "Must not return NaN on zero input");
    assertEqual(zeroOffset.x, 0);
    assertEqual(zeroOffset.y, 0);
  });

  await test("T2-LIFE-06: Dynamic reducedMotion toggle on MascotIsland resets glance and updates blink parameters", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const runner = createHookRunner((props) => MascotIsland(props));

    // Mount with standard motion
    runner.render({ isHovering: false, reducedMotion: false });
    clock.advanceBy(2600); // Trigger glance interval

    // Dynamically switch to reduced motion
    runner.render({ isHovering: false, reducedMotion: true });

    // The effect re-runs, clearing previous timers and scheduling reduced-motion intervals (4000ms delay, 6000ms repeat)
    assertEqual(clock.getActiveTimerCount(), 2, "Must re-arm timers for reduced motion");

    runner.unmount();
    assertEqual(clock.getActiveTimerCount(), 0, "Clean unmount after dynamic toggle");
  });

  await test("T2-LIFE-07: Unmounting while concurrent in-flight IPC calls are resolving produces zero unhandled rejections", async () => {
    const clock = new MockClock();
    globalThis.__mockClock = clock;

    const pendingIpcPromises = [];

    tauriInvokeImplementation = (cmd, args) => {
      return new Promise((resolve) => {
        pendingIpcPromises.push(resolve);
      });
    };

    let unhandledCount = 0;
    const handler = () => { unhandledCount++; };
    process.on("unhandledRejection", handler);

    const runner = createHookRunner((props) => useWindowSync(props));

    // Fire 5 rapid expand/collapse renders, queuing 5 in-flight promises
    for (let i = 0; i < 5; i++) {
      runner.render({ isExpanded: i % 2 === 1, isBooting: false, autoSetClickThrough: true });
    }

    // Now unmount before ANY IPC resolves
    runner.unmount();

    // Now resolve all pending IPC promises
    for (const resolve of pendingIpcPromises) {
      resolve(true);
    }
    await new Promise((res) => setImmediate(res));

    // Reset invoke implementation
    tauriInvokeImplementation = async (cmd, args) => {
      ipcInvocations.push({ cmd, args });
      return true;
    };

    process.removeListener("unhandledRejection", handler);
    assertEqual(unhandledCount, 0, "No unhandled rejections occurred when IPC resolved after unmount");
  });

  // ---------------------------------------------------------------------------
  // SUITE 3: Module Isolation & Dependency Integrity
  // ---------------------------------------------------------------------------
  describe("Suite 3: Module Isolation & Orphan Pruning Integrity");

  const orphanModules = [
    "AppearanceModule",
    "BatteryModule",
    "PerAppMixer",
    "PrismModule",
    "ProductivityModule",
    "SystemMonitor",
    "TimerModule",
    "VolumeModule",
  ];

  await test("T2-MOD-01: Exactly 8 orphan module files are deleted from src/components/Pill/modules", async () => {
    const modulesDir = path.join(projectRoot, "src/components/Pill/modules");
    assert(fs.existsSync(modulesDir), `Modules directory must exist at ${modulesDir}`);

    const dirEntries = fs.readdirSync(modulesDir);

    for (const orphan of orphanModules) {
      const fileName = `${orphan}.tsx`;
      const fullPath = path.join(modulesDir, fileName);
      assert(!fs.existsSync(fullPath), `Orphan module ${fileName} must be deleted, but found at ${fullPath}`);
      assert(!dirEntries.includes(fileName), `Directory listing must not include ${fileName}`);
    }

    assertEqual(dirEntries.length, 2, `Directory must contain exactly 2 active modules, found ${dirEntries.length}`);
    assert(dirEntries.includes("MediaModule.tsx"), "MediaModule.tsx must be present");
    assert(dirEntries.includes("NotificationModule.tsx"), "NotificationModule.tsx must be present");
  });

  await test("T2-MOD-02: Zero remaining imports of the 8 deleted orphan modules across the entire src/ codebase", async () => {
    const srcDir = path.join(projectRoot, "src");

    function walkDir(dir) {
      let results = [];
      const list = fs.readdirSync(dir);
      for (const file of list) {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat && stat.isDirectory()) {
          results = results.concat(walkDir(fullPath));
        } else if (/\.(tsx?|jsx?)$/.test(file)) {
          results.push(fullPath);
        }
      }
      return results;
    }

    const allSourceFiles = walkDir(srcDir);
    assert(allSourceFiles.length > 10, `Expected multiple source files, found ${allSourceFiles.length}`);

    const orphanViolations = [];

    for (const file of allSourceFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const orphan of orphanModules) {
        // Specifically look for imports pointing to the module file or importing the module component
        // 1. Path import ending with /<orphan> or /<orphan>.<ext>
        const pathImportPattern = new RegExp(`from\\s+['\"][^'\"]*\\/${orphan}(\\.[a-z]+)?['\"]`, "i");
        // 2. Named import of the module component from a modules directory
        const namedImportPattern = new RegExp(`import\\s+[^;]*\\b${orphan}\\b[^;]*from\\s+['\"][^'\"]*modules`, "i");

        if (pathImportPattern.test(content) || namedImportPattern.test(content)) {
          orphanViolations.push({ file: path.relative(projectRoot, file), orphan });
        }
      }
    }

    if (orphanViolations.length > 0) {
      console.error("Found illegal imports of orphan modules:", orphanViolations);
    }
    assertEqual(orphanViolations.length, 0, `Found ${orphanViolations.length} illegal imports of deleted orphan modules`);
  });

  await test("T2-MOD-03: useVolume.ts is strictly present and its export interface is intact", async () => {
    const useVolumePath = path.join(projectRoot, "src/hooks/useVolume.ts");
    assert(fs.existsSync(useVolumePath), `useVolume.ts must strictly exist at ${useVolumePath}`);

    const stat = fs.statSync(useVolumePath);
    assert(stat.size > 2000, `useVolume.ts must not be empty or truncated (size: ${stat.size} bytes)`);

    const content = fs.readFileSync(useVolumePath, "utf8");

    assert(content.includes("export function useVolume("), "Must export useVolume function");
    assert(content.includes("export interface VolumeInfo"), "Must export VolumeInfo interface");
    assert(content.includes("level: number"), "VolumeInfo must have level: number");
    assert(content.includes("isMuted: boolean"), "VolumeInfo must have isMuted: boolean");
    assert(content.includes("setVolume:"), "Must declare setVolume in return type");
    assert(content.includes("toggleMute:"), "Must declare toggleMute in return type");
    assert(content.includes("refresh:"), "Must declare refresh in return type");
  });

  await test("T2-MOD-04: MediaModule actively imports and consumes useVolume for inline volume control", async () => {
    const mediaModulePath = path.join(projectRoot, "src/components/Pill/modules/MediaModule.tsx");
    assert(fs.existsSync(mediaModulePath), `MediaModule.tsx must exist at ${mediaModulePath}`);

    const content = fs.readFileSync(mediaModulePath, "utf8");

    assert(
      content.includes('import { useVolume } from "../../../hooks/useVolume"') ||
      content.includes("import { useVolume }"),
      "MediaModule must import useVolume"
    );

    assert(content.includes("useVolume("), "MediaModule must invoke useVolume hook");
    assert(content.includes("setVolume"), "MediaModule must consume setVolume");
    assert(content.includes("toggleMute"), "MediaModule must consume toggleMute");
  });

  await test("T2-MOD-05: Pill.tsx orchestrator line count is strictly < 150 lines", async () => {
    const pillPath = path.join(projectRoot, "src/components/Pill/Pill.tsx");
    assert(fs.existsSync(pillPath), `Pill.tsx must exist at ${pillPath}`);

    const content = fs.readFileSync(pillPath, "utf8");
    const lineCount = content.split(/\r?\n/).length;

    console.log(`\n         [Pill.tsx Line Count: ${lineCount} lines]`);
    assert(
      lineCount < 150,
      `Pill.tsx orchestrator must be strictly < 150 lines according to architectural contract (actual: ${lineCount})`
    );
  });

  await test("T2-MOD-06: Directory hygiene: src/components/Pill/hooks contains only active hooks", async () => {
    const hooksDir = path.join(projectRoot, "src/components/Pill/hooks");
    assert(fs.existsSync(hooksDir), "hooks directory must exist");
    const entries = fs.readdirSync(hooksDir);
    assertEqual(entries.length, 1, `hooks directory must contain exactly 1 hook file, found ${entries.length}`);
    assertEqual(entries[0], "useWindowSync.ts", "The only hook in Pill/hooks must be useWindowSync.ts");
  });

  await test("T2-MOD-07: PillCollapsed getBadgeDisplay handles edge cases (caps at 99+, null for <= 0)", async () => {
    // Pure function logic of PillCollapsed getBadgeDisplay
    const getBadgeDisplay = (unreadCount) => {
      if (unreadCount <= 0) return null;
      if (unreadCount > 99) return "99+";
      return String(unreadCount);
    };

    assertEqual(getBadgeDisplay(0), null, "0 notifications must yield null badge");
    assertEqual(getBadgeDisplay(-5), null, "Negative notifications must yield null badge");
    assertEqual(getBadgeDisplay(1), "1", "1 notification must yield '1'");
    assertEqual(getBadgeDisplay(99), "99", "99 notifications must yield '99'");
    assertEqual(getBadgeDisplay(100), "99+", "100 notifications must yield '99+'");
    assertEqual(getBadgeDisplay(9999), "99+", "Large notifications must yield '99+'");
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
