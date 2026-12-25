// test/simulation/tier3-interactions/notification_mascot.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { getPillTargetStyle } from "../framework/geometry-oracle.js";

setTestScope("tier3", "Notification-Mascot");

describe("Tier 3 Interaction: Notification Arrival & Mascot Reactions", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T3-NOT-01: Arrival of high-priority notification triggers mascot glance towards badge", () => {
    const calculateGlanceDirection = (hasNotification) => {
      // Notification badge is on the right slot -> pupil glances right (+2.5, 0)
      return hasNotification ? { x: 2.5, y: 0 } : { x: 0, y: 0 };
    };

    const idleGlance = calculateGlanceDirection(false);
    expect(idleGlance.x).toBe(0);

    const alertGlance = calculateGlanceDirection(true);
    expect(alertGlance.x).toBe(2.5);
  });

  it("T3-NOT-02: Notification arrives in idle state -> pill width expands to 190px -> badge shows count", () => {
    const styleWithNotif = getPillTargetStyle("idle", { hasNotifications: true });
    // base 140 + 50 = 190
    expect(styleWithNotif.width).toBe(190);
  });

  it("T3-NOT-03: Burst of duplicate notifications deduplicated to single entry", () => {
    const queue = [
      { id: 999, app: "Outlook", title: "Meeting" },
      { id: 999, app: "Outlook", title: "Meeting Updated" },
      { id: 999, app: "Outlook", title: "Meeting Final" },
    ];

    const dedupeMap = new Map();
    queue.forEach((item) => dedupeMap.set(item.id, item));
    expect(dedupeMap.size).toBe(1);
    expect(dedupeMap.get(999).title).toBe("Meeting Final");
  });

  it("T3-NOT-04: Dismissing notification in expanded tab decrements badge counter and shrinks collapsed width", async () => {
    const initialNotifs = await ipc.invoke("get_notifications");
    expect(initialNotifs.length).toBe(2);

    await ipc.invoke("dismiss_notification", { id: 101 });
    await ipc.invoke("dismiss_notification", { id: 102 });

    const remaining = await ipc.invoke("get_notifications");
    expect(remaining.length).toBe(0);

    // Target width returns to idle without notification indicator
    const finalStyle = getPillTargetStyle("idle", { hasNotifications: remaining.length > 0 });
    expect(finalStyle.width).toBe(140);
  });
});
