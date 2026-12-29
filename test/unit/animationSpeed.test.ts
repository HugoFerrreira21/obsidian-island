import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import {
  MAX_ANIMATION_SPEED,
  MIN_ANIMATION_SPEED,
  createMicroInteractions,
  createNotificationAnimations,
  getPillDurations,
  sanitizeAnimationSpeed,
  scaleDuration,
  scaleSpringForSpeed,
  springConfig,
} from "../../src/components/Pill/animations";
import { useWindowSync } from "../../src/components/Pill/hooks/useWindowSync";

describe("animation_speed scaling & window collapse synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clamps animation speed consistently to [0.5, 2.0] and falls back to 1.0", () => {
    expect(sanitizeAnimationSpeed(undefined)).toBe(1.0);
    expect(sanitizeAnimationSpeed(Number.NaN)).toBe(1.0);
    expect(sanitizeAnimationSpeed(Number.POSITIVE_INFINITY)).toBe(1.0);
    expect(sanitizeAnimationSpeed(0.1)).toBe(MIN_ANIMATION_SPEED);
    expect(sanitizeAnimationSpeed(3.5)).toBe(MAX_ANIMATION_SPEED);
    expect(sanitizeAnimationSpeed(1.4)).toBe(1.4);
  });

  it("scales springs while preserving the damping ratio and leaves speed=1.0 untouched", () => {
    expect(scaleSpringForSpeed(springConfig.appleExpand, 1.0)).toBe(springConfig.appleExpand);

    const fast = scaleSpringForSpeed(springConfig.appleExpand, 2.0);
    expect(fast.stiffness).toBe(Math.round(springConfig.appleExpand.stiffness * 4));
    expect(fast.damping).toBe(Math.round(springConfig.appleExpand.damping * 2));
    expect(fast.mass).toBe(springConfig.appleExpand.mass);

    const slow = scaleSpringForSpeed(springConfig.appleCollapse, 0.5);
    const zetaBase =
      springConfig.appleCollapse.damping /
      (2 * Math.sqrt(springConfig.appleCollapse.stiffness * springConfig.appleCollapse.mass));
    const zetaSlow = slow.damping / (2 * Math.sqrt(slow.stiffness * slow.mass));
    expect(Math.abs(zetaSlow - zetaBase)).toBeLessThan(0.02);
  });

  it("scales durations, micro-interactions, and notification springs unless reducedMotion is enabled", () => {
    expect(scaleDuration(0.4, 2.0)).toBe(0.2);
    expect(scaleDuration(0.4, 0.5)).toBe(0.8);

    expect(getPillDurations(false, 2.0)).toEqual({ fast: 0.075, medium: 0.125, slow: 0.2 });
    expect(getPillDurations(true, 0.5)).toEqual({ fast: 0.05, medium: 0.1, slow: 0.15 });

    const microFast = createMicroInteractions(false, 2.0);
    expect("stiffness" in microFast.button.transition && microFast.button.transition.stiffness).toBe(
      springConfig.snappy.stiffness * 4
    );

    const notifSlow = createNotificationAnimations(false, 0.5);
    expect("stiffness" in notifSlow.spring && notifSlow.spring.stiffness).toBe(100);
  });

  it("delays native window collapse resize inversely with animationSpeed so slower springs are not clipped", () => {
    vi.useFakeTimers();
    const invokeMock = vi.mocked(invoke);

    const { rerender } = renderHook(
      ({ isExpanded, animationSpeed }) =>
        useWindowSync({
          isExpanded,
          isBooting: false,
          animationSpeed,
          reducedMotion: false,
        }),
      { initialProps: { isExpanded: true, animationSpeed: 0.5 } }
    );

    invokeMock.mockClear();

    // Collapse at 0.5x speed: hit-test should wait 720ms and resize_and_center should wait 760ms.
    rerender({ isExpanded: false, animationSpeed: 0.5 });

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(invokeMock).not.toHaveBeenCalledWith("resize_and_center", expect.anything());
    expect(invokeMock).not.toHaveBeenCalledWith("set_hit_test_shape", expect.anything());

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(invokeMock).toHaveBeenCalledWith(
      "set_hit_test_shape",
      expect.objectContaining({ shape: expect.objectContaining({ width: 140 }) })
    );
    expect(invokeMock).toHaveBeenCalledWith(
      "resize_and_center",
      expect.objectContaining({ width: 140 })
    );
  });
});
