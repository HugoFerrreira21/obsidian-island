import { describe, it, expect } from "vitest";
import {
  cancelDesktopExpedition,
  createInitialDesktopSimState,
  EXPEDITION_MAX_MS,
  EXPEDITION_MIN_MS,
  PET_OVERLAY_SIZE,
  pickOuterExpeditionEdge,
  resolveFullscreenAvoidance,
  startDesktopExpedition,
  stepDesktopPetPhysics,
  type DesktopMonitorRect,
  type WindowLedge,
} from "../../src/lib/pet/desktopPhysics";

function makeDualMonitors(): DesktopMonitorRect[] {
  return [
    {
      index: 0,
      name: "LEFT",
      x: -1920,
      y: 0,
      width: 1920,
      height: 1080,
      workLeft: -1920,
      workTop: 0,
      workRight: 0,
      workBottom: 1040,
      scaleFactor: 1,
      isPrimary: false,
      neighborLeft: null,
      neighborRight: 1,
      neighborTop: null,
      neighborBottom: null,
      isOuterLeft: true,
      isOuterRight: false,
      isOuterTop: true,
    },
    {
      index: 1,
      name: "RIGHT",
      x: 0,
      y: 0,
      width: 2560,
      height: 1440,
      workLeft: 0,
      workTop: 0,
      workRight: 2560,
      workBottom: 1400,
      scaleFactor: 2, // logical 1280 x 700
      isPrimary: true,
      neighborLeft: 0,
      neighborRight: null,
      neighborTop: null,
      neighborBottom: null,
      isOuterLeft: false,
      isOuterRight: true,
      isOuterTop: true,
    },
  ];
}

describe("Sakura Multi-Monitor Desktop Pet Physics", () => {
  it("flies winged species freely and keeps grounded species on floor or window ledges", () => {
    const mons = makeDualMonitors();
    const dragon = createInitialDesktopSimState("dragon", mons, 1);
    const dog = createInitialDesktopSimState("dog", mons, 1);

    expect(dragon.grounded).toBe(false);
    expect(dragon.mood).toBe("flying");
    expect(dragon.y).toBeLessThan(700 - PET_OVERLAY_SIZE);

    expect(dog.grounded).toBe(true);
    expect(dog.y).toBe(700 - PET_OVERLAY_SIZE);
  });

  it("hops smoothly across shared seams between mixed-DPI monitors without dead zones", () => {
    const mons = makeDualMonitors();
    let cat = createInitialDesktopSimState("cat", mons, 1);
    // Push cat across left shared seam of monitor 1 into monitor 0
    cat = {
      ...cat,
      x: -PET_OVERLAY_SIZE * 0.6,
      targetX: -200,
      aiTimerMs: 5000,
    };

    const { nextState, monitorHopTo } = stepDesktopPetPhysics(cat, 0.016, mons, [], 1000);
    expect(monitorHopTo).toBe(0);
    expect(nextState.monitorIndex).toBe(0);
    expect(nextState.y).toBe(1040 - PET_OVERLAY_SIZE); // cleanly snapped to monitor 0's floor!
  });

  it("lets agile grounded animals jump onto reachable application window ledges", () => {
    const mons = makeDualMonitors();
    const ledges: WindowLedge[] = [
      { left: 200, right: 700, top: 450, title: "VS Code" }, // height delta ~250px, reachable by cat (430px)
    ];
    let cat = createInitialDesktopSimState("cat", mons, 1);
    cat = { ...cat, aiTimerMs: 0, x: 400 };

    const { nextState, jumped } = stepDesktopPetPhysics(
      cat,
      0.016,
      mons,
      ledges,
      1000,
      () => 0.1 // triggers jump branch (< 0.42)
    );
    expect(jumped).toBe(true);
    expect(nextState.vy).toBeLessThan(0);
    expect(nextState.mood).toBe("jumping");
  });

  it("runs short bounded expeditions (8-15s) via outer edges and supports instant recall", () => {
    const mons = makeDualMonitors();
    // Monitor 0's right edge is an interior seam -> outer edge must be left (not right)
    expect(pickOuterExpeditionEdge(mons[0], false, () => 0)).toBe("left");

    // Non-explorer Rabbit cannot start off-screen expedition
    const rabbit = createInitialDesktopSimState("rabbit", mons, 0);
    expect(startDesktopExpedition(rabbit, mons, 10_000).expedition).toBeNull();

    // Explorer Dog starts bounded expedition (8-15s)
    const dog = createInitialDesktopSimState("dog", mons, 0);
    const started = startDesktopExpedition(dog, mons, 10_000, () => 0.5);
    expect(started.expedition?.active).toBe(true);
    const dur = started.expedition!.endsAtMs - started.expedition!.startedAtMs;
    expect(dur).toBeGreaterThanOrEqual(EXPEDITION_MIN_MS);
    expect(dur).toBeLessThanOrEqual(EXPEDITION_MAX_MS);
    expect(started.expedition!.edge).toBe("left");

    // Instant recall restores full control immediately
    const recalled = cancelDesktopExpedition(started, mons);
    expect(recalled.expedition).toBeNull();
    expect(recalled.expeditionPhase).toBe("none");
    expect(recalled.x).toBeGreaterThanOrEqual(24);

    // Completing expedition returns a species-themed item
    const away = { ...started, expeditionPhase: "away" as const };
    const done = stepDesktopPetPhysics(away, 0.016, mons, [], started.expedition!.endsAtMs + 50, () => 0);
    expect(done.foundItem).not.toBeNull();
    expect(done.foundItem?.species_origin).toBe("dog");
    expect(done.nextState.expeditionPhase).toBe("returning");
  });

  it("avoids fullscreen monitors by hopping to a free screen or hiding when all are fullscreen", () => {
    const mons = makeDualMonitors();
    const owl = createInitialDesktopSimState("owl", mons, 1);

    // Monitor 1 fullscreen, monitor 0 free -> hop to monitor 0!
    const hop = resolveFullscreenAvoidance(owl, mons, [1]);
    expect(hop.monitorHopTo).toBe(0);
    expect(hop.nextState.monitorIndex).toBe(0);
    expect(hop.nextState.hiddenByFullscreen).toBe(false);

    // Both monitors fullscreen -> hide cleanly
    const hidden = resolveFullscreenAvoidance(hop.nextState, mons, [0, 1]);
    expect(hidden.nextState.hiddenByFullscreen).toBe(true);

    // Fullscreen ends -> becomes visible again
    const shown = resolveFullscreenAvoidance(hidden.nextState, mons, []);
    expect(shown.nextState.hiddenByFullscreen).toBe(false);
  });
});
