export const DEFAULT_PILL_WIDTH = 140;
export const DEFAULT_MONITOR_WIDTH = 1920;
export const SCREEN_EDGE_MARGIN_PX = 12;

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Maximum absolute center offset that keeps the pill inside the logical
 * monitor bounds. This mirrors the Rust drag/window clamping contract.
 */
export function computeMaxHorizontalOffset(
  monitorWidth: number,
  pillWidth: number = DEFAULT_PILL_WIDTH
): number {
  const logicalMonitorWidth = finitePositive(monitorWidth, DEFAULT_MONITOR_WIDTH);
  const logicalPillWidth = finitePositive(pillWidth, DEFAULT_PILL_WIDTH);
  return Math.max(
    0,
    (logicalMonitorWidth - logicalPillWidth) / 2 - SCREEN_EDGE_MARGIN_PX
  );
}

export function clampHorizontalOffset(offset: number, maxOffset: number): number {
  const safeOffset = Number.isFinite(offset) ? offset : 0;
  const safeMax = Number.isFinite(maxOffset) ? Math.max(0, maxOffset) : 0;
  return Math.round(Math.max(-safeMax, Math.min(safeMax, safeOffset)));
}
