import type {
  DesktopExpeditionState,
  InventoryItem,
  PetMood,
  PetSpeciesId,
} from "../../types/pet";
import { pickExpeditionItem } from "./inventory";
import { getSpeciesDef } from "./speciesCatalog";

export interface DesktopMonitorRect {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  workLeft: number;
  workTop: number;
  workRight: number;
  workBottom: number;
  scaleFactor: number;
  isPrimary: boolean;
  neighborLeft: number | null;
  neighborRight: number | null;
  neighborTop: number | null;
  neighborBottom: number | null;
  isOuterLeft: boolean;
  isOuterRight: boolean;
  isOuterTop: boolean;
}

export interface WindowLedge {
  left: number;
  right: number;
  top: number;
  title: string;
}

export interface ThrownDesktopToy {
  item: InventoryItem;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttlMs: number;
}

export interface DesktopPetSimState {
  species: PetSpeciesId;
  monitorIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: "left" | "right";
  mood: PetMood;
  grounded: boolean;
  perchedLedgeTop: number | null;
  targetX: number;
  targetY: number;
  aiTimerMs: number;
  phaseRad: number;
  isDragging: boolean;
  hiddenByFullscreen: boolean;
  expedition: DesktopExpeditionState | null;
  expeditionPhase: "none" | "exiting" | "away" | "returning";
  carriedItem: InventoryItem | null;
  nextAutoExpeditionMs: number;
  thrownToy: ThrownDesktopToy | null;
}

export interface DesktopStepOutput {
  nextState: DesktopPetSimState;
  monitorHopTo: number | null;
  foundItem: InventoryItem | null;
  jumped: boolean;
  caughtToy: boolean;
}

export const PET_OVERLAY_SIZE = 92;
export const EXPEDITION_MIN_MS = 8_000;
export const EXPEDITION_MAX_MS = 15_000;
const GRAVITY_PX_S2 = 980;

export function getMonitorLogicalWorkSize(mon: DesktopMonitorRect): {
  width: number;
  height: number;
} {
  const sf = Number.isFinite(mon.scaleFactor) && mon.scaleFactor > 0 ? mon.scaleFactor : 1;
  return {
    width: Math.max(320, Math.round((mon.workRight - mon.workLeft) / sf)),
    height: Math.max(240, Math.round((mon.workBottom - mon.workTop) / sf)),
  };
}

export function createInitialDesktopSimState(
  species: PetSpeciesId,
  monitors: DesktopMonitorRect[],
  initialMonitorIndex = 0
): DesktopPetSimState {
  const monIdx = monitors[initialMonitorIndex] ? initialMonitorIndex : 0;
  const mon = monitors[monIdx];
  const { width, height } = mon
    ? getMonitorLogicalWorkSize(mon)
    : { width: 1280, height: 720 };
  const def = getSpeciesDef(species);
  const floorY = height - PET_OVERLAY_SIZE;

  return {
    species,
    monitorIndex: monIdx,
    x: Math.round(width * 0.45),
    y: def.canFly ? Math.round(height * 0.32) : floorY,
    vx: def.walkSpeed * 0.7,
    vy: 0,
    facing: "right",
    mood: def.canFly ? "flying" : "idle",
    grounded: !def.canFly,
    perchedLedgeTop: null,
    targetX: Math.round(width * 0.65),
    targetY: def.canFly ? Math.round(height * 0.28) : floorY,
    aiTimerMs: 2400,
    phaseRad: 0,
    isDragging: false,
    hiddenByFullscreen: false,
    expedition: null,
    expeditionPhase: "none",
    carriedItem: null,
    nextAutoExpeditionMs: 32_000,
    thrownToy: null,
  };
}

/**
 * Chooses an outermost virtual-desktop edge on the given monitor so short
 * expeditions always leave off-screen rather than crossing an interior seam.
 */
export function pickOuterExpeditionEdge(
  mon: DesktopMonitorRect,
  canFly: boolean,
  rng: () => number = Math.random
): "left" | "right" | "top" | null {
  const candidates: Array<"left" | "right" | "top"> = [];
  if (mon.isOuterLeft) candidates.push("left");
  if (mon.isOuterRight) candidates.push("right");
  if (canFly && mon.isOuterTop) candidates.push("top");
  if (candidates.length === 0) {
    // Middle monitor in a 3-monitor horizontal row: top outer edge is still free.
    if (mon.isOuterTop) return "top";
    return null;
  }
  return candidates[Math.floor(rng() * candidates.length) % candidates.length];
}

export function startDesktopExpedition(
  state: DesktopPetSimState,
  monitors: DesktopMonitorRect[],
  nowMs: number = Date.now(),
  rng: () => number = Math.random
): DesktopPetSimState {
  const def = getSpeciesDef(state.species);
  if (!def.canExplore || state.expeditionPhase !== "none") {
    return state;
  }
  const mon = monitors[state.monitorIndex];
  if (!mon) return state;

  const edge = pickOuterExpeditionEdge(mon, def.canFly, rng) ?? "right";
  const durationMs =
    EXPEDITION_MIN_MS + Math.round(rng() * (EXPEDITION_MAX_MS - EXPEDITION_MIN_MS));

  return {
    ...state,
    expeditionPhase: "exiting",
    mood: "exploring",
    carriedItem: null,
    expedition: {
      active: true,
      startedAtMs: nowMs,
      endsAtMs: nowMs + durationMs,
      edge,
    },
  };
}

/**
 * Immediately recalls the pet back onto the visible monitor area, guaranteeing
 * the user never loses control during an expedition.
 */
export function cancelDesktopExpedition(
  state: DesktopPetSimState,
  monitors: DesktopMonitorRect[]
): DesktopPetSimState {
  const mon = monitors[state.monitorIndex];
  const { width, height } = mon
    ? getMonitorLogicalWorkSize(mon)
    : { width: 1280, height: 720 };
  const def = getSpeciesDef(state.species);
  const floorY = height - PET_OVERLAY_SIZE;

  return {
    ...state,
    x: Math.max(24, Math.min(width - PET_OVERLAY_SIZE - 24, state.x)),
    y: def.canFly
      ? Math.max(40, Math.min(floorY - 40, state.y))
      : floorY,
    vx: 0,
    vy: 0,
    grounded: !def.canFly,
    mood: def.canFly ? "flying" : "happy",
    expedition: null,
    expeditionPhase: "none",
    nextAutoExpeditionMs: 40_000,
  };
}

/**
 * Evaluates per-monitor fullscreen avoidance: if the current monitor has a
 * fullscreen app/game, hops to a free monitor when available; otherwise hides
 * cleanly until a monitor becomes free.
 */
export function resolveFullscreenAvoidance(
  state: DesktopPetSimState,
  monitors: DesktopMonitorRect[],
  fullscreenMonitorIndices: number[]
): { nextState: DesktopPetSimState; monitorHopTo: number | null } {
  if (monitors.length === 0) {
    return { nextState: state, monitorHopTo: null };
  }
  const fsSet = new Set(fullscreenMonitorIndices);
  const currentIsFullscreen = fsSet.has(state.monitorIndex);

  if (!currentIsFullscreen) {
    if (state.hiddenByFullscreen) {
      return {
        nextState: { ...state, hiddenByFullscreen: false },
        monitorHopTo: null,
      };
    }
    return { nextState: state, monitorHopTo: null };
  }

  const freeMonitor = monitors.find((m) => !fsSet.has(m.index));
  if (freeMonitor) {
    const { width, height } = getMonitorLogicalWorkSize(freeMonitor);
    const def = getSpeciesDef(state.species);
    return {
      nextState: {
        ...state,
        monitorIndex: freeMonitor.index,
        hiddenByFullscreen: false,
        x: Math.round(width * 0.5 - PET_OVERLAY_SIZE / 2),
        y: def.canFly ? Math.round(height * 0.3) : height - PET_OVERLAY_SIZE,
        vx: def.walkSpeed * 0.6,
        vy: 0,
        perchedLedgeTop: null,
      },
      monitorHopTo: freeMonitor.index,
    };
  }

  return {
    nextState: { ...state, hiddenByFullscreen: true },
    monitorHopTo: null,
  };
}

/**
 * Projects a pet's vertical position from source monitor to destination
 * monitor across a shared edge, clamping safely inside the destination work
 * area so uneven monitor heights never drop the pet into a dead zone.
 */
export function projectYAcrossMonitors(
  sourceY: number,
  sourceMon: DesktopMonitorRect,
  destMon: DesktopMonitorRect,
  canFly: boolean
): number {
  const destSize = getMonitorLogicalWorkSize(destMon);
  const destFloor = destSize.height - PET_OVERLAY_SIZE;
  if (!canFly) {
    return destFloor;
  }
  const srcSf = sourceMon.scaleFactor > 0 ? sourceMon.scaleFactor : 1;
  const dstSf = destMon.scaleFactor > 0 ? destMon.scaleFactor : 1;
  const physicalY = sourceMon.workTop + sourceY * srcSf;
  const projectedLogicalY = (physicalY - destMon.workTop) / dstSf;
  return Math.max(16, Math.min(destFloor - 12, projectedLogicalY));
}

export function stepDesktopPetPhysics(
  state: DesktopPetSimState,
  dtSec: number,
  monitors: DesktopMonitorRect[],
  ledges: WindowLedge[],
  nowMs: number = Date.now(),
  rng: () => number = Math.random
): DesktopStepOutput {
  const dt = Math.max(0.001, Math.min(0.05, dtSec));
  const mon = monitors[state.monitorIndex];
  if (!mon || state.hiddenByFullscreen) {
    return {
      nextState: state,
      monitorHopTo: null,
      foundItem: null,
      jumped: false,
      caughtToy: false,
    };
  }

  const def = getSpeciesDef(state.species);
  const { width, height } = getMonitorLogicalWorkSize(mon);
  const floorY = height - PET_OVERLAY_SIZE;

  let next: DesktopPetSimState = {
    ...state,
    phaseRad: state.phaseRad + dt * 3.4,
  };
  let monitorHopTo: number | null = null;
  let foundItem: InventoryItem | null = null;
  let jumped = false;
  let caughtToy = false;

  // Update thrown desktop toy physics if present
  if (next.thrownToy) {
    let toy = { ...next.thrownToy, ttlMs: next.thrownToy.ttlMs - dt * 1000 };
    toy.vy += GRAVITY_PX_S2 * 0.72 * dt;
    toy.x += toy.vx * dt;
    toy.y += toy.vy * dt;
    if (toy.y >= height - 34) {
      toy.y = height - 34;
      toy.vy = -Math.abs(toy.vy) * 0.45;
      toy.vx *= 0.84;
    }
    if (toy.x < 12) {
      toy.x = 12;
      toy.vx = Math.abs(toy.vx) * 0.7;
    } else if (toy.x > width - 36) {
      toy.x = width - 36;
      toy.vx = -Math.abs(toy.vx) * 0.7;
    }

    const dist = Math.hypot(
      next.x + PET_OVERLAY_SIZE * 0.5 - toy.x,
      next.y + PET_OVERLAY_SIZE * 0.5 - toy.y
    );
    if (dist < 56 || toy.ttlMs <= 0) {
      if (dist < 56) {
        caughtToy = true;
        next.mood = "happy";
      }
      next.thrownToy = null;
    } else {
      next.thrownToy = toy;
      next.targetX = toy.x - PET_OVERLAY_SIZE * 0.5;
      next.targetY = def.canFly ? Math.max(20, toy.y - 30) : floorY;
      next.mood = "playing";
    }
  }

  if (next.isDragging) {
    return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
  }

  // 1. Short controlled expedition state machine (8-15s max)
  if (next.expedition && next.expedition.active) {
    const edge = next.expedition.edge;
    const speed = def.walkSpeed * 1.45;
    if (next.expeditionPhase === "exiting") {
      if (edge === "left") {
        next.x -= speed * dt;
        next.facing = "left";
        if (next.x <= -PET_OVERLAY_SIZE - 8) {
          next.expeditionPhase = "away";
        }
      } else if (edge === "right") {
        next.x += speed * dt;
        next.facing = "right";
        if (next.x >= width + 8) {
          next.expeditionPhase = "away";
        }
      } else {
        next.y -= speed * dt;
        if (next.y <= -PET_OVERLAY_SIZE - 8) {
          next.expeditionPhase = "away";
        }
      }
      if (nowMs >= next.expedition.endsAtMs) {
        next.expeditionPhase = "returning";
        const item = pickExpeditionItem(next.species, rng, nowMs);
        next.carriedItem = item;
        foundItem = item;
      }
      return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
    }

    if (next.expeditionPhase === "away") {
      if (nowMs >= next.expedition.endsAtMs) {
        next.expeditionPhase = "returning";
        const item = pickExpeditionItem(next.species, rng, nowMs);
        next.carriedItem = item;
        foundItem = item;
      }
      return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
    }

    if (next.expeditionPhase === "returning") {
      const targetReturnX =
        edge === "left" ? 48 : edge === "right" ? width - PET_OVERLAY_SIZE - 48 : width * 0.5;
      const targetReturnY = def.canFly ? Math.min(height * 0.35, floorY - 40) : floorY;

      if (edge === "left") {
        next.x = Math.min(targetReturnX, next.x + speed * dt);
        next.facing = "right";
      } else if (edge === "right") {
        next.x = Math.max(targetReturnX, next.x - speed * dt);
        next.facing = "left";
      } else {
        next.y = Math.min(targetReturnY, next.y + speed * dt);
      }

      const arrived =
        (edge === "left" && next.x >= targetReturnX - 1) ||
        (edge === "right" && next.x <= targetReturnX + 1) ||
        (edge === "top" && next.y >= targetReturnY - 1);
      if (arrived) {
        next.expedition = null;
        next.expeditionPhase = "none";
        next.mood = "happy";
        next.nextAutoExpeditionMs = 35_000 + Math.round(rng() * 25_000);
      }
      return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
    }
  }

  // Occasional automatic short expedition for explorer species
  if (def.canExplore && !next.thrownToy) {
    next.nextAutoExpeditionMs -= dt * 1000;
    if (next.nextAutoExpeditionMs <= 0) {
      if (pickOuterExpeditionEdge(mon, def.canFly, rng)) {
        next = startDesktopExpedition(next, monitors, nowMs, rng);
        return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
      }
      next.nextAutoExpeditionMs = 15_000;
    }
  }

  // 2. Normal Roaming AI (Winged Free Flight vs Grounded Walking + Window Ledge Jumping)
  next.aiTimerMs -= dt * 1000;
  if (next.aiTimerMs <= 0 && !next.thrownToy) {
    next.aiTimerMs = 2400 + Math.round(rng() * 3200);
    if (def.canFly) {
      // Allow winged pets to intentionally aim past shared seams into neighbor monitors
      const wantCrossLeft = mon.neighborLeft !== null && rng() < 0.24;
      const wantCrossRight = mon.neighborRight !== null && rng() < 0.24;
      if (wantCrossLeft) {
        next.targetX = -PET_OVERLAY_SIZE;
      } else if (wantCrossRight) {
        next.targetX = width + PET_OVERLAY_SIZE;
      } else if (ledges.length > 0 && rng() < 0.35) {
        const ledge = ledges[Math.floor(rng() * ledges.length)];
        next.targetX = Math.max(
          ledge.left,
          Math.min(ledge.right - PET_OVERLAY_SIZE, (ledge.left + ledge.right) / 2 - PET_OVERLAY_SIZE / 2)
        );
        next.targetY = Math.max(16, ledge.top - PET_OVERLAY_SIZE + 8);
      } else {
        next.targetX = 24 + rng() * Math.max(40, width - PET_OVERLAY_SIZE - 48);
        next.targetY = 24 + rng() * Math.max(40, height - PET_OVERLAY_SIZE - 80);
      }
      next.mood = "flying";
    } else {
      // Grounded animal: roam bottom or jump onto a reachable application window ledge!
      const reachableLedges = ledges.filter((l) => {
        const standY = l.top - PET_OVERLAY_SIZE + 8;
        const heightDelta = next.y - standY;
        return heightDelta > 20 && heightDelta <= def.jumpPower && l.right - l.left >= 70;
      });

      if (next.grounded && reachableLedges.length > 0 && rng() < 0.42) {
        const chosen = reachableLedges[Math.floor(rng() * reachableLedges.length)];
        const standY = chosen.top - PET_OVERLAY_SIZE + 8;
        const heightDelta = Math.max(40, next.y - standY);
        // Physics jump velocity to clear the window ledge cleanly: v = sqrt(2 * g * h)
        next.vy = -Math.sqrt(2 * GRAVITY_PX_S2 * (heightDelta + 28));
        next.grounded = false;
        next.perchedLedgeTop = null;
        next.targetX = Math.max(
          chosen.left + 8,
          Math.min(chosen.right - PET_OVERLAY_SIZE - 8, (chosen.left + chosen.right) / 2 - PET_OVERLAY_SIZE / 2)
        );
        next.mood = "jumping";
        jumped = true;
      } else if (next.perchedLedgeTop !== null && rng() < 0.45) {
        // Hop gently off the window back toward the bottom
        next.perchedLedgeTop = null;
        next.grounded = false;
        next.vy = -140;
        next.mood = "jumping";
      } else {
        const wantCrossLeft = mon.neighborLeft !== null && rng() < 0.25;
        const wantCrossRight = mon.neighborRight !== null && rng() < 0.25;
        if (wantCrossLeft) {
          next.targetX = -PET_OVERLAY_SIZE;
        } else if (wantCrossRight) {
          next.targetX = width + PET_OVERLAY_SIZE;
        } else {
          next.targetX = 24 + rng() * Math.max(40, width - PET_OVERLAY_SIZE - 48);
        }
        next.mood = "idle";
      }
    }
  }

  // 3. Integrate Position
  if (def.canFly) {
    const dx = next.targetX - next.x;
    const dy = next.targetY - next.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 6) {
      const speed = def.walkSpeed;
      next.vx = (dx / dist) * speed;
      next.vy = (dy / dist) * speed + Math.sin(next.phaseRad) * 18;
      next.x += next.vx * dt;
      next.y += next.vy * dt;
      next.facing = next.vx < -4 ? "left" : next.vx > 4 ? "right" : next.facing;
    } else {
      next.vx = 0;
      next.vy = Math.sin(next.phaseRad) * 10;
      next.y += next.vy * dt;
    }
    next.y = Math.max(10, Math.min(floorY, next.y));
  } else {
    const dx = next.targetX - next.x;
    if (Math.abs(dx) > 6) {
      const dir = Math.sign(dx);
      next.vx = dir * def.walkSpeed;
      next.facing = dir < 0 ? "left" : "right";
      next.x += next.vx * dt;
    } else {
      next.vx = 0;
    }

    const prevBottom = next.y + PET_OVERLAY_SIZE;
    if (!next.grounded) {
      next.vy += GRAVITY_PX_S2 * dt;
      next.y += next.vy * dt;
    } else if (next.perchedLedgeTop !== null) {
      // Check if we walked past the edge of the window we were perched on
      const centerX = next.x + PET_OVERLAY_SIZE * 0.5;
      const stillSupported = ledges.some(
        (l) =>
          Math.abs(l.top - next.perchedLedgeTop!) < 14 &&
          centerX >= l.left + 8 &&
          centerX <= l.right - 8
      );
      if (!stillSupported) {
        next.grounded = false;
        next.perchedLedgeTop = null;
      }
    }

    // Landing on a window ledge while falling downward
    if (!next.grounded && next.vy >= 0) {
      const nextBottom = next.y + PET_OVERLAY_SIZE;
      const centerX = next.x + PET_OVERLAY_SIZE * 0.5;
      for (const ledge of ledges) {
        const standLine = ledge.top + 8;
        if (
          centerX >= ledge.left + 10 &&
          centerX <= ledge.right - 10 &&
          prevBottom <= standLine + 8 &&
          nextBottom >= standLine
        ) {
          next.y = standLine - PET_OVERLAY_SIZE;
          next.vy = 0;
          next.grounded = true;
          next.perchedLedgeTop = ledge.top;
          next.mood = "idle";
          break;
        }
      }
    }

    // Landing on monitor work-area floor (above taskbar)
    if (next.y >= floorY) {
      next.y = floorY;
      next.vy = 0;
      next.grounded = true;
      next.perchedLedgeTop = null;
      if (next.mood === "jumping") {
        next.mood = "idle";
      }
    }
  }

  // 4. Multi-Monitor Edge Crossing (seam hop vs outer-edge bounce)
  if (next.x < -PET_OVERLAY_SIZE * 0.45) {
    if (mon.neighborLeft !== null && monitors[mon.neighborLeft]) {
      const dest = monitors[mon.neighborLeft];
      const destSize = getMonitorLogicalWorkSize(dest);
      next.monitorIndex = dest.index;
      next.x = destSize.width - PET_OVERLAY_SIZE - 14;
      next.y = projectYAcrossMonitors(next.y, mon, dest, def.canFly);
      next.targetX = Math.max(24, destSize.width * 0.72);
      next.perchedLedgeTop = null;
      monitorHopTo = dest.index;
    } else {
      next.x = 4;
      next.facing = "right";
      next.targetX = Math.min(width - PET_OVERLAY_SIZE - 20, width * 0.45);
    }
  } else if (next.x > width - PET_OVERLAY_SIZE * 0.55) {
    if (mon.neighborRight !== null && monitors[mon.neighborRight]) {
      const dest = monitors[mon.neighborRight];
      const destSize = getMonitorLogicalWorkSize(dest);
      next.monitorIndex = dest.index;
      next.x = 14;
      next.y = projectYAcrossMonitors(next.y, mon, dest, def.canFly);
      next.targetX = Math.min(destSize.width - PET_OVERLAY_SIZE - 24, destSize.width * 0.28);
      next.perchedLedgeTop = null;
      monitorHopTo = dest.index;
    } else {
      next.x = width - PET_OVERLAY_SIZE - 4;
      next.facing = "left";
      next.targetX = Math.max(20, width * 0.55);
    }
  }

  return { nextState: next, monitorHopTo, foundItem, jumped, caughtToy };
}
