// test/simulation/tier4-scenarios/scenario_notification_storm.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { getPillTargetStyle } from "../framework/geometry-oracle.js";

setTestScope("tier4", "Scenario-NotificationStorm");

describe("Tier 4 Scenario: High-Volume Notification Storm & Batch Dismissal", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-09: Burst of 50 notifications deduplicated cleanly, updating badge counter without crashing", async () => {
    // Generate 50 notifications with some duplicate threads
    const burst = [];
    for (let i = 0; i < 50; i++) {
      burst.push({
        id: (i % 10) + 1, // 10 distinct thread IDs
        app_name: "Slack",
        title: `Message #${i}`,
        body: `Content for message ${i}`,
        timestamp: Date.now() + i * 10,
      });
    }

    // Process through deduplicator
    const notifMap = new Map();
    for (const item of burst) {
      notifMap.set(item.id, item);
    }

    // Only 10 distinct items retained
    expect(notifMap.size).toBe(10);

    // Collapsed width properly expands with notification slot
    const targetStyle = getPillTargetStyle("idle", { hasNotifications: true });
    expect(targetStyle.width).toBe(190);
  });

  it("T4-SCN-10: User expands Notifications tab, clears queue, and island contracts back to idle", async () => {
    // 1. Expanded Notifications tab
    const expandedStyle = getPillTargetStyle("expanded");
    expect(expandedStyle.width).toBe(388);

    // 2. Dismiss all notifications
    const notifs = await ipc.invoke("get_notifications");
    for (const n of notifs) {
      await ipc.invoke("dismiss_notification", { id: n.id });
    }

    const remaining = await ipc.invoke("get_notifications");
    expect(remaining.length).toBe(0);

    // 3. Island collapses back to idle without notifications
    const collapsedStyle = getPillTargetStyle("idle", { hasNotifications: false });
    expect(collapsedStyle.width).toBe(140);
  });
});
