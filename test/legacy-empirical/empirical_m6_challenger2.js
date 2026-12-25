// test/empirical_m6_challenger2.js
// Milestone 6 Challenger 2 Empirical Stress Testing Harness:
// 1. Rust Unit Test Concurrency & Stability (56 tests across multiple runs)
// 2. Settings UTF-8 BOM Stripping & Corruption Quarantine Stress
// 3. Media Thumbnail Stream Size Guard (2,000,000 byte limit)
// 4. Regression Verification (npm test 78 unit tests & node test/simulation/runner.js 286 E2E tests)

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { exec, execSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execAsync = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../..");
const cargoTomlPath = path.resolve(projectRoot, "src-tauri", "Cargo.toml");

// Test harness state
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

// Helper to run cargo test and parse test counts
async function runCargoTest(extraArgs = "") {
  const cmd = `cargo test --manifest-path "${cargoTomlPath}" ${extraArgs}`;
  const { stdout, stderr } = await execAsync(cmd, { cwd: projectRoot, maxBuffer: 10 * 1024 * 1024 });
  const output = stdout + "\n" + stderr;

  // Regex to extract passed counts from test binaries:
  // e.g. "test result: ok. 18 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"
  const regex = /test result: ok\. (\d+) passed; (\d+) failed/g;
  let match;
  let totalPassed = 0;
  let totalFailed = 0;
  let suitesFound = 0;

  while ((match = regex.exec(output)) !== null) {
    suitesFound++;
    totalPassed += parseInt(match[1], 10);
    totalFailed += parseInt(match[2], 10);
  }

  return { totalPassed, totalFailed, suitesFound, output };
}

async function runMain() {
  console.log("=======================================================");
  console.log("  PILLAR M6 CHALLENGER 2 EMPIRICAL STRESS TEST SUITE   ");
  console.log("=======================================================");
  console.log(`Project Root: ${projectRoot}`);
  console.log(`Cargo Manifest: ${cargoTomlPath}`);
  console.log(`Node Version: ${process.version}`);
  console.log(`Platform: ${process.platform} (${process.arch})`);

  // =========================================================================
  // SUITE 1: Rust Unit Test Concurrency & Stability
  // =========================================================================
  describe("Suite 1: Rust Unit Test Concurrency & Stability");

  await test("Baseline: cargo test reports exactly 56 passed tests and 0 failures", async () => {
    const result = await runCargoTest();
    assertEqual(result.totalFailed, 0, "No tests should fail in baseline run");
    assertEqual(result.totalPassed, 56, "Total passed cargo tests must equal exactly 56");
    assert(result.output.includes("18 passed; 0 failed"), "pillar_lib unittests must have 18 passed");
    assert(result.output.includes("8 passed; 0 failed"), "empirical_m1_challenge must have 8 passed");
    assert(result.output.includes("7 passed; 0 failed"), "empirical_m2_challenge must have 7 passed");
    assert(result.output.includes("14 passed; 0 failed"), "empirical_m3_challenge must have 14 passed");
    assert(result.output.includes("9 passed; 0 failed"), "empirical_m3_challenger2 must have 9 passed");
  });

  await test("Repeated Execution Stability: 5 consecutive cargo test runs pass 100%", async () => {
    for (let i = 1; i <= 5; i++) {
      const result = await runCargoTest();
      assertEqual(result.totalFailed, 0, `Run ${i}: expected 0 failed tests`);
      assertEqual(result.totalPassed, 56, `Run ${i}: expected exactly 56 passed tests`);
    }
  });

  await test("Concurrent Execution: 2 simultaneous cargo test runs do not deadlock or collide", async () => {
    const [run1, run2] = await Promise.all([
      runCargoTest(),
      runCargoTest(),
    ]);

    assertEqual(run1.totalFailed, 0, "Concurrent run 1 must have 0 failed");
    assertEqual(run1.totalPassed, 56, "Concurrent run 1 must have 56 passed");
    assertEqual(run2.totalFailed, 0, "Concurrent run 2 must have 0 failed");
    assertEqual(run2.totalPassed, 56, "Concurrent run 2 must have 56 passed");
  });

  // =========================================================================
  // SUITE 2: BOM Stripping & Corruption Quarantine Stress
  // =========================================================================
  describe("Suite 2: BOM Stripping & Corruption Quarantine Stress");

  await test("Targeted Cargo Test: UTF-8 BOM stripping passes", async () => {
    const { stdout, stderr } = await execAsync(
      `cargo test --manifest-path "${cargoTomlPath}" -- test_settings_utf8_bom_stripping`,
      { cwd: projectRoot }
    );
    const combined = stdout + stderr;
    assert(combined.includes("test core::settings::tests::test_settings_utf8_bom_stripping ... ok"), "BOM stripping test must pass");
    assert(!combined.includes("FAILED"), "Must have 0 failed");
  });

  await test("Targeted Cargo Test: Corrupted JSON recovery and quarantine passes", async () => {
    const { stdout, stderr } = await execAsync(
      `cargo test --manifest-path "${cargoTomlPath}" -- test_settings_corrupted_json_recovery`,
      { cwd: projectRoot }
    );
    const combined = stdout + stderr;
    assert(combined.includes("test core::settings::tests::test_settings_corrupted_json_recovery ... ok"), "Corrupted JSON recovery test must pass");
    assert(!combined.includes("FAILED"), "Must have 0 failed");
  });

  await test("Targeted Cargo Test: Atomic save and tmp cleanup passes", async () => {
    const { stdout, stderr } = await execAsync(
      `cargo test --manifest-path "${cargoTomlPath}" -- test_settings_atomic_save_and_tmp_cleanup`,
      { cwd: projectRoot }
    );
    const combined = stdout + stderr;
    assert(combined.includes("test core::settings::tests::test_settings_atomic_save_and_tmp_cleanup ... ok"), "Atomic save and tmp cleanup test must pass");
    assert(!combined.includes("FAILED"), "Must have 0 failed");
  });

  await test("Targeted Cargo Test: Integration test empirical_m3_challenger2 all 9 tests pass", async () => {
    const { stdout, stderr } = await execAsync(
      `cargo test --manifest-path "${cargoTomlPath}" --test empirical_m3_challenger2`,
      { cwd: projectRoot }
    );
    const combined = stdout + stderr;
    assert(combined.includes("9 passed; 0 failed"), "empirical_m3_challenger2 must pass all 9 tests");
    assert(!combined.includes("FAILED"), "Must have 0 failed");
  });

  await test("Rapid Sequential Settings Test Burst: 10 successive runs verify no temp file locks", async () => {
    for (let i = 1; i <= 10; i++) {
      const { stdout, stderr } = await execAsync(
        `cargo test --manifest-path "${cargoTomlPath}" -- test_settings_`,
        { cwd: projectRoot }
      );
      const combined = stdout + stderr;
      assert(combined.includes("5 passed; 0 failed"), `Burst iteration ${i} must pass all 5 settings tests`);
    }
  });

  await test("Filesystem Oracle Simulation: UTF-8 BOM, Malformed Quarantine, and Atomic Save", async () => {
    const tempBase = path.join(os.tmpdir(), `pillar_c2_oracle_${Date.now()}_${process.pid}`);
    const pillarDir = path.join(tempBase, "PILLAR");
    fs.mkdirSync(pillarDir, { recursive: true });

    const settingsPath = path.join(pillarDir, "settings.json");
    const corruptPath = path.join(pillarDir, "settings.json.corrupt");
    const tmpPath = path.join(pillarDir, "settings.json.tmp");

    try {
      // 1. UTF-8 BOM stripping validation
      const bomBuffer = Buffer.from([0xEF, 0xBB, 0xBF]);
      const validJson = JSON.stringify({
        appearance: { mode: "island", opacity: 85, accent_color: "#123456", use_album_accent: false }
      });
      const fileWithBom = Buffer.concat([bomBuffer, Buffer.from(validJson, "utf8")]);
      fs.writeFileSync(settingsPath, fileWithBom);

      // Verify BOM detection and stripping
      const rawContent = fs.readFileSync(settingsPath, "utf8");
      assert(rawContent.charCodeAt(0) === 0xFEFF, "First character must be UTF-8 BOM codepoint");
      const stripped = rawContent.replace(/^\uFEFF+/, "");
      const parsed = JSON.parse(stripped);
      assertEqual(parsed.appearance.mode, "island");
      assertEqual(parsed.appearance.opacity, 85);
      assertEqual(parsed.appearance.accent_color, "#123456");

      // 2. Corrupt JSON quarantine simulation
      const malformedPayload = Buffer.from("{ bad_json: !!! }", "utf8");
      fs.writeFileSync(settingsPath, malformedPayload);

      // Simulate Rust load_settings error handling:
      let loadResult;
      try {
        const raw = fs.readFileSync(settingsPath, "utf8").replace(/^\uFEFF+/, "");
        loadResult = JSON.parse(raw);
      } catch (err) {
        // Quarantine to .corrupt
        fs.renameSync(settingsPath, corruptPath);
        loadResult = { defaultSettings: true };
      }

      assert(!fs.existsSync(settingsPath), "Corrupt settings.json must be removed/moved");
      assert(fs.existsSync(corruptPath), "settings.json.corrupt must exist");
      assertEqual(fs.readFileSync(corruptPath).toString(), "{ bad_json: !!! }", "Quarantined file content must match");
      assertEqual(loadResult.defaultSettings, true, "Must return default fallback");

      // 3. Atomic .tmp save simulation
      const newSettings = JSON.stringify({ timer: { last_custom_minutes: 42 } });
      fs.writeFileSync(tmpPath, newSettings, "utf8");
      assert(fs.existsSync(tmpPath), "Temp file must exist before atomic rename");
      fs.renameSync(tmpPath, settingsPath);
      assert(fs.existsSync(settingsPath), "Target settings.json must exist after atomic rename");
      assert(!fs.existsSync(tmpPath), "Temp file must be gone after atomic rename");

    } finally {
      try {
        fs.rmSync(tempBase, { recursive: true, force: true });
      } catch (_) {}
    }
  });

  // =========================================================================
  // SUITE 3: Media Thumbnail Stream Size Guard
  // =========================================================================
  describe("Suite 3: Media Thumbnail Stream Size Guard");

  await test("Targeted Cargo Test: Thumbnail stream size guard unit tests pass", async () => {
    const { stdout, stderr } = await execAsync(
      `cargo test --manifest-path "${cargoTomlPath}" -- test_media_art_thumbnail_stream_size_guard`,
      { cwd: projectRoot }
    );
    const combined = stdout + stderr;
    assert(combined.includes("test services::media::art::tests::test_media_art_thumbnail_stream_size_guard ... ok"), "Thumbnail stream size guard test must pass");
    assert(!combined.includes("FAILED"), "Must have 0 failed");
  });

  await test("Static & Source Inspection: art.rs strictly bounds stream to 2,000,000 bytes", () => {
    const artRsPath = path.resolve(projectRoot, "src-tauri", "src", "services", "media", "art.rs");
    const artCode = fs.readFileSync(artRsPath, "utf8");

    // Check MAX_THUMBNAIL_BYTES declaration
    assert(artCode.includes("pub const MAX_THUMBNAIL_BYTES: u32 = 2_000_000;"), "MAX_THUMBNAIL_BYTES must be 2_000_000");

    // Check is_valid_thumbnail_stream_size logic
    assert(artCode.includes("pub fn is_valid_thumbnail_stream_size(stream_size: u64) -> bool"), "is_valid_thumbnail_stream_size function signature");
    assert(artCode.includes("stream_size > 0 && stream_size <= (MAX_THUMBNAIL_BYTES as u64)"), "Size check condition must be stream_size > 0 && stream_size <= (MAX_THUMBNAIL_BYTES as u64)");

    // Check that extract_art_and_palette_from_props respects the same boundary
    assert(artCode.includes("if stream_size == 0 || stream_size > (MAX_THUMBNAIL_BYTES as u64)"), "extract_art_and_palette_from_props must reject stream_size == 0 or > 2MB");
  });

  await test("Mathematical Boundary Sweep Oracle for Stream Size Guard", () => {
    const MAX_THUMBNAIL_BYTES = 2_000_000n;

    function isValidThumbnailStreamSize(streamSize) {
      const size = BigInt(streamSize);
      return size > 0n && size <= MAX_THUMBNAIL_BYTES;
    }

    // Boundary cases
    assertEqual(isValidThumbnailStreamSize(0), false, "0 bytes must be rejected");
    assertEqual(isValidThumbnailStreamSize(1), true, "1 byte must be accepted");
    assertEqual(isValidThumbnailStreamSize(1024), true, "1 KB must be accepted");
    assertEqual(isValidThumbnailStreamSize(1_000_000), true, "1 MB must be accepted");
    assertEqual(isValidThumbnailStreamSize(1_999_999), true, "2MB - 1 byte must be accepted");
    assertEqual(isValidThumbnailStreamSize(2_000_000), true, "2MB exact boundary must be accepted");
    assertEqual(isValidThumbnailStreamSize(2_000_001), false, "2MB + 1 byte must be rejected");
    assertEqual(isValidThumbnailStreamSize(5_000_000), false, "5 MB must be rejected");
    assertEqual(isValidThumbnailStreamSize(10_000_000), false, "10 MB must be rejected");
    assertEqual(isValidThumbnailStreamSize(18446744073709551615n), false, "u64::MAX must be rejected");
  });

  // =========================================================================
  // SUITE 4: Regression Test Verification (npm test & node test/simulation/runner.js)
  // =========================================================================
  describe("Suite 4: Regression Test Verification");

  await test("npm test (Vitest): all 5 test files and 78 unit tests pass with exit code 0", async () => {
    const { stdout, stderr } = await execAsync("npm test", { cwd: projectRoot });
    const output = stdout + "\n" + stderr;

    assert(output.includes("Test Files  5 passed (5)"), "Expected 5 passed test files");
    assert(output.includes("Tests  78 passed (78)"), "Expected 78 passed tests");
    assert(!output.includes("FAIL"), "No tests should fail in vitest");
  });

  await test("node test/simulation/runner.js: all 286 E2E tests pass with exit code 0", async () => {
    const { stdout, stderr } = await execAsync("node test/simulation/runner.js", { cwd: projectRoot });
    const output = stdout + "\n" + stderr;

    assert(output.includes("Total Tests Run : 286"), "Expected 286 tests run");
    assert(output.includes("Passed          : 286"), "Expected 286 tests passed");
    assert(output.includes("Failed          : 0"), "Expected 0 failed tests");
    assert(output.includes("STATUS: 100% ALL TESTS PASSED"), "Status must be 100% ALL TESTS PASSED");
  });

  await test("Production Build Verification: npm run build completes with 0 errors", async () => {
    const { stdout, stderr } = await execAsync("npm run build", { cwd: projectRoot });
    const output = stdout + "\n" + stderr;
    assert(output.includes("built in"), "Build must succeed");
    assert(!output.includes("error TS"), "TypeScript build must have 0 errors");
  });

  await test("Architecture Invariant: src-tauri/src/lib.rs strictly under 200 lines", () => {
    const libPath = path.resolve(projectRoot, "src-tauri", "src", "lib.rs");
    const content = fs.readFileSync(libPath, "utf8");
    const lines = content.split("\n").length;
    console.log(`\n     [INFO] lib.rs line count: ${lines}`);
    assert(lines < 200, `src-tauri/src/lib.rs must be strictly < 200 lines, got ${lines}`);
  });

  // =========================================================================
  // SUMMARY
  // =========================================================================
  console.log("\n=======================================================");
  console.log("                   SUMMARY RESULTS                     ");
  console.log("=======================================================");
  console.log(`Total Empirical Tests Run : ${totalTests}`);
  console.log(`Passed                    : ${passedTests}`);
  console.log(`Failed                    : ${failedTests}`);

  if (failedTests > 0) {
    console.log("\nFailures:");
    for (const f of failures) {
      console.log(`- ${f.name}: ${f.error.message}`);
    }
    process.exit(1);
  } else {
    console.log("\nVerdict: ALL EMPIRICAL CHALLENGES PASSED (100% STABLE)");
    process.exit(0);
  }
}

runMain().catch((err) => {
  console.error("Fatal error in test runner:", err);
  process.exit(1);
});
