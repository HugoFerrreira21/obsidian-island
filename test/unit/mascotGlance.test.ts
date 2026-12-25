import { describe, it, expect } from "vitest";
import { calculateGlanceOffset } from "../../src/components/Pill/MascotIsland";

describe("Unit: calculateGlanceOffset Ocular Pupil Math", () => {
  describe("Zero Coordinates & Division-by-Zero Guard", () => {
    it("safely handles (0, 0) target without division by zero or NaN", () => {
      const offset = calculateGlanceOffset(0, 0, 2.5);
      expect(offset.x).toBe(0);
      expect(offset.y).toBe(0);
      expect(Number.isNaN(offset.x)).toBe(false);
      expect(Number.isNaN(offset.y)).toBe(false);
    });
  });

  describe("Circular Boundary Clamping (d <= maxOffset)", () => {
    it("strictly clamps glance vectors to circular ocular boundary across polar sweep", () => {
      const maxOffset = 2.5;
      const testRadii = [0.01, 1, 5, 25, 100, 10000];

      for (const r of testRadii) {
        for (let angle = 0; angle < 360; angle += 15) {
          const rad = (angle * Math.PI) / 180;
          const targetX = r * Math.cos(rad);
          const targetY = r * Math.sin(rad);

          const { x, y } = calculateGlanceOffset(targetX, targetY, maxOffset);
          const distance = Math.hypot(x, y);

          // Clamping contract
          expect(distance).toBeLessThanOrEqual(maxOffset + 1e-9);
          // Non-zero vectors project exactly to circle radius
          expect(distance).toBeCloseTo(maxOffset, 4);
        }
      }
    });
  });

  describe("Cardinal Directions & Coordinates", () => {
    const maxR = 3.0;

    it("projects pure East (+X) to (+maxOffset, 0)", () => {
      const res = calculateGlanceOffset(50, 0, maxR);
      expect(res.x).toBeCloseTo(3.0, 5);
      expect(res.y).toBeCloseTo(0.0, 5);
    });

    it("projects pure West (-X) to (-maxOffset, 0)", () => {
      const res = calculateGlanceOffset(-50, 0, maxR);
      expect(res.x).toBeCloseTo(-3.0, 5);
      expect(res.y).toBeCloseTo(0.0, 5);
    });

    it("projects pure North (-Y) to (0, -maxOffset)", () => {
      const res = calculateGlanceOffset(0, -50, maxR);
      expect(res.x).toBeCloseTo(0.0, 5);
      expect(res.y).toBeCloseTo(-3.0, 5);
    });

    it("projects pure South (+Y) to (0, +maxOffset)", () => {
      const res = calculateGlanceOffset(0, 50, maxR);
      expect(res.x).toBeCloseTo(0.0, 5);
      expect(res.y).toBeCloseTo(3.0, 5);
    });
  });

  describe("Diagonal Quadrants (45-degree Symmetry)", () => {
    const maxR = 2.0;
    const expectedComp = maxR / Math.SQRT2; // ~1.4142

    it("projects Q1 (+X, +Y) with equal positive components", () => {
      const q1 = calculateGlanceOffset(100, 100, maxR);
      expect(q1.x).toBeCloseTo(expectedComp, 4);
      expect(q1.y).toBeCloseTo(expectedComp, 4);
    });

    it("projects Q2 (-X, +Y) with negative X and positive Y", () => {
      const q2 = calculateGlanceOffset(-100, 100, maxR);
      expect(q2.x).toBeCloseTo(-expectedComp, 4);
      expect(q2.y).toBeCloseTo(expectedComp, 4);
    });

    it("projects Q3 (-X, -Y) with negative X and negative Y", () => {
      const q3 = calculateGlanceOffset(-100, -100, maxR);
      expect(q3.x).toBeCloseTo(-expectedComp, 4);
      expect(q3.y).toBeCloseTo(-expectedComp, 4);
    });

    it("projects Q4 (+X, -Y) with positive X and negative Y", () => {
      const q4 = calculateGlanceOffset(100, -100, maxR);
      expect(q4.x).toBeCloseTo(expectedComp, 4);
      expect(q4.y).toBeCloseTo(-expectedComp, 4);
    });
  });

  describe("Default Parameters & Boundary Radii", () => {
    it("uses default maxOffset of 2.5 when omitted", () => {
      const res = calculateGlanceOffset(10, 0);
      expect(res.x).toBe(2.5);
      expect(res.y).toBe(0);
    });

    it("produces {0, 0} when maxOffset is 0", () => {
      const res = calculateGlanceOffset(50, 50, 0);
      expect(res.x).toBe(0);
      expect(res.y).toBe(0);
    });
  });

  describe("Extreme Values & Numerical Invariants", () => {
    it("handles extreme coordinates (+-10000, +-1e8) without precision loss", () => {
      const ext1 = calculateGlanceOffset(10000, 10000, 2.5);
      expect(Math.hypot(ext1.x, ext1.y)).toBeCloseTo(2.5, 4);

      const ext2 = calculateGlanceOffset(1e8, -1e8, 2.5);
      expect(Math.hypot(ext2.x, ext2.y)).toBeCloseTo(2.5, 4);
    });

    it("safely handles IEEE-754 float overflow (1e200) without crashing", () => {
      const huge = calculateGlanceOffset(1e200, 1e200, 2.5);
      expect(Math.hypot(huge.x, huge.y)).toBeLessThanOrEqual(2.5);
    });

    it("returns NaN safely without throwing exception when target is NaN", () => {
      const res = calculateGlanceOffset(NaN, NaN, 2.5);
      expect(Number.isNaN(res.x)).toBe(true);
      expect(Number.isNaN(res.y)).toBe(true);
    });
  });
});
