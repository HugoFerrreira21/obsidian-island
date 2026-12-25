import { describe, it, expect } from "vitest";
import { getBadgeDisplay } from "../../src/components/Pill/PillCollapsed";

describe("Unit: getBadgeDisplay Notification Badge Formatting", () => {
  describe("Zero and Negative Values (Badge Hidden)", () => {
    it("returns null for unreadCount = 0", () => {
      expect(getBadgeDisplay(0)).toBeNull();
    });

    it("returns null for negative zero (-0)", () => {
      expect(getBadgeDisplay(-0)).toBeNull();
    });

    it("returns null for negative unread counts", () => {
      expect(getBadgeDisplay(-1)).toBeNull();
      expect(getBadgeDisplay(-10)).toBeNull();
      expect(getBadgeDisplay(-9999)).toBeNull();
      expect(getBadgeDisplay(-Infinity)).toBeNull();
    });
  });

  describe("Standard 1..99 Range (Exact String Representation)", () => {
    it("returns stringified number for low counts", () => {
      expect(getBadgeDisplay(1)).toBe("1");
      expect(getBadgeDisplay(2)).toBe("2");
      expect(getBadgeDisplay(9)).toBe("9");
    });

    it("returns stringified number for double digit counts", () => {
      expect(getBadgeDisplay(10)).toBe("10");
      expect(getBadgeDisplay(50)).toBe("50");
      expect(getBadgeDisplay(98)).toBe("98");
      expect(getBadgeDisplay(99)).toBe("99");
    });

    it("formats all integers from 1 to 99 strictly to their decimal string", () => {
      for (let i = 1; i <= 99; i++) {
        expect(getBadgeDisplay(i)).toBe(String(i));
      }
    });
  });

  describe("Overflow Capping (>= 100 -> '99+')", () => {
    it("caps count of 100 to '99+'", () => {
      expect(getBadgeDisplay(100)).toBe("99+");
    });

    it("caps counts above 100 to '99+'", () => {
      expect(getBadgeDisplay(101)).toBe("99+");
      expect(getBadgeDisplay(150)).toBe("99+");
      expect(getBadgeDisplay(999)).toBe("99+");
      expect(getBadgeDisplay(10000)).toBe("99+");
    });

    it("caps MAX_SAFE_INTEGER and Infinity to '99+'", () => {
      expect(getBadgeDisplay(Number.MAX_SAFE_INTEGER)).toBe("99+");
      expect(getBadgeDisplay(Infinity)).toBe("99+");
    });
  });

  describe("Type Coercion & Boundary Resilience", () => {
    it("handles null input safely as <= 0, returning null", () => {
      expect(getBadgeDisplay(null as any)).toBeNull();
    });

    it("handles undefined and NaN without throwing exceptions", () => {
      expect(() => getBadgeDisplay(undefined as any)).not.toThrow();
      expect(() => getBadgeDisplay(NaN)).not.toThrow();
    });
  });
});
