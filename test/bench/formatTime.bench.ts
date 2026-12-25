import { test } from "vitest";
import { formatTime } from "../../src/components/Pill/modules/MediaModule";

// Performance benchmarks, run with `npm run bench` (vitest bench).
// Real-time assertions are intentionally kept OUT of the unit test suite:
// wall-clock timings are inherently flaky on shared/CI runners. This bench
// replaces the former "10 000 iterations in under 50ms" unit assertion with
// a proper benchmark that reports throughput instead of pass/fail on timing.
// Vitest 5 API: `bench(...)` registers, `.run()` executes the benchmark.

test("formatTime throughput", async ({ bench }) => {
  await bench("10 000 iterations of formatTime", () => {
    for (let i = 0; i < 10000; i++) {
      formatTime(i * 1000);
    }
  }).run();

  await bench("formatTime on hour-boundary values", () => {
    for (let i = 0; i < 10000; i++) {
      formatTime(3_600_000 + i);
    }
  }).run();
});
