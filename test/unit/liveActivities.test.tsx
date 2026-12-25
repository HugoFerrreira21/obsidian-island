import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { VolumeHudToast } from "../../src/components/Pill/modules/VolumeHudToast";
import { BluetoothToast } from "../../src/components/Pill/modules/BluetoothToast";
import { PillCollapsed, formatDownloadSpeedCompact } from "../../src/components/Pill/PillCollapsed";
import { useLiveActivities } from "../../src/hooks/useLiveActivities";

function HookHarness({ enabled = true }: { enabled?: boolean }) {
  const state = useLiveActivities(
    {
      volume_hud: enabled,
      bluetooth_toast: enabled,
      mic_cam_indicator: enabled,
      downloads_progress: enabled,
    },
    { isBooting: false, isExpanded: false }
  );

  return (
    <div>
      <span data-testid="vol-hud-val">{state.volumeHud ? state.volumeHud.level : "none"}</span>
      <span data-testid="mic-muted-val">{String(state.privacy.mic_muted)}</span>
      <span data-testid="dl-count-val">{state.downloads.length}</span>
      <button
        data-testid="step-vol-btn"
        onClick={() => {
          void state.adjustVolumeByDelta(4);
        }}
      >
        step
      </button>
      <button
        data-testid="mute-mic-btn"
        onClick={() => {
          void state.toggleMicMute();
        }}
      >
        mute
      </button>
      <button
        data-testid="open-dl-btn"
        onClick={() => {
          void state.openDownloadTarget("C:\\Users\\Demo\\Downloads\\file.zip");
        }}
      >
        open
      </button>
    </div>
  );
}

describe("Live Activities UI & Hook Suite", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders OLED VolumeHudToast in normal and muted states", () => {
    const { rerender } = render(<VolumeHudToast volume={{ level: 64, is_muted: false }} />);
    expect(screen.getByTestId("live-volume-hud")).toBeTruthy();
    expect(screen.getByText("64%")).toBeTruthy();

    rerender(<VolumeHudToast volume={{ level: 0, is_muted: true }} />);
    expect(screen.getByText("Muet")).toBeTruthy();
  });

  it("renders AirPods-style BluetoothToast with battery badge when available and dismisses on click", () => {
    const onDismiss = vi.fn();
    render(
      <BluetoothToast
        device={{
          id: "bt-1",
          name: "AirPods Pro",
          connected: true,
          battery_percent: 82,
          device_kind: "audio",
        }}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByText("AirPods Pro")).toBeTruthy();
    expect(screen.getByText("Bluetooth connecté")).toBeTruthy();
    expect(screen.getByTestId("bluetooth-battery-pill").textContent).toContain("82%");

    fireEvent.click(screen.getByTestId("live-bluetooth-toast"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("isolates collapsed badge clicks from parent container toggle/drag", () => {
    const parentClick = vi.fn();
    const toggleMicMute = vi.fn();
    const openDownload = vi.fn();

    render(
      <div onClick={parentClick}>
        <PillCollapsed
          time="11:10"
          isHovering={false}
          showMediaInIdle={false}
          unreadCount={2}
          privacy={{
            mic_active: true,
            mic_muted: false,
            mic_apps: ["Discord"],
            cam_active: true,
            cam_apps: ["OBS"],
          }}
          downloads={[
            {
              file_name: "installer.exe",
              full_path: "C:\\Downloads\\installer.exe.crdownload",
              bytes_written: 1024 * 1024,
              bytes_per_sec: 4_500_000,
              state: "downloading",
            },
          ]}
          onToggleMicMute={toggleMicMute}
          onOpenDownload={openDownload}
        />
      </div>
    );

    expect(screen.getByTestId("live-mic-indicator")).toBeTruthy();
    expect(screen.getByTestId("live-cam-indicator")).toBeTruthy();
    expect(screen.getByTestId("live-download-badge").textContent).toContain("4.5M");

    fireEvent.click(screen.getByTestId("live-privacy-badge"));
    expect(toggleMicMute).toHaveBeenCalledTimes(1);
    expect(parentClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("live-download-badge"));
    expect(openDownload).toHaveBeenCalledWith("C:\\Downloads\\installer.exe.crdownload");
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("formats compact download speeds and completion glyph", () => {
    expect(
      formatDownloadSpeedCompact({
        file_name: "a.zip",
        full_path: "a.zip",
        bytes_written: 10,
        bytes_per_sec: 0,
        state: "completed",
      })
    ).toBe("✓");
    expect(
      formatDownloadSpeedCompact({
        file_name: "b.zip",
        full_path: "b.zip",
        bytes_written: 1000,
        bytes_per_sec: 512_000,
        state: "downloading",
      })
    ).toBe("512K");
  });

  it("handles useLiveActivities IPC snapshot, auto-dismissing Volume HUD, mic mute, and setting opt-out", async () => {
    const invoke = (window as unknown as { __TAURI__?: { core?: { invoke?: ReturnType<typeof vi.fn> } } })
      .__TAURI__?.core?.invoke;
    if (invoke) {
      invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "get_live_activities_snapshot") {
          return {
            volume: { level: 40, is_muted: false },
            privacy: { mic_active: true, mic_muted: false, mic_apps: ["Teams"], cam_active: false, cam_apps: [] },
            downloads: [
              {
                file_name: "archive.zip",
                full_path: "C:\\Downloads\\archive.zip.crdownload",
                bytes_written: 1024,
                bytes_per_sec: 2_000_000,
                state: "downloading",
              },
            ],
          };
        }
        if (cmd === "adjust_system_volume_delta") return { level: 44, is_muted: false };
        if (cmd === "toggle_mic_mute") return true;
        if (cmd === "open_downloads_target") return null;
        return null;
      });
    }

    const { rerender } = render(<HookHarness enabled={true} />);

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("dl-count-val").textContent).toBe("1");

    await act(async () => {
      fireEvent.click(screen.getByTestId("step-vol-btn"));
    });
    expect(screen.getByTestId("vol-hud-val").textContent).toBe("44");

    // Auto-dismiss after 1500ms
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1550);
    });
    expect(screen.getByTestId("vol-hud-val").textContent).toBe("none");

    await act(async () => {
      fireEvent.click(screen.getByTestId("mute-mic-btn"));
    });
    expect(screen.getByTestId("mic-muted-val").textContent).toBe("true");

    // Opting out immediately clears active badges
    rerender(<HookHarness enabled={false} />);
    expect(screen.getByTestId("dl-count-val").textContent).toBe("0");
  });
});
