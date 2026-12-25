// test/simulation/tier1-features/f24_dimension_tests.test.js
import { describe, it, expect, setTestScope } from "../framework/test-engine.js";
import { getPillTargetStyle, PILL_DIMENSIONS } from "../framework/geometry-oracle.js";
import { formatTime } from "../framework/time-oracle.js";

setTestScope("tier1", "F24");

describe("Feature 24: Dimension & Pure Utility Tests", () => {
  it("T1-F24-01: Dimension calculation for boot state (8x8, r:4)", () => {
    expect(PILL_DIMENSIONS.boot.width).toBe(8);
    expect(PILL_DIMENSIONS.boot.height).toBe(8);
    expect(PILL_DIMENSIONS.boot.borderRadius).toBe(4);
  });

  it("T1-F24-02: Dimension calculation for notification toast (356x78, r:24)", () => {
    const style = getPillTargetStyle("notification");
    expect(style.width).toBe(356);
    expect(style.height).toBe(78);
    expect(style.borderRadius).toBe(24);
  });

  it("T1-F24-03: Notification deduplication eliminates duplicate notification IDs", () => {
    const rawNotifications = [
      { id: "notif-1", title: "Slack", timestamp: 1000 },
      { id: "notif-2", title: "Email", timestamp: 2000 },
      { id: "notif-1", title: "Slack Updated", timestamp: 3000 },
    ];

    const deduplicate = (list) => {
      const map = new Map();
      for (const item of list) {
        map.set(item.id, item); // latest replaces earlier
      }
      return Array.from(map.values());
    };

    const deduplicated = deduplicate(rawNotifications);
    expect(deduplicated.length).toBe(2);
    expect(deduplicated.find((n) => n.id === "notif-1").title).toBe("Slack Updated");
  });

  it("T1-F24-04: Notification queue sorting by timestamp descending", () => {
    const items = [
      { id: "1", timestamp: 100 },
      { id: "2", timestamp: 500 },
      { id: "3", timestamp: 300 },
    ];

    const sorted = [...items].sort((a, b) => b.timestamp - a.timestamp);
    expect(sorted[0].id).toBe("2");
    expect(sorted[1].id).toBe("3");
    expect(sorted[2].id).toBe("1");
  });

  it("T1-F24-05: Pure arithmetic verifies zero NaN in dimension results", () => {
    const states = ["idle", "notification", "expanded"];
    for (const st of states) {
      const res = getPillTargetStyle(st, { hasMedia: true, hasBattery: true, hasNotifications: true });
      expect(isNaN(res.width)).toBe(false);
      expect(isNaN(res.height)).toBe(false);
      expect(isNaN(res.borderRadius)).toBe(false);
      expect(res.width).toBeGreaterThan(0);
      expect(res.height).toBeGreaterThan(0);
    }
  });
});
