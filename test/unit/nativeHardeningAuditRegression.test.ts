import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import { useFullscreenDetection } from "../../src/hooks/useFullscreenDetection";
import * as tauriLib from "../../src/lib/tauri";

/**
 * Regression coverage for the fullscreen hardening audit:
 * - a watchdog re-sync runs even when the WinEvent listener initialized
 *   successfully (a dead hook / missed event must not leave stale state),
 * - a failed `is_foreground_fullscreen` check fails OPEN (applies fresh
 *   `false`) instead of leaving a stale `true` that would keep the pill
 *   stuck in fullscreen peek mode,
 * - fallback polling still starts when `listen()` rejects,
 * - healthy-listener events and disabled-mode behavior are unchanged.
 */

describe("useFullscreenDetection native hardening regressions", () => {
  beforeEach(() => {
    // Healthy listener by default: resolves an unlisten fn and never emits.
    vi.mocked(listen).mockImplementation(async () => () => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("re-syncs fresh state on the watchdog cadence even when the listener never emits", async () => {
    vi.useFakeTimers();
    let backendState = false;
    vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "is_foreground_fullscreen") return backendState;
      return null;
    });

    const { result } = renderHook(() =>
      useFullscreenDetection({ pollingInterval: 1000, watchdogInterval: 5000 })
    );

    // Flush the initial check: backend reports false.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.isForegroundFullscreen).toBe(false);

    // No event is ever emitted; only the watchdog re-sync can pick this up.
    backendState = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.isForegroundFullscreen).toBe(true);

    backendState = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.isForegroundFullscreen).toBe(false);
  });

  it("fails open to false when a check errors instead of leaving a stale true", async () => {
    vi.useFakeTimers();
    let shouldFail = false;
    vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "is_foreground_fullscreen") {
        if (shouldFail) throw new Error("backend unavailable");
        return true;
      }
      return null;
    });

    const { result } = renderHook(() =>
      useFullscreenDetection({ watchdogInterval: 5000 })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.isForegroundFullscreen).toBe(true);

    // The next watchdog check throws: the stale true must be cleared.
    shouldFail = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.isForegroundFullscreen).toBe(false);
  });

  it("starts fallback polling when listen() rejects and applies fresh state", async () => {
    vi.useFakeTimers();
    vi.mocked(listen).mockRejectedValue(new Error("event bridge unavailable"));
    let backendState = false;
    vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (cmd: string) => {
      if (cmd === "is_foreground_fullscreen") return backendState;
      return null;
    });

    const { result } = renderHook(() =>
      useFullscreenDetection({ pollingInterval: 1000, watchdogInterval: 60000 })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listen).toHaveBeenCalledWith("fullscreen-changed", expect.any(Function));
    expect(result.current.isForegroundFullscreen).toBe(false);

    // Let the listen() rejection propagate to the fallback scheduler.
    await act(async () => {
      await Promise.resolve();
    });

    backendState = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.isForegroundFullscreen).toBe(true);
  });

  it("applies healthy-listener event payloads in real time", async () => {
    vi.useFakeTimers();
    let listenerCb: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (_name: string, callback: (event: any) => void) => {
      listenerCb = callback;
      return () => {};
    }) as any);
    vi.spyOn(tauriLib, "tauriInvoke").mockImplementation(async (_cmd: string) => false);

    const { result } = renderHook(() => useFullscreenDetection({}));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.isForegroundFullscreen).toBe(false);

    act(() => {
      listenerCb?.({ payload: true });
    });
    expect(result.current.isForegroundFullscreen).toBe(true);

    act(() => {
      listenerCb?.({ payload: false });
    });
    expect(result.current.isForegroundFullscreen).toBe(false);
  });

  it("does not poll, listen or apply state while disabled", async () => {
    const invokeSpy = vi
      .spyOn(tauriLib, "tauriInvoke")
      .mockImplementation(async (_cmd: string) => true);

    const { result } = renderHook(() => useFullscreenDetection({ enabled: false }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.isForegroundFullscreen).toBe(false);
    expect(invokeSpy).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
  });

  it("stops the watchdog after unmount", async () => {
    vi.useFakeTimers();
    const invokeSpy = vi
      .spyOn(tauriLib, "tauriInvoke")
      .mockImplementation(async (_cmd: string) => false);

    const { unmount } = renderHook(() =>
      useFullscreenDetection({ watchdogInterval: 5000 })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    unmount();
    invokeSpy.mockClear();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(invokeSpy).not.toHaveBeenCalled();
  });
});
