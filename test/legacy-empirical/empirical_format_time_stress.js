// test/empirical_format_time_stress.js
// Empirical Challenger stress-test harness for formatTime edge cases and performance

import { formatTime as oracleFormatTime } from "../simulation/framework/time-oracle.js";
import fs from "fs";

// Read and extract formatTime from its leaf module directly to test the true implementation
// (depuis le refactoring barrel, formatTime vit dans media/formatTime.ts et MediaModule.tsx le ré-exporte)
const formatTimeSrc = fs.readFileSync("src/components/Pill/modules/media/formatTime.ts", "utf8");
const match = formatTimeSrc.match(/export function formatTime\(ms: number\): string \{([\s\S]*?)\n\}/);
if (!match) {
  throw new Error("Could not extract formatTime from media/formatTime.ts");
}

// Construct exact implementation function
const actualFormatTime = new Function("ms", match[1]);

console.log("=======================================================");
console.log("       EMPIRICAL CHALLENGER: formatTime STRESS TEST    ");
console.log("=======================================================\n");

let passedCount = 0;
let failedCount = 0;

function assertEqual(actual, expected, description) {
  if (actual !== expected) {
    console.error(`  [FAIL] ${description}: Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    failedCount++;
  } else {
    passedCount++;
  }
}

// 1. Boundary Values
console.log("--- 1. Boundary & Special Value Verification ---");
const testCases = [
  // Zero & Sub-zero
  { input: 0, expected: "0:00", label: "Zero milliseconds" },
  { input: -0, expected: "0:00", label: "Negative zero" },
  { input: -1, expected: "0:00", label: "Negative 1 millisecond" },
  { input: -1000, expected: "0:00", label: "Negative 1 second" },
  { input: -99999999, expected: "0:00", label: "Large negative milliseconds" },

  // Sub-second
  { input: 1, expected: "0:00", label: "1 millisecond" },
  { input: 500, expected: "0:00", label: "500 milliseconds" },
  { input: 999, expected: "0:00", label: "999 milliseconds" },
  { input: 999.999, expected: "0:00", label: "999.999 milliseconds" },

  // Exact second boundaries
  { input: 1000, expected: "0:01", label: "Exact 1 second (1000ms)" },
  { input: 1001, expected: "0:01", label: "1001 milliseconds" },
  { input: 9000, expected: "0:09", label: "Exact 9 seconds" },
  { input: 10000, expected: "0:10", label: "Exact 10 seconds" },
  { input: 59000, expected: "0:59", label: "Exact 59 seconds" },
  { input: 59999, expected: "0:59", label: "59999 milliseconds" },
  { input: 60000, expected: "1:00", label: "Exact 1 minute (60000ms)" },
  { input: 60001, expected: "1:00", label: "60001 milliseconds" },
  { input: 61000, expected: "1:01", label: "1 minute 1 second" },

  // Minute & Multi-minute
  { input: 599000, expected: "9:59", label: "9 minutes 59 seconds" },
  { input: 600000, expected: "10:00", label: "10 minutes" },
  { input: 3599000, expected: "59:59", label: "59 minutes 59 seconds" },
  { input: 3599999, expected: "59:59", label: "3599999 milliseconds" },

  // Hour boundaries
  { input: 3600000, expected: "1:00:00", label: "Exact 1 hour (3600000ms)" },
  { input: 3600001, expected: "1:00:00", label: "1 hour 1 millisecond" },
  { input: 3601000, expected: "1:00:01", label: "1 hour 1 second" },
  { input: 3661000, expected: "1:01:01", label: "1 hour 1 minute 1 second" },
  { input: 7199000, expected: "1:59:59", label: "1 hour 59 minutes 59 seconds" },
  { input: 7200000, expected: "2:00:00", label: "Exact 2 hours" },

  // Multi-hour & Extreme
  { input: 36000000, expected: "10:00:00", label: "10 hours" },
  { input: 360000000, expected: "100:00:00", label: "100 hours" },
  { input: 3600000000, expected: "1000:00:00", label: "1000 hours" },

  // Floating point inputs
  { input: 1234.567, expected: "0:01", label: "Fractional 1234.567ms" },
  { input: 65432.1, expected: "1:05", label: "Fractional 65432.1ms" },
  { input: 3661000.99, expected: "1:01:01", label: "Fractional 3661000.99ms" },

  // Non-finite & Invalid inputs
  { input: NaN, expected: "0:00", label: "NaN" },
  { input: Infinity, expected: "0:00", label: "+Infinity" },
  { input: -Infinity, expected: "0:00", label: "-Infinity" },
  { input: null, expected: "0:00", label: "null" },
  { input: undefined, expected: "0:00", label: "undefined" },
  { input: "invalid", expected: "0:00", label: "String 'invalid'" },
  { input: {}, expected: "0:00", label: "Object {}" },
];

for (const tc of testCases) {
  const result = actualFormatTime(tc.input);
  assertEqual(result, tc.expected, `${tc.label} [input: ${tc.input}]`);
}

// 2. Oracle Equivalence across 10,000 generated inputs
console.log("\n--- 2. Dual-Oracle Equivalence Test (10,000 samples) ---");
let equivalenceMatches = 0;
for (let i = 0; i < 10000; i++) {
  const randomMs = Math.random() < 0.1
    ? -Math.random() * 10000
    : Math.floor(Math.random() * 50000000);
  const actual = actualFormatTime(randomMs);
  const expected = oracleFormatTime(randomMs);
  if (actual === expected) {
    equivalenceMatches++;
  } else {
    console.error(`  [MISMATCH] at ms=${randomMs}: actual='${actual}', oracle='${expected}'`);
    failedCount++;
  }
}
assertEqual(equivalenceMatches, 10000, "10,000 generated inputs perfectly match oracle");

// 3. Performance & Memory Stress: 1,000,000 invocations
console.log("\n--- 3. Throughput & Stress Test (1,000,000 calls) ---");
const t0 = performance.now();
for (let i = 0; i < 1000000; i++) {
  actualFormatTime((i * 137) % 7200000);
}
const elapsed = performance.now() - t0;
console.log(`  1,000,000 calls completed in: ${elapsed.toFixed(2)}ms (${(elapsed / 1000).toFixed(4)}µs/call)`);
if (elapsed < 1000) {
  passedCount++;
  console.log("  [PASS] Throughput > 1,000,000 calls/sec verified.");
} else {
  failedCount++;
  console.error("  [FAIL] Performance too slow: > 1000ms for 1M calls.");
}

console.log("\n=======================================================");
console.log(`Summary: Passed: ${passedCount}, Failed: ${failedCount}`);
console.log("=======================================================\n");

if (failedCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
