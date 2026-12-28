import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import {
  NotificationCard,
  NotificationToast,
  NotificationsList,
  formatRelativeTimeFr,
  getAppVisuals,
} from "../../src/components/Pill/modules/NotificationModule";
import {
  MAX_HISTORY_PERSIST_BYTES,
  serializeHistoryBounded,
  useNotifications,
  utf8ByteLength,
  type SystemNotification,
} from "../../src/hooks/useNotifications";
import {
  resolvePollingInterval,
  useAdaptivePolling,
  type AdaptivePollingConfig,
} from "../../src/hooks/useAdaptivePolling";
import { platformApi } from "../../src/lib/platform";

const baseNotification: SystemNotification = {
  id: 42,
  appName: "NVIDIA App",
  title: "Pilote prêt",
  body: "Une nouvelle version est disponible",
  timestamp: Date.now(),
  aumid: "com.nvidia.nvapp",
};

function makeNotification(id: number, icon?: string, title = `notification-${id}`): SystemNotification {
  return {
    id,
    appName: "Discord",
    title,
    body: "body",
    timestamp: id,
    aumid: "Discord",
    icon,
  };
}

function mockPlatformAccess() {
  vi.spyOn(platformApi, "getCapabilities").mockResolvedValue({ notifications: true } as any);
  vi.spyOn(platformApi, "checkNotificationAccess").mockResolvedValue(true);
  vi.spyOn(platformApi, "getNotifications").mockResolvedValue([]);
  vi.spyOn(platformApi, "dismissNotification").mockResolvedValue(null);
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(listen).mockImplementation(async () => () => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  vi.useRealTimers();
});

describe("adaptive polling interval ordering", () => {
  const validConfig: AdaptivePollingConfig = {
    baseInterval: 1000,
    activeInterval: 500,
    idleThreshold: 30_000,
    deepSleepInterval: 12_000,
    deepSleepThreshold: 300_000,
  };

  it("keeps intervals monotonic from high activity to deep sleep", () => {
    const high = resolvePollingInterval(validConfig, "high", false);
    const medium = resolvePollingInterval(validConfig, "medium", false);
    const low = resolvePollingInterval(validConfig, "low", false);
    const idle = resolvePollingInterval(validConfig, "idle", false);
    const deep = resolvePollingInterval(validConfig, "idle", true);

    expect(high).toBe(500);
    expect(medium).toBe(1000);
    expect(low).toBe(2000);
    expect(idle).toBe(3000);
    expect(deep).toBe(12_000);

    const ordered = [high, medium, low, idle, deep];
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i]).toBeGreaterThanOrEqual(ordered[i - 1]);
    }
  });

  it("clamps a deepSleepInterval faster than idle up to the idle interval", () => {
    // Regression: useNotifications used to pass deepSleepInterval = base * 2
    // while idle polls at base * 3, so deep sleep polled MORE often than idle.
    const misconfigured: AdaptivePollingConfig = {
      ...validConfig,
      deepSleepInterval: 2000, // faster than idle (3000)
    };
    expect(resolvePollingInterval(misconfigured, "idle", false)).toBe(3000);
    expect(resolvePollingInterval(misconfigured, "idle", true)).toBe(3000);
  });

  it("clamps activeInterval down to base and base up to 1ms", () => {
    const fastActive: AdaptivePollingConfig = { ...validConfig, activeInterval: 9000 };
    expect(resolvePollingInterval(fastActive, "high", false)).toBe(1000);

    const degenerate: AdaptivePollingConfig = {
      baseInterval: 0,
      activeInterval: 0,
      idleThreshold: 0,
      deepSleepInterval: 0,
      deepSleepThreshold: 0,
    };
    expect(resolvePollingInterval(degenerate, "high", false)).toBe(1);
    expect(resolvePollingInterval(degenerate, "medium", false)).toBe(1);
    expect(resolvePollingInterval(degenerate, "idle", false)).toBe(3);
    expect(resolvePollingInterval(degenerate, "idle", true)).toBe(3);
  });

  it("keeps hook intervals monotonic across activity levels and deep sleep", async () => {
    const { result } = renderHook(() =>
      useAdaptivePolling({
        baseInterval: 1000,
        activeInterval: 400,
        idleThreshold: 60_000,
        // Deliberately faster than idle: the hook must clamp it up.
        deepSleepInterval: 500,
        deepSleepThreshold: 40,
      })
    );

    expect(result.current.activityLevel).toBe("idle");
    const idleInterval = result.current.getCurrentInterval();
    expect(idleInterval).toBe(3000);

    act(() => {
      result.current.triggerActivity();
      result.current.triggerActivity();
      result.current.triggerActivity();
    });
    expect(result.current.activityLevel).toBe("low");
    const lowInterval = result.current.getCurrentInterval();
    expect(lowInterval).toBe(2000);

    act(() => {
      for (let i = 0; i < 3; i++) result.current.triggerActivity();
    });
    expect(result.current.activityLevel).toBe("medium");
    const mediumInterval = result.current.getCurrentInterval();
    expect(mediumInterval).toBe(1000);

    act(() => {
      for (let i = 0; i < 5; i++) result.current.triggerActivity();
    });
    expect(result.current.activityLevel).toBe("high");
    const highInterval = result.current.getCurrentInterval();
    expect(highInterval).toBe(400);

    // Deep sleep engages after the threshold elapses without further activity.
    await waitFor(() => expect(result.current.isDeepSleep).toBe(true));
    const deepInterval = result.current.getCurrentInterval();
    expect(deepInterval).toBe(3000); // clamped up from 500 to the idle interval

    const ordered = [highInterval, mediumInterval, lowInterval, idleInterval, deepInterval];
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i]).toBeGreaterThanOrEqual(ordered[i - 1]);
    }
  });
});

describe("app visual token matching", () => {
  it("matches known apps by exact name token", () => {
    expect(getAppVisuals("Discord").iconType).toBe("discord");
    expect(getAppVisuals("WhatsApp").iconType).toBe("whatsapp");
    expect(getAppVisuals("Microsoft Edge").iconType).toBe("browser");
    expect(getAppVisuals("Arc").iconType).toBe("browser");
    expect(getAppVisuals("Git").iconType).toBe("code");
    expect(getAppVisuals("Visual Studio Code").iconType).toBe("code");
    expect(getAppVisuals("GitHub Desktop").iconType).toBe("code");
    expect(getAppVisuals("Windows App").iconType).toBe("windows");
  });

  it("does not collide on substrings (arc/Search, edge/Knowledge, git/Digital)", () => {
    // Regression: substring matching tinted "Search" as a browser ("arc"),
    // "Knowledge" as a browser ("edge") and "Digital" as code ("git").
    expect(getAppVisuals("Search").iconType).toBe("bell");
    expect(getAppVisuals("Knowledge").iconType).toBe("bell");
    expect(getAppVisuals("Digital").iconType).toBe("bell");

    expect(getAppVisuals("Search").rgb).not.toBe("56, 189, 248"); // browser tint
    expect(getAppVisuals("Knowledge").rgb).not.toBe("56, 189, 248");
    expect(getAppVisuals("Digital").rgb).not.toBe("96, 165, 250"); // code tint
  });

  it("matches by AUMID tokens when the display name is generic", () => {
    expect(
      getAppVisuals("Windows App", "SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify").iconType
    ).toBe("spotify");
    expect(getAppVisuals("Application", "Discord").iconType).toBe("discord");

    // The cache key includes the AUMID: same display name, different identity.
    expect(getAppVisuals("Search").iconType).toBe("bell");
    expect(getAppVisuals("Search", "Discord").iconType).toBe("discord");
  });
});

describe("notification filter aria-pressed", () => {
  it("exposes the selected filter state with aria-pressed", async () => {
    const now = Date.now();
    render(
      <NotificationsList
        notifications={[
          { id: 1, appName: "Discord", title: "Alice", body: "", timestamp: now - 3000 },
          { id: 2, appName: "Slack", title: "#general", body: "", timestamp: now - 2000 },
        ]}
        hasAccess={true}
      />
    );

    const all = screen.getByTestId("notif-filter-all");
    const discord = screen.getByTestId("notif-filter-Discord");
    const slack = screen.getByTestId("notif-filter-Slack");
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(discord).toHaveAttribute("aria-pressed", "false");
    expect(slack).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(slack);
    await waitFor(() => expect(slack).toHaveAttribute("aria-pressed", "true"));
    expect(all).toHaveAttribute("aria-pressed", "false");
    expect(discord).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(all);
    await waitFor(() => expect(all).toHaveAttribute("aria-pressed", "true"));
    expect(slack).toHaveAttribute("aria-pressed", "false");
  });
});

describe("notification interactive semantics", () => {
  it("toast keeps activate and dismiss as sibling buttons (never nested)", () => {
    const onDismiss = vi.fn();
    const onActivate = vi.fn();
    render(
      <NotificationToast
        notification={{ ...baseNotification, appName: "WhatsApp" }}
        onDismiss={onDismiss}
        onActivate={onActivate}
        phase="incoming"
      />
    );

    const activate = screen.getByRole("button", { name: /Notification de WhatsApp/ });
    const dismiss = screen.getByRole("button", { name: "Ignorer la notification" });

    expect(activate.tagName).toBe("BUTTON");
    expect(activate.contains(dismiss)).toBe(false);
    expect(dismiss.contains(activate)).toBe(false);
    expect(activate.querySelector("button")).toBeNull();
    expect(document.body.querySelector('button button, [role="button"] button')).toBeNull();
    // The activate button still carries the per-app tint.
    expect(activate.style.background).toContain("37, 211, 102");

    fireEvent.click(dismiss);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();

    fireEvent.click(activate);
    expect(onActivate).toHaveBeenCalledWith(baseNotification.id);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("card keeps activate and dismiss as sibling buttons (never nested)", () => {
    const onDismiss = vi.fn();
    const onActivate = vi.fn();
    render(
      <NotificationCard
        notification={baseNotification}
        onDismiss={onDismiss}
        onActivate={onActivate}
      />
    );

    const activate = screen.getByRole("button", { name: /NVIDIA App/ });
    const dismiss = screen.getByRole("button", { name: "Supprimer la notification" });

    expect(activate.tagName).toBe("BUTTON");
    expect(activate.contains(dismiss)).toBe(false);
    expect(activate.querySelector("button")).toBeNull();
    expect(document.body.querySelector('button button, [role="button"] button')).toBeNull();

    fireEvent.click(dismiss);
    expect(onDismiss).toHaveBeenCalledWith(baseNotification.id);
    expect(onActivate).not.toHaveBeenCalled();

    fireEvent.click(activate);
    expect(onActivate).toHaveBeenCalledWith(baseNotification.id);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("relative time clock tick", () => {
  it("formatRelativeTimeFr accepts an explicit now", () => {
    const now = 1_000_000_000_000;
    expect(formatRelativeTimeFr(now - 10_000, now)).toBe("à l'instant");
    expect(formatRelativeTimeFr(now - 90_000, now)).toBe("il y a 1 min");
    expect(formatRelativeTimeFr(now - 5_400_000, now)).toBe("il y a 1 h");
    expect(formatRelativeTimeFr(now - 90_000_000, now)).toBe("hier");
  });

  it("refreshes the card relative time on the periodic clock tick", () => {
    vi.useFakeTimers();
    try {
      const timestamp = Date.now() - 90_000; // 90s ago -> "il y a 1 min"
      render(
        <NotificationCard
          notification={{ ...baseNotification, timestamp }}
          onDismiss={vi.fn()}
        />
      );
      expect(screen.getByText("il y a 1 min")).toBeTruthy();

      act(() => {
        // Advances the clock; the 30s tick fires and re-renders the card.
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByText("il y a 2 min")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("notification listener stability", () => {
  it("does not re-subscribe listeners on access, activity, or visibility changes", async () => {
    const unlistenFns: Array<ReturnType<typeof vi.fn>> = [];
    vi.mocked(listen).mockImplementation((async (_name: string, _cb: (event: any) => void) => {
      const unlisten = vi.fn();
      unlistenFns.push(unlisten);
      return unlisten;
    }) as any);
    mockPlatformAccess();

    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(result.current.hasAccess).toBe(true));
    await waitFor(() => expect(unlistenFns.length).toBe(3));

    const countByName = (name: string) =>
      vi.mocked(listen).mock.calls.filter((call) => call[0] === name).length;
    expect(countByName("notification-added")).toBe(1);
    expect(countByName("notification-icon")).toBe(1);
    expect(countByName("notification-changed")).toBe(1);

    // Activity-level change: three dismissals push the activity count to "low".
    await act(async () => {
      await result.current.dismissNotification(9001);
      await result.current.dismissNotification(9002);
      await result.current.dismissNotification(9003);
    });

    // Visibility change: foreground refresh path.
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    // Listeners must neither have been torn down nor re-created.
    expect(countByName("notification-added")).toBe(1);
    expect(countByName("notification-icon")).toBe(1);
    expect(countByName("notification-changed")).toBe(1);
    expect(unlistenFns.every((fn) => fn.mock.calls.length === 0)).toBe(true);
  });
});

describe("history persistence byte budget", () => {
  it("counts multibyte UTF-8 correctly", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("€")).toBe(3);
    expect(utf8ByteLength("😀")).toBe(4);
    expect(utf8ByteLength("aé€😀")).toBe(10);
  });

  it("keeps the full history when it fits the budget", () => {
    const entries = [makeNotification(1, "data:image/png;base64,AAA"), makeNotification(2)];
    const serialized = serializeHistoryBounded(entries, 10_000);
    const parsed = JSON.parse(serialized) as SystemNotification[];
    expect(parsed).toHaveLength(2);
    expect(parsed[0].icon).toBe("data:image/png;base64,AAA");
  });

  it("strips icons oldest-first and never drops every icon while one fits", () => {
    const big = (fill: string) => `data:image/png;base64,${fill.repeat(10_000)}`; // ~10KB
    // Newest first, as the history state is sorted.
    const entries = [
      makeNotification(3, big("A"), "newest"),
      makeNotification(2, big("B"), "middle"),
      makeNotification(1, big("C"), "oldest"),
    ];

    const fullBytes = utf8ByteLength(serializeHistoryBounded(entries, 1_000_000));
    const textOnlyBytes = utf8ByteLength(
      serializeHistoryBounded(entries.map(({ icon: _icon, ...rest }) => rest), 1_000_000)
    );
    // Budget: text + exactly one icon (+ slack for JSON syntax).
    const budget = textOnlyBytes + utf8ByteLength(JSON.stringify(big("A"))) + 64;
    expect(fullBytes).toBeGreaterThan(budget);

    const serialized = serializeHistoryBounded(entries, budget);
    expect(utf8ByteLength(serialized)).toBeLessThanOrEqual(budget);
    const parsed = JSON.parse(serialized) as SystemNotification[];
    expect(parsed).toHaveLength(3);
    expect(parsed[0].title).toBe("newest");
    expect(parsed[0].icon).toBe(big("A")); // newest icon survives
    expect(parsed[1].icon).toBeUndefined();
    expect(parsed[2].icon).toBeUndefined(); // oldest stripped first
  });

  it("drops oldest entries only when text alone exceeds the budget", () => {
    const entries = [
      makeNotification(3, undefined, "newest"),
      makeNotification(2, undefined, "middle"),
      makeNotification(1, undefined, "oldest"),
    ];
    const fullBytes = utf8ByteLength(serializeHistoryBounded(entries, 1_000_000));
    const budget = fullBytes - 40;

    const serialized = serializeHistoryBounded(entries, budget);
    expect(utf8ByteLength(serialized)).toBeLessThanOrEqual(budget);
    const parsed = JSON.parse(serialized) as SystemNotification[];
    expect(parsed.length).toBeLessThan(3);
    expect(parsed[0].title).toBe("newest"); // newest survives
  });

  it("persists hook history within the byte budget, stripping the oldest icon first", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, cb: (event: any) => void) => {
      if (name === "notification-added") onAdded = cb;
      return () => {};
    }) as any);
    mockPlatformAccess();

    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(onAdded).toBeDefined());

    const bigIcon = (fill: string) => `data:image/png;base64,${fill.repeat(400_000)}`; // ~400KB
    const base = Date.now();
    await act(async () => {
      onAdded?.({
        payload: { id: 7001, app_name: "Discord", title: "newest", body: "", timestamp: base + 3000, aumid: "Discord", icon: bigIcon("A") },
      });
      onAdded?.({
        payload: { id: 7002, app_name: "Discord", title: "middle", body: "", timestamp: base + 2000, aumid: "Discord", icon: bigIcon("B") },
      });
      onAdded?.({
        payload: { id: 7003, app_name: "Discord", title: "oldest", body: "", timestamp: base + 1000, aumid: "Discord", icon: bigIcon("C") },
      });
    });

    await waitFor(() => {
      const raw = localStorage.getItem("obsidian_notification_history_v1");
      return raw !== null && raw.includes("newest");
    });

    const raw = localStorage.getItem("obsidian_notification_history_v1") ?? "[]";
    expect(utf8ByteLength(raw)).toBeLessThanOrEqual(MAX_HISTORY_PERSIST_BYTES);
    const persisted = JSON.parse(raw) as SystemNotification[];
    expect(persisted[0].title).toBe("newest");
    expect(persisted[0].icon).toBeDefined(); // newest icon survives
    expect(persisted.find((n) => n.title === "middle")?.icon).toBeDefined();
    expect(persisted.find((n) => n.title === "oldest")?.icon).toBeUndefined(); // oldest stripped

    // In-memory history keeps every icon; only the persistence is bounded.
    expect(result.current.history.find((n) => n.title === "oldest")?.icon).toBeDefined();
  });
});
