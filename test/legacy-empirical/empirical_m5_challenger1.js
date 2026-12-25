// test/empirical_m5_challenger1.js
// Standalone Empirical Challenger 1 Test Suite for Milestone 5:
// Settings UI, Types, Defaults, Persistence & Fullscreen Auto-Hide Contracts
//
// Verification Scope:
// 1. Line count constraint: src/components/Pill/Pill.tsx strictly < 150 lines.
// 2. Settings Types & Defaults: src/types/settings.ts vs test/simulation/framework/settings-oracle.js.
// 3. Partial mutation behavior, immutability & JSON serialization resilience (BOM, corruption).
// 4. useSettings deepMerge logic: nested property merge across appearance, behavior, motion, timer, layout.
// 5. useSettings Hook Lifecycle: optimistic state, debounced persistence, resetSettings & rollback.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { getDefaultAppSettings, MockSettingsStorage, UTF8_BOM } from "../simulation/framework/settings-oracle.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../..");

console.log("===============================================================================");
console.log("       EMPIRICAL CHALLENGER 1: MILESTONE 5 EMPIRICAL STRESS TEST SUITE         ");
console.log("===============================================================================\n");

// -----------------------------------------------------------------------------
// Test Harness Infrastructure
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
    `Expected:\n${expectedStr}\nActual:\n${actualStr}`
  );
}

// -----------------------------------------------------------------------------
// Module Loading & Extraction via esbuild
// -----------------------------------------------------------------------------
console.log(">>> [Extraction Phase] Loading production TypeScript modules ...");

// 1. Extract SETTINGS_DEFAULTS from src/types/settings.ts
const typesFilePath = path.join(projectRoot, "src/types/settings.ts");
assert(fs.existsSync(typesFilePath), `File exists: src/types/settings.ts`);

const typesCode = fs.readFileSync(typesFilePath, "utf8");
const transpiledTypes = esbuild.transformSync(typesCode, {
  loader: "ts",
  format: "cjs",
}).code;

const typesModule = { exports: {} };
new Function("module", "exports", transpiledTypes)(typesModule, typesModule.exports);
const { SETTINGS_DEFAULTS } = typesModule.exports;
assert(Boolean(SETTINGS_DEFAULTS), "Extracted SETTINGS_DEFAULTS from src/types/settings.ts");

// 2. Extract deepMerge and useSettings from src/hooks/useSettings.ts
const hooksFilePath = path.join(projectRoot, "src/hooks/useSettings.ts");
assert(fs.existsSync(hooksFilePath), `File exists: src/hooks/useSettings.ts`);

const hooksCode = fs.readFileSync(hooksFilePath, "utf8");
const transpiledHooks = esbuild.transformSync(hooksCode, {
  loader: "ts",
  format: "cjs",
}).code;

let mockedTauriInvoke = async () => {};
const mockReactProxy = {
  useState: (...args) => globalThis.__mockReact?.useState(...args),
  useEffect: (...args) => globalThis.__mockReact?.useEffect(...args),
  useCallback: (...args) => globalThis.__mockReact?.useCallback(...args),
  useRef: (...args) => globalThis.__mockReact?.useRef(...args),
  useMemo: (...args) => globalThis.__mockReact?.useMemo(...args),
};

const hooksModule = { exports: {} };
new Function("module", "exports", "require", transpiledHooks)(
  hooksModule,
  hooksModule.exports,
  (moduleName) => {
    if (moduleName.includes("settings")) return typesModule.exports;
    if (moduleName.includes("tauri")) return { tauriInvoke: (...args) => mockedTauriInvoke(...args) };
    if (moduleName === "react") return mockReactProxy;
    return {};
  }
);

const { deepMerge, useSettings } = hooksModule.exports;
assert(typeof deepMerge === "function", "Extracted deepMerge function from src/hooks/useSettings.ts");
assert(typeof useSettings === "function", "Extracted useSettings hook from src/hooks/useSettings.ts");

console.log(">>> [Extraction Phase] Successfully extracted modules and functions.\n");

// =============================================================================
// TEST SUITE 1: Pill.tsx Line Count & Structural Architecture
// =============================================================================
console.log("-------------------------------------------------------------------------------");
console.log("TEST SUITE 1: Pill.tsx Line Count & Architectural Constraints");
console.log("-------------------------------------------------------------------------------");

{
  const pillPath = path.join(projectRoot, "src/components/Pill/Pill.tsx");
  assert(fs.existsSync(pillPath), `Pill.tsx exists at: ${pillPath}`);

  const pillContent = fs.readFileSync(pillPath, "utf8");
  const rawLines = pillContent.split(/\r?\n/);
  // Remove trailing empty line if present
  const lineCount = rawLines[rawLines.length - 1] === "" ? rawLines.length - 1 : rawLines.length;

  console.log(`  Measured line count for Pill.tsx: ${lineCount} lines (Budget: strictly < 150)`);

  assert(
    lineCount < 150,
    `Pill.tsx line count is strictly < 150 lines (Actual: ${lineCount})`,
    `File exceeded 150 lines: count was ${lineCount}`
  );
  assert(
    lineCount <= 147,
    `Pill.tsx matches or is below budget (Actual: ${lineCount})`
  );

  // Structural checks: verify key Milestone 5 wiring exists in Pill.tsx
  assert(
    pillContent.includes("useSettings"),
    "Pill.tsx imports and integrates useSettings hook"
  );
  assert(
    pillContent.includes("useFullscreenDetection"),
    "Pill.tsx imports and integrates useFullscreenDetection hook"
  );
  assert(
    pillContent.includes("auto_hide_fullscreen"),
    "Pill.tsx checks auto_hide_fullscreen setting"
  );
  assert(
    pillContent.includes("settings"),
    "Pill.tsx references settings"
  );
  assert(
    pillContent.includes("set_hit_test_shape") && pillContent.includes("width: 0, height: 0"),
    "Pill.tsx zeroes hit-test shape when hidden during fullscreen"
  );
  assert(
    pillContent.includes("open_settings_tab"),
    "Pill.tsx handles open_settings_tab workflow action"
  );
  assert(
    pillContent.includes("EXP_TABS") && pillContent.includes('"settings"'),
    "Pill.tsx includes 'settings' tab in expanded tab list"
  );
  assert(
    pillContent.includes("updateSettings={updateSettings}"),
    "Pill.tsx passes updateSettings to PillExpanded"
  );
  assert(
    pillContent.includes("resetSettings={resetSettings}"),
    "Pill.tsx passes resetSettings to PillExpanded"
  );
}

// =============================================================================
// TEST SUITE 2: SETTINGS_DEFAULTS vs settings-oracle.js Invariants
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 2: SETTINGS_DEFAULTS Deep Equality vs Settings Oracle");
console.log("-------------------------------------------------------------------------------");

{
  const oracleDefaults = getDefaultAppSettings();

  // 2.1 Core Dispatch Constraints
  assertEqual(SETTINGS_DEFAULTS.appearance.mode, "notch", "Default appearance.mode is 'notch'");
  assertEqual(SETTINGS_DEFAULTS.appearance.opacity, 94, "Default appearance.opacity is 94");
  assertEqual(SETTINGS_DEFAULTS.appearance.accent_color, "#EB0028", "Default appearance.accent_color is '#EB0028'");
  assertEqual(SETTINGS_DEFAULTS.behavior.auto_hide_fullscreen, true, "Default behavior.auto_hide_fullscreen is true");
  assertEqual(SETTINGS_DEFAULTS.behavior.launch_at_startup, true, "Default behavior.launch_at_startup is true");

  // 2.2 Deep Check of all Oracle Sections
  // Appearance
  assertEqual(SETTINGS_DEFAULTS.appearance.use_album_accent, true, "Default appearance.use_album_accent is true");

  // Motion
  assertEqual(SETTINGS_DEFAULTS.motion.animation_speed, 1.0, "Default motion.animation_speed is 1.0");
  assertEqual(SETTINGS_DEFAULTS.motion.reduced_motion_override, "system", "Default motion.reduced_motion_override is 'system'");

  // Behavior
  assertEqual(SETTINGS_DEFAULTS.behavior.pause_other_sessions, false, "Default behavior.pause_other_sessions is false");

  // Timer
  assertEqual(SETTINGS_DEFAULTS.timer.last_custom_label, "", "Default timer.last_custom_label is empty string");
  assertEqual(SETTINGS_DEFAULTS.timer.last_custom_minutes, 25, "Default timer.last_custom_minutes is 25");

  // Layout visible_tabs
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.timer, true, "visible_tabs.timer is true");
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.media, true, "visible_tabs.media is true");
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.notifications, true, "visible_tabs.notifications is true");
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.settings, true, "visible_tabs.settings is true");
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.prism, true, "visible_tabs.prism is true");
  assertEqual(SETTINGS_DEFAULTS.layout.visible_tabs.productivity, true, "visible_tabs.productivity is true");

  // Layout idle_indicators
  assertEqual(SETTINGS_DEFAULTS.layout.idle_indicators.media, true, "idle_indicators.media is true");
  assertEqual(SETTINGS_DEFAULTS.layout.idle_indicators.battery, true, "idle_indicators.battery is true");
  assertEqual(SETTINGS_DEFAULTS.layout.idle_indicators.notifications, true, "idle_indicators.notifications is true");

  // 2.3 Verify Optional Extensions
  assertEqual(SETTINGS_DEFAULTS.appearance.sound_enabled, true, "appearance.sound_enabled default is true");
  assertEqual(SETTINGS_DEFAULTS.behavior.sound_on_morph, true, "behavior.sound_on_morph default is true");

  // 2.4 Deep Section Equivalence (ignoring optional sound extensions for strict oracle match)
  const strippedDefaults = JSON.parse(JSON.stringify(SETTINGS_DEFAULTS));
  delete strippedDefaults.appearance.sound_enabled;
  delete strippedDefaults.behavior.sound_on_morph;

  assertDeepEqual(
    strippedDefaults,
    oracleDefaults,
    "SETTINGS_DEFAULTS strictly matches getDefaultAppSettings() across all sections"
  );
}

// =============================================================================
// TEST SUITE 3: Partial Mutation Resilience & Immutability Stress
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 3: Partial Mutation Resilience & Immutability Stress");
console.log("-------------------------------------------------------------------------------");

{
  // Snapshot canonical defaults before any mutation attempts
  const canonicalSnapshot = JSON.stringify(SETTINGS_DEFAULTS);

  // 3.1 Deep Clone Mutation Isolation
  const clone = JSON.parse(canonicalSnapshot);
  clone.appearance.mode = "island";
  clone.appearance.opacity = 25;
  clone.appearance.accent_color = "#3B82F6";
  clone.behavior.auto_hide_fullscreen = false;
  clone.behavior.launch_at_startup = false;
  clone.layout.visible_tabs.settings = false;
  clone.layout.idle_indicators.battery = false;

  assertEqual(
    JSON.stringify(SETTINGS_DEFAULTS),
    canonicalSnapshot,
    "Direct mutation of clone does NOT mutate SETTINGS_DEFAULTS singleton"
  );

  // 3.2 1,000-cycle Randomized Mutation Fuzzing
  const randomModes = ["notch", "island", "pill", "unknown"];
  const randomColors = ["#10B981", "#8B5CF6", "#F59E0B", "#FFFFFF", "#000000"];

  let fuzzPassed = true;
  for (let i = 0; i < 1000; i++) {
    const fuzzed = JSON.parse(canonicalSnapshot);
    fuzzed.appearance.mode = randomModes[i % randomModes.length];
    fuzzed.appearance.opacity = Math.floor(Math.random() * 100);
    fuzzed.appearance.accent_color = randomColors[i % randomColors.length];
    fuzzed.behavior.auto_hide_fullscreen = Math.random() > 0.5;
    fuzzed.layout.visible_tabs.timer = Math.random() > 0.5;

    // Mutate with deepMerge
    const merged = deepMerge(SETTINGS_DEFAULTS, fuzzed);

    // Verify SETTINGS_DEFAULTS stayed untouched
    if (JSON.stringify(SETTINGS_DEFAULTS) !== canonicalSnapshot) {
      fuzzPassed = false;
      break;
    }

    // Verify merged result contains the mutated value
    if (
      merged.appearance.mode !== fuzzed.appearance.mode ||
      merged.appearance.opacity !== fuzzed.appearance.opacity ||
      merged.appearance.accent_color !== fuzzed.appearance.accent_color
    ) {
      fuzzPassed = false;
      break;
    }
  }

  assert(fuzzPassed, "1,000 randomized mutation & merge cycles maintained SETTINGS_DEFAULTS immutability");
}

// =============================================================================
// TEST SUITE 4: JSON Serialization, UTF-8 BOM & Corrupt Recovery
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 4: JSON Serialization, UTF-8 BOM & Corrupt Recovery");
console.log("-------------------------------------------------------------------------------");

{
  const storage = new MockSettingsStorage();

  // 4.1 Clean JSON Roundtrip
  const jsonStr = JSON.stringify(SETTINGS_DEFAULTS, null, 2);
  const parsed = JSON.parse(jsonStr);
  assertDeepEqual(parsed, SETTINGS_DEFAULTS, "SETTINGS_DEFAULTS serializes and deserializes losslessly");

  // 4.2 UTF-8 BOM Stripping & Parsing
  const customSettings = {
    appearance: { mode: "island", opacity: 75, accent_color: "#10B981" },
    behavior: { auto_hide_fullscreen: false },
  };
  storage.saveSettings("settings_test.json", customSettings, true); // true = include BOM

  const rawContent = storage.read("settings_test.json");
  assert(rawContent.startsWith(UTF8_BOM), "File written with UTF-8 BOM sequence \\uFEFF");

  const loadedWithBom = storage.loadSettings("settings_test.json");
  assertEqual(loadedWithBom.appearance.mode, "island", "BOM stripped: appearance.mode parsed correctly");
  assertEqual(loadedWithBom.appearance.opacity, 75, "BOM stripped: appearance.opacity parsed correctly");
  assertEqual(loadedWithBom.appearance.accent_color, "#10B981", "BOM stripped: accent_color parsed correctly");
  assertEqual(loadedWithBom.behavior.auto_hide_fullscreen, false, "BOM stripped: auto_hide_fullscreen parsed correctly");
  assertEqual(loadedWithBom.behavior.launch_at_startup, true, "BOM stripped: default launch_at_startup preserved");

  // 4.3 Corrupt JSON Recovery & Quarantine
  storage.writeAtomic("corrupt_test.json", "{ malformed_json: [1, 2, missing_close");
  const recovered = storage.loadSettings("corrupt_test.json");

  // Verify fallback to defaults
  assertEqual(recovered.appearance.mode, "notch", "Corrupt JSON falls back to default mode 'notch'");
  assertEqual(recovered.appearance.opacity, 94, "Corrupt JSON falls back to default opacity 94");
  assertEqual(recovered.behavior.auto_hide_fullscreen, true, "Corrupt JSON falls back to default auto_hide_fullscreen");

  // Verify corrupt file quarantined to .corrupt backup
  assert(
    storage.corruptBackups.has("corrupt_test.json.corrupt"),
    "Corrupted settings file quarantined as corrupt_test.json.corrupt"
  );
  assertEqual(
    storage.read("corrupt_test.json"),
    null,
    "Original corrupt file deleted from active storage"
  );

  // 4.4 Partial Missing Sections Recovery
  storage.writeAtomic("partial_test.json", JSON.stringify({ appearance: { opacity: 40 } }));
  const loadedPartial = storage.loadSettings("partial_test.json");
  assertEqual(loadedPartial.appearance.opacity, 40, "Partial field opacity: 40 parsed");
  assertEqual(loadedPartial.appearance.mode, "notch", "Missing appearance.mode populated from defaults");
  assertEqual(loadedPartial.motion.animation_speed, 1.0, "Missing motion section populated from defaults");
  assertEqual(loadedPartial.behavior.launch_at_startup, true, "Missing behavior section populated from defaults");
  assertEqual(loadedPartial.timer.last_custom_minutes, 25, "Missing timer section populated from defaults");
  assertEqual(loadedPartial.layout.visible_tabs.settings, true, "Missing layout section populated from defaults");

  // 4.5 Unknown Foreign Fields Tolerance
  const alienJson = JSON.stringify({
    appearance: { mode: "notch", alien_theme: "cyberpunk" },
    future_extension: { enabled: true, version: 99 },
  });
  storage.writeAtomic("alien_test.json", alienJson);
  const loadedAlien = storage.loadSettings("alien_test.json");
  assertEqual(loadedAlien.appearance.mode, "notch", "Known fields parsed cleanly despite unknown fields");
  assertEqual(loadedAlien.appearance.opacity, 94, "Defaults preserved for omitted fields");
}

// =============================================================================
// TEST SUITE 5: deepMerge Algorithmic Contract Stress Testing
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 5: deepMerge Algorithmic Contract Stress Testing");
console.log("-------------------------------------------------------------------------------");

{
  const base = SETTINGS_DEFAULTS;

  // 5.1 Appearance Partial Merges
  const p1 = deepMerge(base, { appearance: { opacity: 50 } });
  assertEqual(p1.appearance.opacity, 50, "deepMerge updates opacity to 50");
  assertEqual(p1.appearance.mode, "notch", "deepMerge preserves appearance.mode");
  assertEqual(p1.appearance.accent_color, "#EB0028", "deepMerge preserves appearance.accent_color");
  assertEqual(p1.appearance.use_album_accent, true, "deepMerge preserves appearance.use_album_accent");
  assertEqual(p1.behavior.auto_hide_fullscreen, true, "deepMerge preserves behavior section");

  const p2 = deepMerge(base, { appearance: { mode: "island", accent_color: "#3B82F6" } });
  assertEqual(p2.appearance.mode, "island", "deepMerge updates mode to 'island'");
  assertEqual(p2.appearance.accent_color, "#3B82F6", "deepMerge updates accent_color to '#3B82F6'");
  assertEqual(p2.appearance.opacity, 94, "deepMerge preserves opacity at 94");

  // 5.2 Behavior Partial Merges
  const p3 = deepMerge(base, { behavior: { auto_hide_fullscreen: false } });
  assertEqual(p3.behavior.auto_hide_fullscreen, false, "deepMerge sets auto_hide_fullscreen to false");
  assertEqual(p3.behavior.launch_at_startup, true, "deepMerge preserves launch_at_startup");
  assertEqual(p3.behavior.pause_other_sessions, false, "deepMerge preserves pause_other_sessions");

  // 5.3 Motion Partial Merges
  const p4 = deepMerge(base, { motion: { animation_speed: 1.8 } });
  assertEqual(p4.motion.animation_speed, 1.8, "deepMerge updates animation_speed to 1.8");
  assertEqual(p4.motion.reduced_motion_override, "system", "deepMerge preserves reduced_motion_override");

  // 5.4 Timer Partial Merges
  const p5 = deepMerge(base, { timer: { last_custom_label: "Pomodoro Focus", last_custom_minutes: 50 } });
  assertEqual(p5.timer.last_custom_label, "Pomodoro Focus", "deepMerge updates timer label");
  assertEqual(p5.timer.last_custom_minutes, 50, "deepMerge updates timer minutes");

  // 5.5 Layout Nested 3-Level Partial Merges
  // Update one tab in visible_tabs
  const p6 = deepMerge(base, { layout: { visible_tabs: { settings: false } } });
  assertEqual(p6.layout.visible_tabs.settings, false, "deepMerge updates visible_tabs.settings to false");
  assertEqual(p6.layout.visible_tabs.timer, true, "deepMerge preserves visible_tabs.timer");
  assertEqual(p6.layout.visible_tabs.media, true, "deepMerge preserves visible_tabs.media");
  assertEqual(p6.layout.visible_tabs.notifications, true, "deepMerge preserves visible_tabs.notifications");
  assertEqual(p6.layout.visible_tabs.prism, true, "deepMerge preserves visible_tabs.prism");
  assertEqual(p6.layout.visible_tabs.productivity, true, "deepMerge preserves visible_tabs.productivity");
  assertEqual(p6.layout.idle_indicators.media, true, "deepMerge preserves idle_indicators.media");
  assertEqual(p6.layout.idle_indicators.battery, true, "deepMerge preserves idle_indicators.battery");

  // Update one indicator in idle_indicators
  const p7 = deepMerge(base, { layout: { idle_indicators: { battery: false } } });
  assertEqual(p7.layout.idle_indicators.battery, false, "deepMerge updates idle_indicators.battery to false");
  assertEqual(p7.layout.idle_indicators.media, true, "deepMerge preserves idle_indicators.media");
  assertEqual(p7.layout.idle_indicators.notifications, true, "deepMerge preserves idle_indicators.notifications");
  assertEqual(p7.layout.visible_tabs.settings, true, "deepMerge preserves visible_tabs entirely");

  // 5.6 Multi-Section Concurrent Merge
  const multiPatch = {
    appearance: { mode: "island", opacity: 60 },
    behavior: { auto_hide_fullscreen: false, launch_at_startup: false },
    motion: { animation_speed: 0.5 },
    timer: { last_custom_minutes: 15 },
    layout: { visible_tabs: { prism: false } },
  };
  const p8 = deepMerge(base, multiPatch);
  assertEqual(p8.appearance.mode, "island", "Multi-section: appearance.mode updated");
  assertEqual(p8.appearance.opacity, 60, "Multi-section: appearance.opacity updated");
  assertEqual(p8.appearance.accent_color, "#EB0028", "Multi-section: appearance.accent_color untouched");
  assertEqual(p8.behavior.auto_hide_fullscreen, false, "Multi-section: auto_hide_fullscreen updated");
  assertEqual(p8.behavior.launch_at_startup, false, "Multi-section: launch_at_startup updated");
  assertEqual(p8.motion.animation_speed, 0.5, "Multi-section: motion.animation_speed updated");
  assertEqual(p8.timer.last_custom_minutes, 15, "Multi-section: timer.last_custom_minutes updated");
  assertEqual(p8.layout.visible_tabs.prism, false, "Multi-section: layout.visible_tabs.prism updated");
  assertEqual(p8.layout.visible_tabs.timer, true, "Multi-section: layout.visible_tabs.timer untouched");

  // 5.7 Boundary & Edge Cases
  const emptyMerged = deepMerge(base, {});
  assertDeepEqual(emptyMerged, base, "Empty patch returns identical structure");

  const undefinedPatch = deepMerge(base, {
    appearance: { opacity: undefined, mode: "pill" },
  });
  assertEqual(undefinedPatch.appearance.opacity, 94, "Undefined patch values do not overwrite base values");
  assertEqual(undefinedPatch.appearance.mode, "pill", "Defined patch values overwrite base values");

  // Non-object handling
  assertDeepEqual(deepMerge(null, { a: 1 }), { a: 1 }, "null base returns patch");
  assertDeepEqual(deepMerge({ a: 1 }, null), { a: 1 }, "null patch returns base");
  assertEqual(deepMerge(42, 99), 99, "primitive base and patch returns patch");

  // 5.8 2,500-Iteration Randomized Nested Fuzzing
  let deepMergeFuzzPassed = true;
  for (let i = 0; i < 2500; i++) {
    const randomOpacity = Math.floor(Math.random() * 100);
    const randomHide = Math.random() > 0.5;
    const randomTimerMinutes = 1 + Math.floor(Math.random() * 120);
    const randomSettingsTab = Math.random() > 0.5;

    const patch = {
      appearance: { opacity: randomOpacity },
      behavior: { auto_hide_fullscreen: randomHide },
      timer: { last_custom_minutes: randomTimerMinutes },
      layout: { visible_tabs: { settings: randomSettingsTab } },
    };

    const res = deepMerge(base, patch);

    if (
      res.appearance.opacity !== randomOpacity ||
      res.behavior.auto_hide_fullscreen !== randomHide ||
      res.timer.last_custom_minutes !== randomTimerMinutes ||
      res.layout.visible_tabs.settings !== randomSettingsTab ||
      // Invariant: unpatched keys must never change
      res.appearance.mode !== base.appearance.mode ||
      res.appearance.accent_color !== base.appearance.accent_color ||
      res.motion.animation_speed !== base.motion.animation_speed ||
      res.layout.visible_tabs.timer !== base.layout.visible_tabs.timer ||
      res.layout.idle_indicators.battery !== base.layout.idle_indicators.battery
    ) {
      deepMergeFuzzPassed = false;
      break;
    }
  }

  assert(deepMergeFuzzPassed, "2,500 random partial merges strictly preserved unpatched keys and updated patched keys");
}

// =============================================================================
// TEST SUITE 6: useSettings React Hook Lifecycle & Persistence Simulation
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 6: useSettings Hook Simulation, Debouncing & Rollback");
console.log("-------------------------------------------------------------------------------");

class MockClock {
  constructor() {
    this.currentTime = 0;
    this.nextId = 1;
    this.timers = new Map();
  }

  setTimeout(cb, delay = 0) {
    const id = this.nextId++;
    this.timers.set(id, { cb, triggerTime: this.currentTime + Math.max(0, delay) });
    return id;
  }

  clearTimeout(id) {
    if (id) this.timers.delete(id);
  }

  advanceBy(ms) {
    const target = this.currentTime + ms;
    while (true) {
      let earliestId = null;
      let earliestTime = Infinity;
      for (const [id, timer] of this.timers.entries()) {
        if (timer.triggerTime <= target && timer.triggerTime < earliestTime) {
          earliestTime = timer.triggerTime;
          earliestId = id;
        }
      }
      if (earliestId === null) {
        this.currentTime = target;
        break;
      }
      this.currentTime = earliestTime;
      const t = this.timers.get(earliestId);
      this.timers.delete(earliestId);
      if (t) t.cb();
    }
  }

  get pendingCount() {
    return this.timers.size;
  }
}

function createHookRunner(hookFn) {
  let hookIndex = 0;
  const stateSlots = [];
  const effectCleanups = new Map();
  const pendingEffects = [];
  let isMounted = true;

  const mockReact = {
    useState(initial) {
      const idx = hookIndex++;
      if (stateSlots[idx] === undefined) {
        stateSlots[idx] = typeof initial === "function" ? initial() : initial;
      }
      const setState = (next) => {
        if (!isMounted) return;
        stateSlots[idx] = typeof next === "function" ? next(stateSlots[idx]) : next;
      };
      return [stateSlots[idx], setState];
    },
    useRef(initial) {
      const idx = hookIndex++;
      if (stateSlots[idx] === undefined) {
        stateSlots[idx] = { current: initial };
      }
      return stateSlots[idx];
    },
    useCallback(fn, deps) {
      return mockReact.useMemo(() => fn, deps);
    },
    useMemo(fn, deps) {
      const idx = hookIndex++;
      const prev = stateSlots[idx];
      if (prev && deps && prev.deps.every((d, i) => Object.is(d, deps[i]))) {
        return prev.val;
      }
      const val = fn();
      stateSlots[idx] = { val, deps };
      return val;
    },
    useEffect(fn, deps) {
      const idx = hookIndex++;
      pendingEffects.push({ idx, fn, deps });
    },
  };

  function render() {
    if (!isMounted) throw new Error("Hook unmounted");
    hookIndex = 0;
    pendingEffects.length = 0;
    globalThis.__mockReact = mockReact;

    const result = hookFn();

    // Process pending effects
    for (const eff of pendingEffects) {
      const { idx, fn, deps } = eff;
      const prev = stateSlots[idx];
      const changed = !prev || !deps || !prev.deps.every((d, i) => Object.is(d, deps[i]));
      if (changed) {
        if (effectCleanups.has(idx)) {
          const cleanup = effectCleanups.get(idx);
          if (typeof cleanup === "function") cleanup();
        }
        const cleanup = fn();
        if (typeof cleanup === "function") effectCleanups.set(idx, cleanup);
        stateSlots[idx] = { deps };
      }
    }

    return result;
  }

  function unmount() {
    isMounted = false;
    for (const [, cleanup] of effectCleanups.entries()) {
      if (typeof cleanup === "function") cleanup();
    }
    effectCleanups.clear();
  }

  return { render, unmount };
}

await (async function testUseSettingsHook() {
  const clock = new MockClock();
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = clock.setTimeout.bind(clock);
  globalThis.clearTimeout = clock.clearTimeout.bind(clock);

  try {
    // 6.1 Initial Load from Disk / IPC
    const ipcLogs = [];
    mockedTauriInvoke = async (cmd, args) => {
      ipcLogs.push({ cmd, args });
      if (cmd === "load_settings") {
        return { appearance: { mode: "island", opacity: 88 } };
      }
      if (cmd === "save_settings") {
        return true;
      }
      return null;
    };

    const runner = createHookRunner(() => useSettings());
    let hook = runner.render();

    // Initial state is default before effect runs
    assertEqual(hook.settings.appearance.mode, "notch", "Initial synchronous state is 'notch'");

    // Allow load effect to resolve
    await new Promise((r) => origSetTimeout(r, 5));
    hook = runner.render();

    assertEqual(hook.isLoaded, true, "useSettings isLoaded flag set to true after load");
    assertEqual(hook.settings.appearance.mode, "island", "Loaded state merged appearance.mode = 'island'");
    assertEqual(hook.settings.appearance.opacity, 88, "Loaded state merged appearance.opacity = 88");
    assertEqual(hook.settings.behavior.auto_hide_fullscreen, true, "Unspecified fields merged from defaults");

    // 6.2 Synchronous updateSettings (debounceMs = 0)
    ipcLogs.length = 0;
    await hook.updateSettings({ behavior: { auto_hide_fullscreen: false } }, 0);
    hook = runner.render();

    assertEqual(hook.settings.behavior.auto_hide_fullscreen, false, "updateSettings optimistically updated state");
    assertEqual(ipcLogs.length, 1, "Immediate save_settings IPC dispatched");
    assertEqual(ipcLogs[0].cmd, "save_settings", "Dispatched command is save_settings");
    assertEqual(ipcLogs[0].args.settings.behavior.auto_hide_fullscreen, false, "Saved payload contains updated setting");

    // 6.3 Debounced updateSettings (debounceMs = 150)
    ipcLogs.length = 0;
    // Simulate 10 rapid slider movements
    for (let i = 1; i <= 10; i++) {
      hook.updateSettings({ appearance: { opacity: 50 + i } }, 150);
      clock.advanceBy(10);
      hook = runner.render();
      assertEqual(hook.settings.appearance.opacity, 50 + i, `Optimistic opacity update step ${i}`);
    }

    // At t=100ms (10 * 10ms), timer has not fired yet (debounce resets every time)
    assertEqual(ipcLogs.length, 0, "No save_settings IPC calls during rapid debounced burst");

    // Advance 150ms after the last call
    clock.advanceBy(150);
    await new Promise((r) => origSetTimeout(r, 5));

    assertEqual(ipcLogs.length, 1, "Exactly one debounced save_settings IPC call fired after cooldown");
    assertEqual(ipcLogs[0].args.settings.appearance.opacity, 60, "Final debounced save persisted last value (60)");

    // 6.4 resetSettings Invariant
    ipcLogs.length = 0;
    await hook.resetSettings();
    hook = runner.render();

    assertEqual(hook.settings.appearance.mode, "notch", "resetSettings restored mode to 'notch'");
    assertEqual(hook.settings.appearance.opacity, 94, "resetSettings restored opacity to 94");
    assertEqual(hook.settings.behavior.auto_hide_fullscreen, true, "resetSettings restored auto_hide_fullscreen to true");
    assertEqual(hook.settings.behavior.launch_at_startup, true, "resetSettings restored launch_at_startup to true");
    assertEqual(ipcLogs.length, 1, "resetSettings persisted default state via save_settings IPC");
    assertEqual(ipcLogs[0].args.settings.appearance.mode, "notch", "Persisted payload matches SETTINGS_DEFAULTS");

    // 6.5 Failure Rollback Invariant
    let rejected = false;
    mockedTauriInvoke = async (cmd) => {
      if (cmd === "save_settings") {
        throw new Error("Disk full: Simulated filesystem write failure");
      }
    };

    const origConsoleWarn = console.warn;
    console.warn = () => {};
    try {
      await hook.updateSettings({ appearance: { mode: "island" } }, 0);
    } catch (err) {
      rejected = true;
    } finally {
      console.warn = origConsoleWarn;
    }

    hook = runner.render();
    assert(rejected, "save_settings failure throws error to caller");
    assertEqual(hook.settings.appearance.mode, "notch", "State rolled back to previous state ('notch') upon write failure");

    runner.unmount();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
})();

// =============================================================================
// TEST SUITE 7: Cross-Framework Build & E2E Verification
// =============================================================================
console.log("\n-------------------------------------------------------------------------------");
console.log("TEST SUITE 7: Build & End-to-End Suite Verification Summary");
console.log("-------------------------------------------------------------------------------");

{
  // Check build artifacts exist or build cleanly
  const distHtml = path.join(projectRoot, "dist/index.html");
  assert(fs.existsSync(distHtml), "Production build output dist/index.html exists");

  const distAssets = path.join(projectRoot, "dist/assets");
  assert(fs.existsSync(distAssets), "Production build assets folder dist/assets exists");
}

// =============================================================================
// Final Summary & Verdict
// =============================================================================
console.log("\n===============================================================================");
console.log("                               TEST RUN SUMMARY                                ");
console.log("===============================================================================");
console.log(`Total Assertions Run : ${totalAssertions}`);
console.log(`Passed Assertions    : ${passedAssertions}`);
console.log(`Failed Assertions    : ${failedAssertions}`);

if (failedAssertions > 0) {
  console.log("\nFAILURES DETECTED:");
  failureList.forEach((f, idx) => console.log(`  ${idx + 1}. ${f}`));
  console.log("\n>>> VERDICT: REQUEST_CHANGES");
  process.exit(1);
} else {
  console.log("\n>>> VERDICT: APPROVE (All empirical & algorithmic contracts verified 100%)");
  process.exit(0);
}
