import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { Pill } from "../../src/components/Pill/Pill";

describe("Pill interaction regression & stress suite", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const invoke = (window as any).__TAURI__?.core?.invoke;
    if (invoke) {
      invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "load_settings") {
          return {
            appearance: { mode: "notch", opacity: 55, accent_color: "#5839F2" },
            motion: { reduced_motion_override: "off" },
            behavior: { auto_hide_fullscreen: true },
            layout: { idle_indicators: { media: true } },
          };
        }
        if (cmd === "is_foreground_fullscreen") return false;
        if (cmd === "get_platform_capabilities") {
          return { notifications: true, mediaSession: true, mediaControls: true };
        }
        if (cmd === "check_notification_access") return true;
        if (cmd === "get_notifications") return [];
        if (cmd === "begin_x_drag") return 0;
        if (cmd === "step_x_drag") return 0;
        if (cmd === "end_x_drag") return 0;
        return null;
      });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles repeated expand/collapse/blur/re-click-during-exit cycles without warnings or click loss", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<Pill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const getPill = () => document.querySelector("[aria-expanded]") as HTMLElement;
    expect(getPill().getAttribute("aria-expanded")).toBe("false");

    for (let i = 0; i < 15; i++) {
      // Normal click with 3px jitter (below 6px drag threshold) must expand cleanly
      await act(async () => {
        fireEvent.pointerDown(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 1 });
        fireEvent.pointerMove(window, { clientX: 73, clientY: 18, pointerId: 1 });
        fireEvent.pointerUp(getPill(), { button: 0, clientX: 73, clientY: 18, pointerId: 1 });
        fireEvent.click(getPill());
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(260);
      });
      expect(getPill().getAttribute("aria-expanded")).toBe("true");

      // Collapse via window blur (outside click)
      await act(async () => {
        fireEvent(window, new Event("blur"));
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(getPill().getAttribute("aria-expanded")).toBe("false");

      // Click again BEFORE 200ms exit of PillExpanded finishes:
      // Exiting PillExpanded must be pointer-events-none so containerRef receives the click!
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
      await act(async () => {
        fireEvent.pointerDown(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 1 });
        fireEvent.pointerUp(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 1 });
        fireEvent.click(getPill());
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(getPill().getAttribute("aria-expanded")).toBe("true");

      // Close via close button
      const closeBtn = screen.getByRole("button", { name: /fermer/i });
      await act(async () => {
        fireEvent.click(closeBtn);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(450);
      });
      expect(getPill().getAttribute("aria-expanded")).toBe("false");
    }

    const errors = errSpy.mock.calls.map((c) => c.join(" "));
    const warns = warnSpy.mock.calls.map((c) => c.join(" "));
    errSpy.mockRestore();
    warnSpy.mockRestore();

    expect({ errors, warns }).toEqual({ errors: [], warns: [] });
  }, 15_000);

  it("ignores click only right after an actual horizontal drag, then clicks work normally", async () => {
    const invoke = (window as any).__TAURI__?.core?.invoke;
    render(<Pill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const getPill = () => document.querySelector("[aria-expanded]") as HTMLElement;

    // Horizontal drag >= 6px
    await act(async () => {
      fireEvent.pointerDown(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 2 });
      fireEvent.pointerMove(window, { clientX: 90, clientY: 17, pointerId: 2 });
      await vi.advanceTimersByTimeAsync(20);
      fireEvent.pointerUp(window, { button: 0, clientX: 90, clientY: 17, pointerId: 2 });
      fireEvent.click(getPill());
    });
    expect(getPill().getAttribute("aria-expanded")).toBe("false");
    expect(invoke).toHaveBeenCalledWith("begin_x_drag", expect.any(Object));
    expect(invoke).toHaveBeenCalledWith("end_x_drag", { cancel: false });

    // Immediate next normal click works even before 120ms timeout because pointerdown resets dragJustEndedRef
    await act(async () => {
      fireEvent.pointerDown(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 3 });
      fireEvent.pointerUp(getPill(), { button: 0, clientX: 70, clientY: 17, pointerId: 3 });
      fireEvent.click(getPill());
    });
    expect(getPill().getAttribute("aria-expanded")).toBe("true");
  });

  it("retracts to the luminous peek strip instead of hiding completely during fullscreen or targeted app", async () => {
    const invoke = (window as any).__TAURI__?.core?.invoke;
    if (invoke) {
      invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "load_settings") {
          return {
            appearance: { mode: "island", opacity: 90, accent_color: "#5839F2" },
            motion: { reduced_motion_override: "off" },
            behavior: { auto_hide_fullscreen: true, auto_peek: false },
            layout: { idle_indicators: { media: true } },
          };
        }
        if (cmd === "is_foreground_fullscreen") return true;
        if (cmd === "get_platform_capabilities") {
          return { notifications: true, mediaSession: true, mediaControls: true };
        }
        if (cmd === "check_notification_access") return true;
        if (cmd === "get_notifications") return [];
        return null;
      });
    }

    render(<Pill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const getPill = () => document.querySelector("[aria-expanded]") as HTMLElement;

    // Retracted into luminous strip instead of hidden completely (pointer-events auto, peek strip visible)
    expect(screen.getByTestId("pill-auto-peek-strip")).toBeTruthy();
    expect(getPill().style.pointerEvents).toBe("auto");

    // Hovering wakes the capsule out of the peek strip
    await act(async () => {
      fireEvent.mouseEnter(getPill());
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByTestId("pill-auto-peek-strip")).toBeNull();

    // Leaving hover returns immediately to the luminous strip
    await act(async () => {
      fireEvent.mouseLeave(getPill());
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId("pill-auto-peek-strip")).toBeTruthy();
  });

  it.each(["Enter", " "])("opens the collapsed pill with %s and announces the new state", async (key) => {
    render(<Pill />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const pill = document.querySelector("[aria-expanded]") as HTMLElement;
    fireEvent.keyDown(pill, { key });
    expect(pill.getAttribute("aria-expanded")).toBe("true");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain("Obsidian Island dépliée");
  });

  it("keeps transparent corners free of black outer shadows", async () => {
    render(<Pill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    const pill = document.querySelector("[aria-expanded]") as HTMLElement;
    const expectNoBlackOuterShadow = () => {
      expect(pill.style.boxShadow).not.toContain("rgba(0, 0, 0");
      expect(pill.style.boxShadow).not.toContain("rgb(0, 0, 0");
    };

    expectNoBlackOuterShadow();
    expect(pill.style.boxShadow).toContain("inset");
    fireEvent.click(pill);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expectNoBlackOuterShadow();
    expect(pill.style.boxShadow).toContain("inset");
  });

  it("uses the unified track artwork without a stale secondary extraction request", async () => {
    const invoke = (window as any).__TAURI__?.core?.invoke;
    const baseImplementation = invoke?.getMockImplementation();
    const artwork = "data:image/png;base64,Q09SUkVDVA==";
    invoke?.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "get_current_media_update") {
        return {
          media: {
            title: "Artwork Song",
            artist: "Artwork Artist",
            album: "Artwork Album",
            album_art: artwork,
            accent_color: [1, 2, 3],
            app_name: "Chrome",
          },
          timeline: null,
          playback_info: {
            status: "Paused",
            is_playing: false,
            repeat_mode: "None",
            shuffle_enabled: false,
            repeat_supported: false,
            shuffle_supported: false,
          },
        };
      }
      return baseImplementation ? baseImplementation(cmd, args) : null;
    });

    render(<Pill />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    const pill = document.querySelector("[aria-expanded]") as HTMLElement;
    fireEvent.click(pill);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(screen.getByAltText("Artwork Song").getAttribute("src")).toBe(artwork);
    expect(invoke?.mock.calls.some(([cmd]: any[]) => cmd === "extract_accent_color")).toBe(false);
  });
});
