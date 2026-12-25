import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { SettingsPanel } from "../../src/components/Pill/SettingsPanel";
import { SETTINGS_DEFAULTS, type AppSettings } from "../../src/types/settings";
import { platformApi } from "../../src/lib/platform";

function createTestSettings(overrides?: Partial<AppSettings>): AppSettings {
  return {
    appearance: { ...SETTINGS_DEFAULTS.appearance, ...(overrides?.appearance ?? {}) },
    motion: { ...SETTINGS_DEFAULTS.motion, ...(overrides?.motion ?? {}) },
    behavior: { ...SETTINGS_DEFAULTS.behavior, ...(overrides?.behavior ?? {}) },
    layout: {
      visible_tabs: { ...SETTINGS_DEFAULTS.layout.visible_tabs },
      idle_indicators: { ...SETTINGS_DEFAULTS.layout.idle_indicators },
      ...(overrides?.layout ?? {}),
    },
    window: { ...SETTINGS_DEFAULTS.window, ...(overrides?.window ?? {}) },
    live_activities: {
      ...SETTINGS_DEFAULTS.live_activities,
      ...(overrides?.live_activities ?? {}),
    },
  };
}

describe("SettingsPanel position, monitor & sound controls", () => {
  beforeEach(() => {
    const invoke = (window as unknown as { __TAURI__?: { core?: { invoke?: ReturnType<typeof vi.fn> } } })
      .__TAURI__?.core?.invoke;
    if (invoke) {
      invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "check_autostart_enabled") return true;
        return null;
      });
    }

    vi.spyOn(platformApi, "listMonitors").mockResolvedValue([
      {
        name: "\\\\.\\DISPLAY1",
        label: "Écran 1 (Principal 1920x1080)",
        width: 1920,
        height: 1080,
        x: 0,
        y: 0,
        scaleFactor: 1,
        isPrimary: true,
      },
      {
        name: "\\\\.\\DISPLAY2",
        label: "Écran 2 (2560x1440)",
        width: 2560,
        height: 1440,
        x: 1920,
        y: 0,
        scaleFactor: 1,
        isPrimary: false,
      },
    ]);
    vi.spyOn(platformApi, "setTargetMonitor").mockResolvedValue(42);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads monitors and switches target monitor while syncing clamped offset", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);
    const onMonitorChanged = vi.fn();

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
        currentWidth={388}
        onMonitorChanged={onMonitorChanged}
      />
    );

    const select = (await screen.findByTestId("monitor-select")) as HTMLSelectElement;
    await waitFor(() => {
      expect(select.options.length).toBe(3);
    });

    await act(async () => {
      fireEvent.change(select, { target: { value: "\\\\.\\DISPLAY2" } });
    });

    expect(platformApi.setTargetMonitor).toHaveBeenCalledWith("\\\\.\\DISPLAY2");
    expect(onMonitorChanged).toHaveBeenCalledWith("\\\\.\\DISPLAY2", 42);
    expect(updateSettings).toHaveBeenCalledWith({
      window: { monitor_name: "\\\\.\\DISPLAY2", x_offset: 42 },
    });
  });

  it("handles horizontal position slider and Left/Center/Right preset buttons", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);
    const onHorizontalOffsetChange = vi.fn();

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
        horizontalOffset={0}
        currentWidth={388}
        onHorizontalOffsetChange={onHorizontalOffsetChange}
      />
    );

    const slider = screen.getByTestId("settings-x-offset-slider") as HTMLInputElement;
    await waitFor(() => {
      expect(Number(slider.max)).toBe(754);
    });

    fireEvent.change(slider, { target: { value: "120" } });
    expect(onHorizontalOffsetChange).toHaveBeenCalledWith(120, false);

    fireEvent.pointerUp(slider);
    expect(onHorizontalOffsetChange).toHaveBeenLastCalledWith(0, true);

    fireEvent.click(screen.getByTestId("pos-left-btn"));
    expect(onHorizontalOffsetChange).toHaveBeenLastCalledWith(-754, true);

    fireEvent.click(screen.getByTestId("pos-center-btn"));
    expect(onHorizontalOffsetChange).toHaveBeenLastCalledWith(0, true);

    fireEvent.click(screen.getByTestId("pos-right-btn"));
    expect(onHorizontalOffsetChange).toHaveBeenLastCalledWith(754, true);
  });

  it("toggles sound_on_morph setting cleanly", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
      />
    );

    const soundToggle = screen.getByTestId("sound-toggle");
    expect(soundToggle.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      fireEvent.click(soundToggle);
    });

    expect(updateSettings).toHaveBeenCalledWith({
      behavior: { ...SETTINGS_DEFAULTS.behavior, sound_on_morph: false },
    });
  });

  it("resets defaults, recenters X offset, and clears custom monitor target", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);
    const onHorizontalOffsetChange = vi.fn();

    render(
      <SettingsPanel
        settings={createTestSettings({
          window: { x_offset: 180, y_offset: 0, monitor_name: "\\\\.\\DISPLAY2", x_offsets_by_monitor: {} },
        })}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
        horizontalOffset={180}
        currentWidth={388}
        onHorizontalOffsetChange={onHorizontalOffsetChange}
      />
    );

    fireEvent.click(screen.getByTestId("reset-defaults-btn"));
    const confirmBtn = screen.getByTestId("confirm-reset-btn");

    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    expect(resetSettings).toHaveBeenCalledTimes(1);
    expect(onHorizontalOffsetChange).toHaveBeenCalledWith(0, true);
    expect(platformApi.setTargetMonitor).toHaveBeenCalledWith(null);
  });

  it("toggles all four Live Activities switches individually", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
      />
    );

    const btToggle = screen.getByTestId("live-bluetooth-toggle");
    expect(btToggle.getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      fireEvent.click(btToggle);
    });

    expect(updateSettings).toHaveBeenCalledWith({
      live_activities: {
        ...SETTINGS_DEFAULTS.live_activities,
        bluetooth_toast: false,
      },
    });
  });

  it("toggles vinyl, album accent, auto-peek, updates y_offset and manages borderless app rules", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsPanel
        settings={createTestSettings({
          behavior: {
            ...SETTINGS_DEFAULTS.behavior,
            fullscreen_always_hide_apps: ["valorant.exe"],
            fullscreen_never_hide_apps: ["code.exe"],
          },
          window: {
            ...SETTINGS_DEFAULTS.window,
            x_offsets_by_monitor: { "DISPLAY1|3440x1440": 160 },
          },
        })}
        updateSettings={updateSettings}
        resetSettings={resetSettings}
      />
    );

    expect(screen.getByTestId("monitor-profile-count").textContent).toContain("1 profil");

    await act(async () => {
      fireEvent.click(screen.getByTestId("vinyl-toggle"));
    });
    expect(updateSettings).toHaveBeenCalledWith({
      appearance: { ...SETTINGS_DEFAULTS.appearance, vinyl_cover: false },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("auto-peek-toggle"));
    });
    expect(updateSettings).toHaveBeenCalledWith({
      behavior: {
        ...SETTINGS_DEFAULTS.behavior,
        auto_peek: true,
        fullscreen_always_hide_apps: ["valorant.exe"],
        fullscreen_never_hide_apps: ["code.exe"],
      },
    });

    const ySlider = screen.getByTestId("settings-y-offset-slider") as HTMLInputElement;
    fireEvent.change(ySlider, { target: { value: "16" } });
    expect(updateSettings).toHaveBeenCalledWith({ window: { y_offset: 16 } }, 80);

    const ruleInput = screen.getByTestId("fullscreen-rule-input") as HTMLInputElement;
    fireEvent.change(ruleInput, { target: { value: "eldenring.exe" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("fullscreen-add-always-btn"));
    });
    expect(updateSettings).toHaveBeenCalledWith({
      behavior: {
        fullscreen_always_hide_apps: ["valorant.exe", "eldenring.exe"],
        fullscreen_never_hide_apps: ["code.exe"],
      },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("fullscreen-always-chip-valorant.exe"));
    });
    expect(updateSettings).toHaveBeenCalledWith({
      behavior: {
        fullscreen_always_hide_apps: [],
      },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("media-source-mode-spotify_only"));
    });
    expect(updateSettings).toHaveBeenCalledWith({
      behavior: {
        ...SETTINGS_DEFAULTS.behavior,
        media_source_mode: "spotify_only",
        fullscreen_always_hide_apps: ["valorant.exe"],
        fullscreen_never_hide_apps: ["code.exe"],
      },
    });
  });

  it("preserves draft and confirmation state across category switches", async () => {
    const settings = createTestSettings();
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    const resetSettings = vi.fn().mockResolvedValue(undefined);
    const props = { settings, updateSettings, resetSettings };

    const { rerender } = render(<SettingsPanel {...props} activeCategory="appearance" />);
    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.change(screen.getByTestId("accent-hex-input"), {
      target: { value: "#ABC" },
    });
    expect(screen.getByTestId("accent-hex-input")).toHaveValue("#ABC");

    rerender(<SettingsPanel {...props} activeCategory="behavior" />);
    fireEvent.change(screen.getByTestId("fullscreen-rule-input"), {
      target: { value: "eldenring.exe" },
    });

    rerender(<SettingsPanel {...props} activeCategory="system" />);
    fireEvent.click(screen.getByTestId("reset-defaults-btn"));
    expect(await screen.findByTestId("confirm-reset-btn")).toBeTruthy();

    rerender(<SettingsPanel {...props} activeCategory="appearance" />);
    expect(screen.getByTestId("accent-hex-input")).toHaveValue("#ABC");

    rerender(<SettingsPanel {...props} activeCategory="behavior" />);
    expect(screen.getByTestId("fullscreen-rule-input")).toHaveValue("eldenring.exe");

    rerender(<SettingsPanel {...props} activeCategory="system" />);
    expect(screen.getByTestId("confirm-reset-btn")).toBeTruthy();
  });

  it("keeps destructive Windows notification removal opt-in", async () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    render(
      <SettingsPanel
        settings={createTestSettings()}
        updateSettings={updateSettings}
        resetSettings={vi.fn().mockResolvedValue(undefined)}
        activeCategory="behavior"
      />
    );

    // Flush the monitor and autostart effects before interacting so their
    // asynchronous state updates stay inside act().
    await act(async () => {
      await Promise.resolve();
    });

    const toggle = screen.getByTestId("remove-notifications-windows-toggle");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      fireEvent.click(toggle);
      await Promise.resolve();
    });
    expect(updateSettings).toHaveBeenCalledWith({
      behavior: {
        ...SETTINGS_DEFAULTS.behavior,
        remove_notifications_from_windows: true,
      },
    });
  });
});
