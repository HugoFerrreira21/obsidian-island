import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PillCollapsed } from "../../src/components/Pill/PillCollapsed";
import { AppearanceSection } from "../../src/components/Pill/settings/AppearanceSection";
import { getPillTargetStyle } from "../../src/components/Pill/hooks/useWindowSync";
import { SETTINGS_DEFAULTS } from "../../src/types/settings";
import { formatClockTime } from "../../src/utils/clock";

describe("configurable idle clock", () => {
  it("formats 24-hour and 12-hour times including midnight and noon", () => {
    expect(formatClockTime(new Date(2026, 0, 1, 13, 5), "24h")).toBe("13:05");
    expect(formatClockTime(new Date(2026, 0, 1, 13, 5), "12h")).toBe("01:05 PM");
    expect(formatClockTime(new Date(2026, 0, 1, 0, 5), "24h")).toBe("00:05");
    expect(formatClockTime(new Date(2026, 0, 1, 0, 5), "12h")).toBe("12:05 AM");
    expect(formatClockTime(new Date(2026, 0, 1, 12, 0), "12h")).toBe("12:00 PM");
  });

  it("keeps clock defaults backward compatible", () => {
    expect(SETTINGS_DEFAULTS.layout.idle_indicators.clock).toBe(true);
    expect(SETTINGS_DEFAULTS.layout.idle_indicators.clock_format).toBe("24h");
    expect(SETTINGS_DEFAULTS.layout.idle_indicators.clock_date).toBe(false);
  });

  it("widens the idle pill and preserves indicator space for a 12-hour clock", () => {
    expect(getPillTargetStyle("idle").width).toBe(140);
    expect(getPillTargetStyle("idle", { has12HourClock: true }).width).toBe(168);
    expect(
      getPillTargetStyle("idle", { has12HourClock: true, hasMedia: true }).width
    ).toBe(200);
  });

  it("shows an optional short date and can hide the collapsed clock", () => {
    const { rerender } = render(
      <PillCollapsed audioLevel={0} time="13:05" date="1 janv." showClock={true} />
    );
    expect(screen.getByTestId("idle-clock")).toHaveTextContent("13:05");
    expect(screen.getByTestId("idle-clock-date")).toHaveTextContent("1 janv.");

    rerender(<PillCollapsed audioLevel={0} time="13:05" showClock={false} />);
    expect(screen.queryByTestId("idle-clock")).toBeNull();
  });

  it("persists clock format, date visibility, and enablement from appearance settings", () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined);
    render(
      <AppearanceSection
        settings={SETTINGS_DEFAULTS}
        updateSettings={updateSettings}
        customHex="#EB0028"
        mode="notch"
        opacityPercent={94}
        opacityFloat={0.94}
        useAlbumAccent={true}
        vinylCover={true}
        idleMediaIndicator={true}
        idleNotificationsIndicator={true}
        handleModeChange={vi.fn()}
        handleOpacityChange={vi.fn()}
        handleAccentChange={vi.fn()}
        handleHexInputChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId("clock-format-12h"));
    expect(updateSettings).toHaveBeenLastCalledWith({
      layout: {
        ...SETTINGS_DEFAULTS.layout,
        idle_indicators: {
          ...SETTINGS_DEFAULTS.layout.idle_indicators,
          clock_format: "12h",
        },
      },
    });

    fireEvent.click(screen.getByTestId("idle-clock-date-toggle"));
    expect(updateSettings).toHaveBeenLastCalledWith({
      layout: {
        ...SETTINGS_DEFAULTS.layout,
        idle_indicators: {
          ...SETTINGS_DEFAULTS.layout.idle_indicators,
          clock_date: true,
        },
      },
    });

    fireEvent.click(screen.getByTestId("idle-clock-toggle"));
    expect(updateSettings).toHaveBeenLastCalledWith({
      layout: {
        ...SETTINGS_DEFAULTS.layout,
        idle_indicators: {
          ...SETTINGS_DEFAULTS.layout.idle_indicators,
          clock: false,
        },
      },
    });
  });
});
