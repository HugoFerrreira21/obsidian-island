// test/simulation/runner.js
// Standalone Simulation / Oracles Test Suite Runner for Obsidian Island
// NOTE: these suites simulate native behavior via JS oracles and IPC simulators.
// They are NOT native E2E tests: real native validation is covered by `npm test`
// (Vitest unit tests against real source) and `npm run test:cargo` (Rust tests).

import { globalTestContext } from "./framework/test-engine.js";

// --- Tier 1: Feature Coverage (F01 - F25) ---
import "./tier1-features/f01_gsmtc_manager.test.js";
import "./tier1-features/f02_sleep_loops.test.js";
import "./tier1-features/f03_frontend_polling.test.js";
import "./tier1-features/f04_lru_cache.test.js";
import "./tier1-features/f05_time_formatter.test.js";
import "./tier1-features/f06_media_controls.test.js";
import "./tier1-features/f07_dwm_blur.test.js";
import "./tier1-features/f08_nchittest_hook.test.js";
import "./tier1-features/f09_dpi_handling.test.js";
import "./tier1-features/f10_hit_test_sync.test.js";
import "./tier1-features/f11_rust_core.test.js";
import "./tier1-features/f12_rust_services.test.js";
import "./tier1-features/f13_rust_ui.test.js";
import "./tier1-features/f14_lean_lib.test.js";
import "./tier1-features/f15_mascot_island.test.js";
import "./tier1-features/f16_pill_collapsed.test.js";
import "./tier1-features/f17_pill_expanded.test.js";
import "./tier1-features/f18_use_window_sync.test.js";
import "./tier1-features/f19_orphan_pruning.test.js";
import "./tier1-features/f20_settings_ui.test.js";
import "./tier1-features/f21_bom_settings.test.js";
import "./tier1-features/f22_fullscreen_detect.test.js";
import "./tier1-features/f23_vitest_suite.test.js";
import "./tier1-features/f24_dimension_tests.test.js";
import "./tier1-features/f25_cargo_tests.test.js";

// --- Tier 2: Boundary & Corner Cases ---
import "./tier2-boundaries/f01_to_f05_boundaries.test.js";
import "./tier2-boundaries/f06_to_f10_boundaries.test.js";
import "./tier2-boundaries/f11_to_f14_boundaries.test.js";
import "./tier2-boundaries/f15_to_f19_boundaries.test.js";
import "./tier2-boundaries/f20_to_f25_boundaries.test.js";

// --- Tier 3: Cross-Feature Interactions ---
import "./tier3-interactions/media_window_sync.test.js";
import "./tier3-interactions/fullscreen_hittest.test.js";
import "./tier3-interactions/settings_blur_theme.test.js";
import "./tier3-interactions/notification_mascot.test.js";
import "./tier3-interactions/dpi_hittest_resize.test.js";
import "./tier3-interactions/settings_persistence_ipc.test.js";

// --- Tier 4: Real-World Scenarios ---
import "./tier4-scenarios/scenario_cold_boot_to_playback.test.js";
import "./tier4-scenarios/scenario_gaming_fullscreen_cycle.test.js";
import "./tier4-scenarios/scenario_rapid_track_scrubbing.test.js";
import "./tier4-scenarios/scenario_multimonitor_roaming.test.js";
import "./tier4-scenarios/scenario_notification_storm.test.js";
import "./tier4-scenarios/scenario_corrupt_settings_recovery.test.js";

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    tier: null,
    feature: null,
    verbose: false,
    bail: false,
  };

  for (const arg of args) {
    if (arg.startsWith("--tier=")) {
      const val = arg.split("=")[1];
      options.tier = val.startsWith("tier") ? val : `tier${val}`;
    } else if (arg.startsWith("--feature=")) {
      options.feature = arg.split("=")[1];
    } else if (arg === "--verbose" || arg === "-v") {
      options.verbose = true;
    } else if (arg === "--bail" || arg === "-b") {
      options.bail = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
Obsidian Island Simulation / Oracles Test Suite Runner
Usage:
  node test/simulation/runner.js [options]

Options:
  --tier=1|2|3|4    Filter by test tier
  --feature=F01     Filter by feature ID (e.g. F01, F08)
  --verbose, -v     Print every test name and duration
  --bail, -b        Stop on first test failure
  --help, -h        Show this help message
`);
      process.exit(0);
    }
  }

  return options;
}

async function main() {
  const options = parseArgs();

  console.log("\n=======================================================");
  console.log("     OBSIDIAN ISLAND SIMULATION / ORACLES RUNNER       ");
  console.log("=======================================================");
  console.log(`Node Version : ${process.version}`);
  console.log(`Environment  : ${process.platform} (${process.arch})`);
  console.log(`Filters      : ${options.tier ? `Tier: ${options.tier} ` : ""}${options.feature ? `Feature: ${options.feature} ` : "All Suites"}`);
  console.log("-------------------------------------------------------\n");

  const results = await globalTestContext.run(options);

  console.log("\n-------------------------------------------------------");
  console.log("                  TEST RUN SUMMARY                     ");
  console.log("-------------------------------------------------------");
  console.log(`Total Tests Run : ${results.total}`);
  console.log(`Passed          : ${results.passed}`);
  console.log(`Failed          : ${results.failed}`);
  console.log(`Total Duration  : ${results.durationMs}ms`);

  if (results.failures.length > 0) {
    console.log("\nFailures Details:");
    results.failures.forEach((f, idx) => {
      console.log(`\n  ${idx + 1}) [${f.tier || "Suite"}] ${f.suite} > ${f.test}`);
      console.log(`     Error: ${f.error}`);
    });
    console.log("\n=======================================================");
    console.log("                   STATUS: FAILED                      ");
    console.log("=======================================================\n");
    process.exit(1);
  } else {
    console.log("\n=======================================================");
    console.log("             STATUS: 100% ALL TESTS PASSED             ");
    console.log("=======================================================\n");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Fatal error during test run:", err);
  process.exit(1);
});
