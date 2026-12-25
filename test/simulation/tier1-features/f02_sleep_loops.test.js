// test/simulation/tier1-features/f02_sleep_loops.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F02");

describe("Feature 02: Elimination of Sleep Loops", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F02-01: Media query execution completes without thread sleep delays (< 15ms)", async () => {
    const start = performance.now();
    await ipc.invoke("get_media_session");
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(15);
  });

  it("T1-F02-02: Concurrent media calls resolve independently without blocking", async () => {
    const start = performance.now();
    const promises = [
      ipc.invoke("get_media_session"),
      ipc.invoke("media_play_pause"),
      ipc.invoke("get_system_volume"),
      ipc.invoke("get_scale_factor"),
    ];
    await Promise.all(promises);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(30);
  });

  it("T1-F02-03: Media seek pipeline returns immediately without busy waiting", async () => {
    const start = performance.now();
    await ipc.invoke("seek_media", { positionMs: 50000 });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(10);
    expect(ipc.mediaSession.positionMs).toBe(50000);
  });

  it("T1-F02-04: Volume and mute queries execute without spin locks", async () => {
    const start = performance.now();
    for (let i = 0; i < 10; i++) {
      await ipc.invoke("get_system_volume");
    }
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(25);
  });

  it("T1-F02-05: Non-blocking contract guarantees sub-millisecond dispatch loop", async () => {
    const iterations = 50;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
      await ipc.invoke("get_scale_factor");
    }
    const avgMs = (performance.now() - start) / iterations;
    expect(avgMs).toBeLessThan(1.0);
  });
});
