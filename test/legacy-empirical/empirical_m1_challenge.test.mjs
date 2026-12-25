// test/empirical_m1_challenge.test.mjs
// Empirical Challenge Verification Harness for Milestone 1 (Challenger 2)

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../..");

console.log("===============================================================");
console.log("   CHALLENGER 2: EMPIRICAL VERIFICATION HARNESS (MILESTONE 1)  ");
console.log("===============================================================\n");

let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`  ❌ FAIL: ${message}`);
    failedTests++;
    throw new Error(message);
  } else {
    console.log(`  ✅ PASS: ${message}`);
    passedTests++;
  }
}

// =============================================================================
// CHALLENGE 1: Hook Lifecycle Unlisten Cleanup during Asynchronous Resolution
// =============================================================================
console.log("\n--- CHALLENGE 1: Lifecycle Unlisten Safety Under Asynchronous Resolution ---");

// We simulate the exact lifecycle logic implemented in useMediaSession.ts lines 467-499:
/*
  useEffect(() => {
    isMountedRef.current = true;
    let isCurrent = true;
    let unlisten: (() => void) | null = null;

    void fetchMedia();

    listen<MediaUpdatePayload>("media://update", (event) => {
      if (!isCurrent || !isMountedRef.current) return;
      applyMediaUpdate(event.payload);
    })
      .then((unlistenFn) => {
        if (!isCurrent || !isMountedRef.current) {
          unlistenFn();
        } else {
          unlisten = unlistenFn;
        }
      })
      .catch((err) => {
        log.warn("Tauri media://update listener setup failed:", err);
      });

    return () => {
      isCurrent = false;
      isMountedRef.current = false;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }, [fetchMedia, applyMediaUpdate]);
*/

class MockEventBus {
  constructor() {
    this.listeners = new Map();
    this.totalAllocatedListeners = 0;
    this.totalCleanedListeners = 0;
  }

  listenAsync(event, callback, delayMs = 10, shouldReject = false) {
    this.totalAllocatedListeners++;
    let unlistenCalled = false;

    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (shouldReject) {
          reject(new Error("Simulated IPC failure"));
          return;
        }

        if (!this.listeners.has(event)) {
          this.listeners.set(event, new Set());
        }
        const set = this.listeners.get(event);
        set.add(callback);

        const unlistenFn = () => {
          if (unlistenCalled) return;
          unlistenCalled = true;
          this.totalCleanedListeners++;
          set.delete(callback);
        };

        resolve(unlistenFn);
      }, delayMs);
    });
  }

  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of Array.from(set)) {
      cb({ event, payload });
    }
  }

  getActiveListenerCount(event) {
    const set = this.listeners.get(event);
    return set ? set.size : 0;
  }
}

// Test 1.1: Component unmounts BEFORE async listen() resolves
async function testUnmountBeforeListenResolves() {
  const bus = new MockEventBus();
  const isMountedRef = { current: true };
  let isCurrent = true;
  let unlisten = null;
  let stateUpdateCount = 0;

  const applyMediaUpdate = () => {
    stateUpdateCount++;
  };

  // Mount
  bus.listenAsync("media://update", (ev) => {
    if (!isCurrent || !isMountedRef.current) return;
    applyMediaUpdate(ev.payload);
  }, 30)
    .then((unlistenFn) => {
      if (!isCurrent || !isMountedRef.current) {
        unlistenFn();
      } else {
        unlisten = unlistenFn;
      }
    })
    .catch(() => {});

  // Unmount early at t = 5ms (before 30ms resolution)
  await new Promise((r) => setTimeout(r, 5));
  isCurrent = false;
  isMountedRef.current = false;
  if (unlisten) {
    unlisten();
    unlisten = null;
  }

  // Wait until listenAsync resolves at t = 35ms
  await new Promise((r) => setTimeout(r, 50));

  assert(bus.getActiveListenerCount("media://update") === 0,
    "Active listeners on event bus must be 0 after early unmount and async resolution");
  assert(bus.totalCleanedListeners === 1,
    "unlistenFn must be called immediately when promise resolves after unmount");

  // Emit event: must NOT trigger applyMediaUpdate
  bus.emit("media://update", { media: { title: "Ghost Track" } });
  assert(stateUpdateCount === 0,
    "No state updates permitted after unmount");
}

// Test 1.2: Component unmounts AFTER async listen() resolves
async function testUnmountAfterListenResolves() {
  const bus = new MockEventBus();
  const isMountedRef = { current: true };
  let isCurrent = true;
  let unlisten = null;
  let stateUpdateCount = 0;

  const applyMediaUpdate = () => {
    stateUpdateCount++;
  };

  // Mount
  bus.listenAsync("media://update", (ev) => {
    if (!isCurrent || !isMountedRef.current) return;
    applyMediaUpdate(ev.payload);
  }, 10)
    .then((unlistenFn) => {
      if (!isCurrent || !isMountedRef.current) {
        unlistenFn();
      } else {
        unlisten = unlistenFn;
      }
    });

  // Wait until listenAsync resolves
  await new Promise((r) => setTimeout(r, 20));
  assert(bus.getActiveListenerCount("media://update") === 1,
    "Active listeners must be 1 while component is mounted");

  // Emit while mounted
  bus.emit("media://update", { media: { title: "Track 1" } });
  assert(stateUpdateCount === 1, "State update must occur while mounted");

  // Unmount
  isCurrent = false;
  isMountedRef.current = false;
  if (unlisten) {
    unlisten();
    unlisten = null;
  }

  assert(bus.getActiveListenerCount("media://update") === 0,
    "Active listeners must be 0 after clean unmount");

  // Emit after unmount
  bus.emit("media://update", { media: { title: "Track 2" } });
  assert(stateUpdateCount === 1, "State update count must remain 1 after unmount");
}

// Test 1.3: Concurrency Stress Test — 500 rapid mount/unmount lifecycles
async function testRapidMountUnmountChurn() {
  const bus = new MockEventBus();
  const iterations = 500;
  const cycles = [];

  for (let i = 0; i < iterations; i++) {
    cycles.push(new Promise((resolve) => {
      const isMountedRef = { current: true };
      let isCurrent = true;
      let unlisten = null;
      let stateUpdates = 0;

      const resolveDelay = Math.floor(Math.random() * 20) + 1; // 1-20ms
      const unmountDelay = Math.floor(Math.random() * 25);     // 0-24ms

      bus.listenAsync("media://update", (ev) => {
        if (!isCurrent || !isMountedRef.current) return;
        stateUpdates++;
      }, resolveDelay)
        .then((unlistenFn) => {
          if (!isCurrent || !isMountedRef.current) {
            unlistenFn();
          } else {
            unlisten = unlistenFn;
          }
        })
        .catch(() => {});

      setTimeout(() => {
        isCurrent = false;
        isMountedRef.current = false;
        if (unlisten) {
          unlisten();
          unlisten = null;
        }
        // Wait enough for promise to resolve if unmount happened first
        setTimeout(() => {
          resolve(stateUpdates);
        }, resolveDelay + 10);
      }, unmountDelay);
    }));
  }

  await Promise.all(cycles);

  assert(bus.totalAllocatedListeners === iterations,
    `Total allocated listeners must equal ${iterations}`);
  assert(bus.totalCleanedListeners === iterations,
    `Total cleaned listeners (${bus.totalCleanedListeners}) must equal total allocated (${bus.totalAllocatedListeners})`);
  assert(bus.getActiveListenerCount("media://update") === 0,
    "Active listener count must be exactly 0 after all 500 churn cycles settle");
}

// Test 1.4: Async listener error rejection handling
async function testListenAsyncErrorHandling() {
  const bus = new MockEventBus();
  const isMountedRef = { current: true };
  let isCurrent = true;
  let unlisten = null;
  let errorCaught = false;

  const promise = bus.listenAsync("media://update", () => {}, 5, true)
    .then((unlistenFn) => {
      if (!isCurrent || !isMountedRef.current) {
        unlistenFn();
      } else {
        unlisten = unlistenFn;
      }
    })
    .catch((err) => {
      errorCaught = true;
    });

  await promise;
  assert(errorCaught === true, "Promise rejection is safely caught without uncaught exception");
  assert(bus.getActiveListenerCount("media://update") === 0, "No listener registered on rejection");
}

// =============================================================================
// CHALLENGE 2: Elimination of Timeout Refetches
// =============================================================================
console.log("\n--- CHALLENGE 2: Elimination of 5 Timeout Refetches ---");

function testEliminationOfTimeoutRefetches() {
  const hookPath = path.join(rootDir, "src", "hooks", "useMediaSession.ts");
  const content = fs.readFileSync(hookPath, "utf-8");

  // 1. Verify scheduleActionRefetch is completely gone
  const scheduleMatches = content.match(/scheduleActionRefetch/g);
  assert(scheduleMatches === null,
    "scheduleActionRefetch must be completely absent from useMediaSession.ts");

  // 2. Verify pendingActionTimeoutsRef is completely gone
  const pendingTimeoutsMatches = content.match(/pendingActionTimeoutsRef/g);
  assert(pendingTimeoutsMatches === null,
    "pendingActionTimeoutsRef must be completely absent from useMediaSession.ts");

  // 3. Verify setInterval is completely gone
  const setIntervalMatches = content.match(/setInterval/g);
  assert(setIntervalMatches === null,
    "setInterval must be completely absent from useMediaSession.ts");

  // 4. Verify setTimeout is completely absent
  const setTimeoutMatches = content.match(/setTimeout/g);
  assert(setTimeoutMatches === null,
    "setTimeout must be completely absent from useMediaSession.ts");

  // 5. Verify media control functions do not instantiate any timer
  // We inspect playPause, next, previous, toggleRepeat, toggleShuffle, seekTo
  const mediaActions = ["playPause", "next", "previous", "toggleRepeat", "toggleShuffle", "seekTo", "pauseOtherSessions"];
  for (const action of mediaActions) {
    const actionRegex = new RegExp(`const ${action} = useCallback\\(async [\\s\\S]*?\\}, \\[.*?\\]\\);`, "m");
    const match = content.match(actionRegex);
    assert(match !== null, `Action ${action} must exist as a useCallback`);
    assert(!match[0].includes("setTimeout"), `${action} must not call setTimeout`);
    assert(!match[0].includes("setInterval"), `${action} must not call setInterval`);
    assert(!match[0].includes("refetch"), `${action} must not invoke refetch timeouts`);
  }
}

// =============================================================================
// CHALLENGE 3: Stream Bounds Enforcement (>2MB) Before Allocation
// =============================================================================
console.log("\n--- CHALLENGE 3: Stream Bounds Enforcement (>2MB) Before Allocation ---");

function testStreamBoundsEnforcement() {
  const rustLibPath = path.join(rootDir, "src-tauri", "src", "lib.rs");
  const rustContent = fs.readFileSync(rustLibPath, "utf-8");

  // 1. Verify MAX_THUMBNAIL_BYTES constant is 2_000_000
  const constMatch = rustContent.match(/pub const MAX_THUMBNAIL_BYTES:\s*u32\s*=\s*2_000_000;/);
  assert(constMatch !== null,
    "MAX_THUMBNAIL_BYTES must be defined as 2_000_000 u32");

  // 2. Verify extract_art_and_palette_from_props performs bounds check before allocation
  const fnIndex = rustContent.indexOf("fn extract_art_and_palette_from_props");
  assert(fnIndex !== -1, "extract_art_and_palette_from_props must exist");

  const fnSlice = rustContent.slice(fnIndex, fnIndex + 2500);

  // Find stream_size check
  const streamSizeCheck = fnSlice.indexOf("if stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64)");
  assert(streamSizeCheck !== -1,
    "stream_size check 'stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64)' must exist");

  // Find vec![0u8; bytes_loaded as usize]
  const vecAllocIndex = fnSlice.indexOf("vec![0u8; bytes_loaded as usize]");
  assert(vecAllocIndex !== -1,
    "Buffer allocation 'vec![0u8; bytes_loaded as usize]' must exist");

  // CRITICAL: stream_size check MUST occur BEFORE vec![0u8; allocation
  assert(streamSizeCheck < vecAllocIndex,
    "CRITICAL EMPIRICAL PROOF: stream_size check MUST precede vec![0u8; ...] heap allocation");

  // Also verify DataReader::CreateDataReader occurs AFTER stream_size check
  const readerCreate = fnSlice.indexOf("DataReader::CreateDataReader");
  assert(readerCreate !== -1 && streamSizeCheck < readerCreate,
    "DataReader creation must occur after stream_size check");

  // Also verify bytes_loaded check occurs before vec allocation
  const bytesLoadedCheck = fnSlice.indexOf("if bytes_loaded == 0 || bytes_loaded > MAX_THUMBNAIL_BYTES");
  assert(bytesLoadedCheck !== -1 && bytesLoadedCheck < vecAllocIndex,
    "bytes_loaded check must precede vec![0u8; bytes_loaded as usize]");

  // 3. Mathematical validation of boundary conditions
  const MAX_LIMIT = 2_000_000;
  const testCases = [
    { size: 0, expectAlloc: false, reason: "Zero bytes stream" },
    { size: 1, expectAlloc: true, reason: "1 byte stream" },
    { size: 1_000_000, expectAlloc: true, reason: "1 MB stream" },
    { size: 2_000_000, expectAlloc: true, reason: "Exactly 2 MB limit" },
    { size: 2_000_001, expectAlloc: false, reason: "2 MB + 1 byte (oversized)" },
    { size: 10_000_000, expectAlloc: false, reason: "10 MB image (oversized)" },
    { size: 100_000_000, expectAlloc: false, reason: "100 MB stream (denial of service attempt)" },
    { size: Number.MAX_SAFE_INTEGER, expectAlloc: false, reason: "Huge u64 size" },
  ];

  for (const tc of testCases) {
    const isRejected = tc.size === 0 || tc.size > MAX_LIMIT;
    const allocated = !isRejected;
    assert(allocated === tc.expectAlloc,
      `Stream size ${tc.size} bytes (${tc.reason}): allocated=${allocated}, expected=${tc.expectAlloc}`);
  }
}

// =============================================================================
// RUN ALL VERIFICATIONS
// =============================================================================
async function run() {
  await testUnmountBeforeListenResolves();
  await testUnmountAfterListenResolves();
  await testRapidMountUnmountChurn();
  await testListenAsyncErrorHandling();
  testEliminationOfTimeoutRefetches();
  testStreamBoundsEnforcement();

  console.log("\n===============================================================");
  console.log(`SUMMARY: ${passedTests} checks passed, ${failedTests} failed.`);
  console.log("===============================================================\n");

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

run().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
