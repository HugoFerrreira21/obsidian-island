import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { listen } from "@tauri-apps/api/event";
import {
  NotificationCard,
  NotificationToast,
} from "../../src/components/Pill/modules/NotificationModule";
import { useNotifications, type SystemNotification } from "../../src/hooks/useNotifications";
import { platformApi } from "../../src/lib/platform";

const ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
const OTHER_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEvA==";

const notification: SystemNotification = {
  id: 42,
  appName: "NVIDIA App",
  title: "Pilote prêt",
  body: "Une nouvelle version est disponible",
  timestamp: Date.now(),
  aumid: "com.nvidia.nvapp",
};

function eventPayload(id = notification.id, icon: string | null = null) {
  return {
    id,
    app_name: notification.appName,
    title: id === notification.id ? notification.title : `Notification ${id}`,
    body: notification.body,
    timestamp: notification.timestamp + id,
    aumid: notification.aumid ?? null,
    icon,
  };
}

function mockPlatform(getNotifications: Mock<typeof platformApi.getNotifications>) {
  vi.spyOn(platformApi, "getCapabilities").mockResolvedValue({ notifications: true } as any);
  vi.spyOn(platformApi, "checkNotificationAccess").mockResolvedValue(true);
  vi.spyOn(platformApi, "getNotifications").mockImplementation(getNotifications);
}

describe("native notification icons", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(listen).mockImplementation(async () => () => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("renders the native data URI in cards and toasts", () => {
    const { rerender } = render(
      <NotificationCard notification={{ ...notification, icon: ICON }} onDismiss={vi.fn()} />
    );
    expect(screen.getByTestId("notification-native-icon")).toHaveAttribute("src", ICON);
    expect(screen.getByTestId("notification-native-icon").parentElement).not.toHaveClass("bg-gradient-to-br");
    expect(screen.queryByTestId("notification-app-initial")).toBeNull();

    rerender(
      <NotificationToast
        notification={{ ...notification, icon: OTHER_ICON }}
        onDismiss={vi.fn()}
        phase="incoming"
      />
    );
    expect(screen.getByTestId("notification-native-icon")).toHaveAttribute("src", OTHER_ICON);
  });

  it("tints cards and toasts per app without adding a badge behind native icons", () => {
    const { rerender } = render(
      <NotificationCard
        notification={{ ...notification, appName: "WhatsApp", icon: ICON }}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByTestId("notification-card-tint").style.background).toContain("37, 211, 102");
    expect(screen.getByTestId("notification-native-icon").parentElement).not.toHaveClass("bg-gradient-to-br");

    rerender(
      <NotificationCard
        notification={{ ...notification, appName: "Telegram", icon: ICON }}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByTestId("notification-card-tint").style.background).toContain("34, 158, 217");

    rerender(
      <NotificationToast
        notification={{ ...notification, appName: "WhatsApp", icon: ICON }}
        onDismiss={vi.fn()}
        phase="incoming"
      />
    );
    expect(screen.getByRole("button", { name: /Notification de WhatsApp/ }).style.background).toContain("37, 211, 102");
  });

  it("uses the app initial when the icon is absent or unsafe", () => {
    const { rerender } = render(<NotificationCard notification={notification} onDismiss={vi.fn()} />);
    expect(screen.queryByTestId("notification-native-icon")).toBeNull();
    expect(screen.getByTestId("notification-app-initial")).toHaveTextContent("N");
    expect(screen.getByTestId("notification-app-initial").parentElement).toHaveClass("bg-gradient-to-br");

    rerender(
      <NotificationCard
        notification={{ ...notification, icon: "data:image/svg+xml;base64,PHN2Zz4=" }}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.queryByTestId("notification-native-icon")).toBeNull();
    expect(screen.getByTestId("notification-app-initial")).toBeTruthy();
  });

  it("falls back to the app initial when native image loading fails", () => {
    render(
      <NotificationCard notification={{ ...notification, icon: ICON }} onDismiss={vi.fn()} />
    );
    fireEvent.error(screen.getByTestId("notification-native-icon"));
    expect(screen.queryByTestId("notification-native-icon")).toBeNull();
    expect(screen.getByTestId("notification-app-initial")).toBeTruthy();
  });

  it("reads legacy history and enriches it from get_notifications", async () => {
    localStorage.setItem(
      "pillar_notification_history_v1",
      JSON.stringify([{ ...notification, icon: undefined }])
    );
    const getNotifications = vi.fn<typeof platformApi.getNotifications>(async () => []);
    mockPlatform(getNotifications);
    const { result } = renderHook(() => useNotifications(60_000));

    await waitFor(() => expect(result.current.history).toHaveLength(1));
    expect(result.current.history[0].icon).toBeUndefined();
    await waitFor(() => expect(result.current.hasAccess).toBe(true));

    getNotifications.mockResolvedValue([
      {
        id: notification.id,
        app_name: notification.appName,
        title: notification.title,
        body: notification.body,
        timestamp: notification.timestamp,
        aumid: notification.aumid ?? null,
        icon: ICON,
      },
    ]);
    await act(async () => result.current.refresh());

    await waitFor(() => expect(result.current.notifications[0]?.icon).toBe(ICON));
    expect(result.current.history[0].icon).toBe(ICON);
  });

  it("merges late icons without replacing a newer toast or adding unknown ids", async () => {
    let onAdded: ((event: any) => void) | undefined;
    let onIcon: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      if (name === "notification-icon") onIcon = callback;
      return () => {};
    }) as any);
    mockPlatform(vi.fn<typeof platformApi.getNotifications>(async () => []));
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(onAdded).toBeDefined());
    await waitFor(() => expect(onIcon).toBeDefined());

    await act(async () => onAdded?.({ payload: eventPayload(42) }));
    await act(async () => onAdded?.({ payload: eventPayload(43) }));
    expect(result.current.latestNotification?.id).toBe(43);

    await act(async () => onIcon?.({ payload: eventPayload(42, ICON) }));
    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.notifications.find(n => n.id === 42)?.icon).toBe(ICON);
    expect(result.current.history.find(n => n.id === 42)?.icon).toBe(ICON);
    expect(result.current.latestNotification?.id).toBe(43);
    expect(result.current.latestNotification?.icon).toBeUndefined();

    await act(async () => onIcon?.({ payload: eventPayload(999, OTHER_ICON) }));
    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.history.some(n => n.id === 999)).toBe(false);
    expect(result.current.latestNotification?.id).toBe(43);
  });

  it("preserves an event that arrives while get_notifications is in flight", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      return () => {};
    }) as any);
    let resolveFetch!: (value: Awaited<ReturnType<typeof platformApi.getNotifications>>) => void;
    const response = new Promise<Awaited<ReturnType<typeof platformApi.getNotifications>>>(resolve => {
      resolveFetch = resolve;
    });
    const getNotifications = vi.fn<typeof platformApi.getNotifications>(() => response);
    mockPlatform(getNotifications);
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(getNotifications).toHaveBeenCalled());
    await waitFor(() => expect(onAdded).toBeDefined());

    await act(async () => onAdded?.({ payload: eventPayload(42, ICON) }));
    expect(result.current.notifications).toHaveLength(1);
    await act(async () => {
      resolveFetch([]);
      await response;
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.notifications[0].icon).toBe(ICON);
    expect(result.current.latestNotification?.id).toBe(42);
  });

  it("lists a stale restored toast without animating it as new", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      return () => {};
    }) as any);
    mockPlatform(vi.fn<typeof platformApi.getNotifications>(async () => []));
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(onAdded).toBeDefined());

    await act(async () => onAdded?.({
      payload: { ...eventPayload(42), timestamp: Date.now() - 60_000 },
    }));
    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.latestNotification).toBeNull();
  });

  it("animates a genuinely unseen out-of-order id once without animating duplicates", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      return () => {};
    }) as any);
    mockPlatform(vi.fn<typeof platformApi.getNotifications>(async () => []));
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(onAdded).toBeDefined());

    await act(async () => onAdded?.({ payload: eventPayload(43) }));
    await act(async () => onAdded?.({ payload: eventPayload(42) }));
    expect(result.current.latestNotification?.id).toBe(42);

    await act(async () => result.current.clearLatest());
    expect(result.current.latestNotification).toBeNull();
    await act(async () => onAdded?.({ payload: eventPayload(42) }));
    expect(result.current.latestNotification).toBeNull();
  });

  it("does not resurrect a notification dismissed while its snapshot is in flight", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      return () => {};
    }) as any);
    let resolveFetch!: (value: Awaited<ReturnType<typeof platformApi.getNotifications>>) => void;
    const response = new Promise<Awaited<ReturnType<typeof platformApi.getNotifications>>>(resolve => {
      resolveFetch = resolve;
    });
    const getNotifications = vi.fn<typeof platformApi.getNotifications>(() => response);
    mockPlatform(getNotifications);
    vi.spyOn(platformApi, "dismissNotification").mockResolvedValue(null);
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(getNotifications).toHaveBeenCalled());
    await waitFor(() => expect(onAdded).toBeDefined());

    await act(async () => onAdded?.({ payload: eventPayload(42, ICON) }));
    await waitFor(() => expect(result.current.latestNotification?.id).toBe(42));
    let dismissed = false;
    await act(async () => {
      dismissed = await result.current.dismissNotification(42);
    });
    expect(dismissed).toBe(true);
    await act(async () => result.current.clearHistory());

    await act(async () => {
      resolveFetch([eventPayload(42, ICON)]);
      await response;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.notifications).toHaveLength(0);
    expect(result.current.history).toHaveLength(0);
    expect(result.current.latestNotification).toBeNull();
  });

  it("preserves text history without data URIs when localStorage quota is exceeded", async () => {
    let onAdded: ((event: any) => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, callback: (event: any) => void) => {
      if (name === "notification-added") onAdded = callback;
      return () => {};
    }) as any);
    const originalSetItem = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "obsidian_notification_history_v1" && value.includes("data:image/png")) {
        throw new DOMException("quota", "QuotaExceededError");
      }
      return originalSetItem.call(this, key, value);
    });
    mockPlatform(vi.fn<typeof platformApi.getNotifications>(async () => []));
    const { result } = renderHook(() => useNotifications(60_000));
    await waitFor(() => expect(onAdded).toBeDefined());

    await act(async () => onAdded?.({ payload: eventPayload(42, ICON) }));
    await waitFor(() => {
      const raw = localStorage.getItem("obsidian_notification_history_v1");
      return raw?.includes("Pilote prêt") ?? false;
    });

    const persisted = JSON.parse(localStorage.getItem("obsidian_notification_history_v1") ?? "[]");
    expect(persisted[0].title).toBe("Pilote prêt");
    expect(persisted[0].icon).toBeUndefined();
    expect(result.current.history[0].icon).toBe(ICON);
    expect(setItem.mock.calls.some(([key, value]) =>
      key === "obsidian_notification_history_v1" && value.includes(ICON)
    )).toBe(true);
  });
});
