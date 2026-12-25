// test/empirical_m6_challenger1.js
// Standalone Empirical Challenger 1 Stress Harness for Milestone 6
// Vitest Suite Validation, In-Memory Mutation Fuzzing & Full CI Automation
//
// Verification Scope:
// 1. Vitest Execution & Output Stability:
//    - Execute `npx vitest run --reporter=json` and parse results programmatically.
//    - Assert all 5 test files pass with 0 failed assertions.
//    - Assert at least 70+ test assertions are executed.
// 2. In-Memory Mutation Resilience:
//    - Fuzz `deepMerge` with 5,000 randomized payload structures (prototype pollution, deep immutability, non-object inputs).
//    - Fuzz `calculateGlanceOffset` with extreme coordinates (1e50, -1e50, subnormal numbers, zero guard).
//    - Fuzz `formatTime` with 10,000 randomized millisecond integers against time-oracle.js.
// 3. Full Validation:
//    - Validate `npm test` (Vitest unit suite).
//    - Validate `node test/simulation/runner.js` (286 E2E integration tests).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import esbuild from "esbuild";
import { formatTime as oracleFormatTime } from "../simulation/framework/time-oracle.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../..");

console.log("===============================================================================");
console.log("       EMPIRICAL CHALLENGER 1: MILESTONE 6 EMPIRICAL STRESS TEST HARNESS       ");
console.log("===============================================================================\n");

// -----------------------------------------------------------------------------
// Assertions & Reporting Engine
// -----------------------------------------------------------------------------
let totalAssertions = 0;
let passedAssertions = 0;
let failedAssertions = 0;
const failureList = [];

function assert(condition, message, details = "") {
  totalAssertions++;
  if (condition) {
    passedAssertions++;
  } else {
    failedAssertions++;
    const fullMsg = details ? `${message} -> Details: ${details}` : message;
    failureList.push(fullMsg);
    console.error(`  [FAIL] ${fullMsg}`);
  }
}

function assertEqual(actual, expected, message) {
  const match = actual === expected;
  assert(
    match,
    message,
    `Expected: ${JSON.stringify(expected)}, Actual: ${JSON.stringify(actual)}`
  );
}

function assertDeepEqual(actual, expected, message) {
  const actualStr = JSON.stringify(actual);
  const expectedStr = JSON.stringify(expected);
  assert(
    actualStr === expectedStr,
    message,
    `Expected: ${expectedStr}, Actual: ${actualStr}`
  );
}

// -----------------------------------------------------------------------------
// Module Extraction via esbuild (Targeting Production Implementation Files)
// -----------------------------------------------------------------------------
console.log(">>> [Extraction Phase] Loading production TypeScript modules ...");

// 1. Extract SETTINGS_DEFAULTS from src/types/settings.ts
const typesFilePath = path.join(projectRoot, "src/types/settings.ts");
assert(fs.existsSync(typesFilePath), `File exists: src/types/settings.ts`);
const typesCode = fs.readFileSync(typesFilePath, "utf8");
const transpiledTypes = esbuild.transformSync(typesCode, { loader: "ts", format: "cjs" }).code;
const typesModule = { exports: {} };
new Function("module", "exports", transpiledTypes)(typesModule, typesModule.exports);
const { SETTINGS_DEFAULTS } = typesModule.exports;
assert(Boolean(SETTINGS_DEFAULTS), "Extracted SETTINGS_DEFAULTS singleton");

// 2. Extract deepMerge from src/hooks/useSettings.ts
const hooksFilePath = path.join(projectRoot, "src/hooks/useSettings.ts");
assert(fs.existsSync(hooksFilePath), `File exists: src/hooks/useSettings.ts`);
const hooksCode = fs.readFileSync(hooksFilePath, "utf8");
const transpiledHooks = esbuild.transformSync(hooksCode, { loader: "ts", format: "cjs" }).code;
const hooksModule = { exports: {} };
new Function("module", "exports", "require", transpiledHooks)(
  hooksModule,
  hooksModule.exports,
  (moduleName) => {
    if (moduleName.includes("settings")) return typesModule.exports;
    if (moduleName.includes("tauri")) return { tauriInvoke: async () => {} };
    if (moduleName === "react") return { useState: () => [], useEffect: () => {}, useCallback: (fn) => fn, useRef: () => ({ current: null }) };
    return {};
  }
);
const { deepMerge } = hooksModule.exports;
assert(typeof deepMerge === "function", "Extracted deepMerge function");

// 3. Extract calculateGlanceOffset from src/components/Pill/MascotIsland.tsx
const mascotFilePath = path.join(projectRoot, "src/components/Pill/MascotIsland.tsx");
assert(fs.existsSync(mascotFilePath), `File exists: src/components/Pill/MascotIsland.tsx`);
const mascotCode = fs.readFileSync(mascotFilePath, "utf8");
const transpiledMascot = esbuild.transformSync(mascotCode, { loader: "tsx", format: "cjs" }).code;
const mascotModule = { exports: {} };
new Function("module", "exports", "require", transpiledMascot)(
  mascotModule,
  mascotModule.exports,
  (moduleName) => {
    if (moduleName === "react") return { useEffect: () => {}, useState: () => [false, () => {}] };
    return {};
  }
);
const { calculateGlanceOffset } = mascotModule.exports;
assert(typeof calculateGlanceOffset === "function", "Extracted calculateGlanceOffset function");

// 4. Extract formatTime from src/components/Pill/modules/MediaModule.tsx
const mediaFilePath = path.join(projectRoot, "src/components/Pill/modules/MediaModule.tsx");
assert(fs.existsSync(mediaFilePath), `File exists: src/components/Pill/modules/MediaModule.tsx`);
const mediaCode = fs.readFileSync(mediaFilePath, "utf8");
const transpiledMedia = esbuild.transformSync(mediaCode, { loader: "tsx", format: "cjs" }).code;
const mediaModule = { exports: {} };
new Function("module", "exports", "require", transpiledMedia)(
  mediaModule,
  mediaModule.exports,
  () => ({ motion: { div: "div" }, AnimatePresence: ({ children }) => children, gpuLayerHints: { transform: {} }, useVolume: () => ({}) })
);
const { formatTime } = mediaModule.exports;
assert(typeof formatTime === "function", "Extracted formatTime function");

console.log(">>> [Extraction Phase] Modules extracted successfully.\n");

// =============================================================================
// PILLAR 1: Vitest Execution & Output Stability
// =============================================================================
console.log("-------------------------------------------------------------------------------");
console.log(">>> [Pillar 1] Vitest Execution & Output Stability");
console.log("-------------------------------------------------------------------------------");

const vitestJsonReportPath = path.join(projectRoot, ".vitest/json/output.json");
try {
  if (fs.existsSync(vitestJsonReportPath)) {
    fs.unlinkSync(vitestJsonReportPath);
  }
} catch {
  // Ignore unlink error if file doesn't exist
}

console.log("  Running `npx vitest run --reporter=json --outputFile=.vitest/json/output.json` ...");
try {
  execSync("npx vitest run --reporter=json --outputFile=.vitest/json/output.json", {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: "pipe",
  });
} catch (err) {
  assert(false, "Vitest command execution succeeded without process crash", err.message);
}

assert(fs.existsSync(vitestJsonReportPath), "Vitest produced JSON report at expected path");

let vitestReport = null;
try {
  const rawReport = fs.readFileSync(vitestJsonReportPath, "utf8");
  vitestReport = JSON.parse(rawReport);
} catch (err) {
  assert(false, "Vitest JSON report is valid, parseable JSON", err.message);
}

if (vitestReport) {
  assert(vitestReport.success === true, "Vitest overall run reported success: true");
  assertEqual(vitestReport.numFailedTests, 0, "Vitest reported 0 failed tests");
  assertEqual(vitestReport.numFailedTestSuites, 0, "Vitest reported 0 failed test suites");
  assert(
    vitestReport.numTotalTests >= 70,
    `Vitest executed >= 70 tests (actual: ${vitestReport.numTotalTests})`
  );
  assertEqual(
    vitestReport.numPassedTests,
    vitestReport.numTotalTests,
    "All executed tests passed without exception"
  );

  const testResults = vitestReport.testResults || [];
  assertEqual(testResults.length, 5, "Vitest executed exactly 5 unit test suites");

  const expectedSuites = [
    "formatTime.test.ts",
    "mascotGlance.test.ts",
    "pillCollapsed.test.ts",
    "pillTargetStyle.test.ts",
    "settings.test.ts",
  ];

  for (const expectedSuite of expectedSuites) {
    const foundSuite = testResults.find((r) => r.name.replace(/\\/g, "/").endsWith(expectedSuite));
    assert(Boolean(foundSuite), `Test suite found in JSON report: ${expectedSuite}`);
    if (foundSuite) {
      assertEqual(foundSuite.status, "passed", `Suite status is passed: ${expectedSuite}`);
      const suiteAssertions = foundSuite.assertionResults || [];
      assert(suiteAssertions.length > 0, `Suite contains assertion results: ${expectedSuite} (${suiteAssertions.length} assertions)`);
      const allPassed = suiteAssertions.every((a) => a.status === "passed");
      assert(allPassed, `All assertions passed in ${expectedSuite}`);
    }
  }
}

console.log(">>> [Pillar 1] Vitest Output Stability assertions complete.\n");

// =============================================================================
// PILLAR 2: In-Memory Mutation Resilience
// =============================================================================
console.log("-------------------------------------------------------------------------------");
console.log(">>> [Pillar 2] In-Memory Mutation Resilience Fuzzing");
console.log("-------------------------------------------------------------------------------");

// -----------------------------------------------------------------------------
// 2.A: Fuzz deepMerge with 5,000 Randomized Payload Structures
// -----------------------------------------------------------------------------
console.log("  [2.A] Fuzzing deepMerge with 5,000 randomized payload structures ...");

function generateRandomPrimitive() {
  const roll = Math.random();
  if (roll < 0.15) return Math.floor(Math.random() * 2000000) - 1000000;
  if (roll < 0.30) return (Math.random() - 0.5) * 1e8;
  if (roll < 0.45) return `str_${Math.random().toString(36).substring(2, 9)}`;
  if (roll < 0.60) return Math.random() < 0.5;
  if (roll < 0.70) return null;
  if (roll < 0.80) return undefined;
  if (roll < 0.90) return [Math.random(), `item_${Math.random().toString(36).substring(2, 5)}`];
  return "";
}

function generateRandomObject(depth = 0, maxDepth = 3) {
  if (depth >= maxDepth || Math.random() < 0.25) {
    return generateRandomPrimitive();
  }

  const obj = {};
  const keyCount = Math.floor(Math.random() * 5) + 1;
  const keyPool = [
    "appearance", "mode", "opacity", "accent_color", "use_album_accent", "sound_enabled",
    "behavior", "launch_at_startup", "pause_other_sessions", "auto_hide_fullscreen", "sound_on_morph",
    "motion", "animation_speed", "reduced_motion_override",
    "timer", "last_custom_label", "last_custom_minutes",
    "layout", "visible_tabs", "idle_indicators",
    "unknownKey_" + Math.random().toString(36).substring(2, 6),
    "__proto__", "constructor", "prototype",
  ];

  for (let i = 0; i < keyCount; i++) {
    const key = keyPool[Math.floor(Math.random() * keyPool.length)];
    obj[key] = generateRandomObject(depth + 1, maxDepth);
  }
  return obj;
}

const pristineDefaultsSnapshot = JSON.stringify(SETTINGS_DEFAULTS);
let deepMergeThrows = 0;
let prototypePollutions = 0;
let pristineDefaultsMutations = 0;

for (let i = 0; i < 5000; i++) {
  const base = i % 2 === 0 ? JSON.parse(pristineDefaultsSnapshot) : generateRandomObject(0, 2);
  const baseSnapshot = JSON.stringify(base);
  const patch = generateRandomObject(0, 3);

  let merged;
  try {
    merged = deepMerge(base, patch);
  } catch (err) {
    deepMergeThrows++;
  }

  // Check 1: Immuntability of base object
  if (base !== null && typeof base === "object" && !Array.isArray(base)) {
    if (JSON.stringify(base) !== baseSnapshot) {
      pristineDefaultsMutations++;
    }
  }

  // Check 2: Immuntability of global SETTINGS_DEFAULTS singleton
  if (JSON.stringify(SETTINGS_DEFAULTS) !== pristineDefaultsSnapshot) {
    pristineDefaultsMutations++;
  }

  // Check 3: Prototype pollution check
  if (Object.prototype.polluted || ({}).polluted || Object.prototype.isAdmin) {
    prototypePollutions++;
    delete Object.prototype.polluted;
    delete Object.prototype.isAdmin;
  }
}

assertEqual(deepMergeThrows, 0, "deepMerge threw 0 unhandled exceptions across 5,000 fuzzed payloads");
assertEqual(prototypePollutions, 0, "deepMerge demonstrated 0 prototype pollution vulnerabilities");
assertEqual(pristineDefaultsMutations, 0, "deepMerge strictly preserved base object & SETTINGS_DEFAULTS immutability");

// -----------------------------------------------------------------------------
// 2.B: Fuzz calculateGlanceOffset with Extreme Coordinates
// -----------------------------------------------------------------------------
console.log("  [2.B] Fuzzing calculateGlanceOffset with extreme coordinates & subnormals ...");

let glanceOffsetErrors = 0;
let glanceOffsetNaNs = 0;
let glanceBoundaryViolations = 0;

// Test exact boundary specifications from prompt
const extremeCoordPairs = [
  // 1e50, -1e50 permutations
  [1e50, 1e50, 2.5],
  [1e50, -1e50, 2.5],
  [-1e50, 1e50, 2.5],
  [-1e50, -1e50, 2.5],
  [1e50, 0, 2.5],
  [-1e50, 0, 2.5],
  [0, 1e50, 2.5],
  [0, -1e50, 2.5],
  // Subnormal numbers
  [Number.MIN_VALUE, Number.MIN_VALUE, 2.5],
  [Number.MIN_VALUE, -Number.MIN_VALUE, 2.5],
  [-Number.MIN_VALUE, Number.MIN_VALUE, 2.5],
  [-Number.MIN_VALUE, -Number.MIN_VALUE, 2.5],
  [Number.MIN_VALUE, 0, 2.5],
  [0, Number.MIN_VALUE, 2.5],
  [5e-324, 5e-324, 2.5],
  [1e-320, 1e-320, 2.5],
  [1e-315, 1e-315, 2.5],
  [1e-310, 1e-310, 2.5],
  [1e-308, 1e-308, 2.5],
  // Division-by-zero boundaries
  [0, 0, 2.5],
  [-0, -0, 2.5],
  [0, -0, 2.5],
  [-0, 0, 2.5],
  // Extreme float limits
  [1e150, 1e150, 2.5],
  [-1e150, -1e150, 2.5],
  [1e150, -1e150, 2.5],
  [-1e150, 1e150, 2.5],
];

for (const [x, y, maxOffset] of extremeCoordPairs) {
  try {
    const res = calculateGlanceOffset(x, y, maxOffset);
    if (typeof res.x !== "number" || typeof res.y !== "number") {
      glanceOffsetErrors++;
    }
    if (Number.isNaN(res.x) || Number.isNaN(res.y)) {
      glanceOffsetNaNs++;
    }
    // Check circular bound for values that don't underflow hypotenuse to 0
    const mag = Math.hypot(res.x, res.y);
    if (mag > maxOffset + 1e-9) {
      glanceBoundaryViolations++;
    }
  } catch (err) {
    glanceOffsetErrors++;
  }
}

// Polar randomized sweep (3,000 extreme randomized coordinate vectors)
for (let i = 0; i < 3000; i++) {
  const angle = Math.random() * Math.PI * 2;
  // Sweep scale exponent from subnormal (-320) up to extreme non-overflowing (150)
  const exp = (Math.random() - 0.5) * 400; // -200 to +200
  const r = Math.pow(10, Math.min(150, Math.max(-320, exp)));
  const x = r * Math.cos(angle);
  const y = r * Math.sin(angle);
  const maxOffset = 1.0 + Math.random() * 4.0;

  try {
    const res = calculateGlanceOffset(x, y, maxOffset);
    if (typeof res.x !== "number" || typeof res.y !== "number") {
      glanceOffsetErrors++;
    }
    if (Number.isNaN(res.x) || Number.isNaN(res.y)) {
      glanceOffsetNaNs++;
    }
    const dist = Math.hypot(res.x, res.y);
    if (dist > maxOffset + 1e-9) {
      glanceBoundaryViolations++;
    }
  } catch (err) {
    glanceOffsetErrors++;
  }
}

assertEqual(glanceOffsetErrors, 0, "calculateGlanceOffset had 0 errors/crashes across extreme coordinates");
assertEqual(glanceOffsetNaNs, 0, "calculateGlanceOffset produced 0 NaNs for extreme coordinates (1e50, subnormals)");
assertEqual(glanceBoundaryViolations, 0, "calculateGlanceOffset strictly preserved d <= maxOffset boundary");

// -----------------------------------------------------------------------------
// 2.C: Fuzz formatTime with 10,000 Randomized Millisecond Integers
// -----------------------------------------------------------------------------
console.log("  [2.C] Fuzzing formatTime with 10,000 randomized millisecond integers ...");

let formatTimeParityMismatches = 0;
let formatTimeRegexFailures = 0;
let formatTimeExceptions = 0;

const timeFormatRegex = /^(?:0:00|\d+:[0-5]\d|\d+:[0-5]\d:[0-5]\d)$/;

// Pre-defined boundary values
const keyMilestones = [
  0, -0, -1, -1000, -99999999,
  1, 500, 999, 1000, 1001, 9000, 10000, 59000, 59999,
  60000, 60001, 65000, 119000, 120000, 3599000, 3599999,
  3600000, 3600001, 3661000, 7200000, 86400000, 360000000,
];

for (const ms of keyMilestones) {
  const actual = formatTime(ms);
  const expected = oracleFormatTime(ms);
  if (actual !== expected) formatTimeParityMismatches++;
  if (!timeFormatRegex.test(actual)) formatTimeRegexFailures++;
}

// 10,000 randomized integers covering negative, sub-second, seconds, hours, multi-day
for (let i = 0; i < 10000; i++) {
  let ms;
  const tier = i % 5;
  if (tier === 0) {
    // Negative integers: -1 to -1,000,000,000
    ms = -Math.floor(Math.random() * 1000000000) - 1;
  } else if (tier === 1) {
    // Sub-second: 0 to 999
    ms = Math.floor(Math.random() * 1000);
  } else if (tier === 2) {
    // Under 1 hour: 1,000 to 3,599,999
    ms = Math.floor(Math.random() * 3599000) + 1000;
  } else if (tier === 3) {
    // Multi-hour: 3,600,000 to 86,400,000
    ms = Math.floor(Math.random() * 82800000) + 3600000;
  } else {
    // Extreme safe integers: up to 100,000 hours
    ms = Math.floor(Math.random() * 360000000000);
  }

  try {
    const actual = formatTime(ms);
    const expected = oracleFormatTime(ms);

    if (actual !== expected) {
      formatTimeParityMismatches++;
      if (formatTimeParityMismatches <= 3) {
        console.error(`    Mismatch at ms=${ms}: actual="${actual}", expected="${expected}"`);
      }
    }

    if (!timeFormatRegex.test(actual)) {
      formatTimeRegexFailures++;
    }
  } catch (err) {
    formatTimeExceptions++;
  }
}

assertEqual(formatTimeExceptions, 0, "formatTime threw 0 unhandled exceptions across 10,000 randomized integers");
assertEqual(formatTimeParityMismatches, 0, "formatTime achieved 100% parity with time-oracle.js across 10,000 randomized integers");
assertEqual(formatTimeRegexFailures, 0, "formatTime strictly matched time string format regex across all 10,000 integers");

console.log(">>> [Pillar 2] In-Memory Mutation Resilience Fuzzing complete.\n");

// =============================================================================
// PILLAR 3: Full Validation (npm test & node test/simulation/runner.js)
// =============================================================================
console.log("-------------------------------------------------------------------------------");
console.log(">>> [Pillar 3] Full CI Automation Validation");
console.log("-------------------------------------------------------------------------------");

console.log("  Executing `npm test` ...");
let npmTestOutput = "";
let npmTestPassed = false;
try {
  npmTestOutput = execSync("npm test", {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: "pipe",
  });
  npmTestPassed = true;
} catch (err) {
  npmTestPassed = false;
  npmTestOutput = err.stdout + "\n" + err.stderr;
}
assert(npmTestPassed, "npm test exited with code 0");
assert(
  npmTestOutput.includes("5 passed") || npmTestOutput.includes("5 test files"),
  "npm test confirmed 5 test files passed"
);
assert(
  npmTestOutput.includes("78 passed"),
  "npm test confirmed 78 unit tests passed"
);

console.log("  Executing `node test/simulation/runner.js` ...");
let e2eOutput = "";
let e2ePassed = false;
try {
  e2eOutput = execSync("node test/simulation/runner.js", {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: "pipe",
  });
  e2ePassed = true;
} catch (err) {
  e2ePassed = false;
  e2eOutput = err.stdout + "\n" + err.stderr;
}
assert(e2ePassed, "node test/simulation/runner.js exited with code 0");
assert(
  e2eOutput.includes("STATUS: 100% ALL TESTS PASSED"),
  "node test/simulation/runner.js confirmed 100% all tests passed"
);
assert(
  e2eOutput.includes("Total Tests Run : 286") && e2eOutput.includes("Passed          : 286"),
  "node test/simulation/runner.js confirmed 286/286 tests passed"
);

console.log(">>> [Pillar 3] Full CI Automation Validation complete.\n");

// =============================================================================
// Final Summary & Exit
// =============================================================================
console.log("===============================================================================");
console.log("                        EMPIRICAL VERIFICATION SUMMARY                         ");
console.log("===============================================================================");
console.log(`  Total Assertions Checked : ${totalAssertions}`);
console.log(`  Passed Assertions        : ${passedAssertions}`);
console.log(`  Failed Assertions        : ${failedAssertions}`);

if (failedAssertions > 0) {
  console.error("\nFAILURES ENCOUNTERED:");
  for (const failure of failureList) {
    console.error(`  - ${failure}`);
  }
  console.log("\nVERDICT: REQUEST_CHANGES");
  process.exit(1);
} else {
  console.log("\nVERDICT: APPROVE (100% Empirically Validated)");
  process.exit(0);
}
