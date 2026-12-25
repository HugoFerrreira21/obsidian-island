import { describe, it, expect } from "vitest";
import { formatTime } from "../../src/components/Pill/modules/MediaModule";
import { formatTime as oracleFormatTime } from "../simulation/framework/time-oracle.js";

describe("Unit: formatTime Pure Arithmetic Time Formatter", () => {
  describe("Zero & Sub-Zero Boundaries", () => {
    it("formats 0ms to 0:00", () => {
      expect(formatTime(0)).toBe("0:00");
    });

    it("formats negative zero (-0) to 0:00", () => {
      expect(formatTime(-0)).toBe("0:00");
    });

    it("formats negative milliseconds to 0:00", () => {
      expect(formatTime(-1)).toBe("0:00");
      expect(formatTime(-1000)).toBe("0:00");
      expect(formatTime(-99999999)).toBe("0:00");
    });
  });

  describe("Sub-Second Milliseconds", () => {
    it("rounds down sub-second durations to 0:00", () => {
      expect(formatTime(1)).toBe("0:00");
      expect(formatTime(500)).toBe("0:00");
      expect(formatTime(999)).toBe("0:00");
      expect(formatTime(999.999)).toBe("0:00");
    });
  });

  describe("Seconds Under One Minute", () => {
    it("formats exact 1 second (1000ms) to 0:01", () => {
      expect(formatTime(1000)).toBe("0:01");
      expect(formatTime(1001)).toBe("0:01");
    });

    it("pads single digit seconds with leading zero", () => {
      expect(formatTime(9000)).toBe("0:09");
    });

    it("formats double digit seconds without extra padding", () => {
      expect(formatTime(10000)).toBe("0:10");
      expect(formatTime(59000)).toBe("0:59");
      expect(formatTime(59999)).toBe("0:59");
    });
  });

  describe("Minutes Under One Hour", () => {
    it("formats exact minute transitions", () => {
      expect(formatTime(60000)).toBe("1:00");
      expect(formatTime(61000)).toBe("1:01");
    });

    it("formats 65000ms to 1:05 (prompt contract)", () => {
      expect(formatTime(65000)).toBe("1:05");
    });

    it("formats multi-minute values up to 59:59", () => {
      expect(formatTime(599000)).toBe("9:59");
      expect(formatTime(600000)).toBe("10:00");
      expect(formatTime(3599000)).toBe("59:59");
      expect(formatTime(3599999)).toBe("59:59");
    });
  });

  describe("Hours Boundaries & H:MM:SS Formatting", () => {
    it("formats exact 1 hour (3600000ms) to 1:00:00", () => {
      expect(formatTime(3600000)).toBe("1:00:00");
      expect(formatTime(3601000)).toBe("1:00:01");
    });

    it("formats 3661000ms to 1:01:01 (prompt contract)", () => {
      expect(formatTime(3661000)).toBe("1:01:01");
    });

    it("formats multi-hour durations with padded minutes and seconds", () => {
      expect(formatTime(7199000)).toBe("1:59:59");
      expect(formatTime(7200000)).toBe("2:00:00");
      expect(formatTime(36000000)).toBe("10:00:00");
      expect(formatTime(360000000)).toBe("100:00:00");
    });
  });

  describe("Floating Point Millisecond Inputs", () => {
    it("truncates fractional millisecond values safely", () => {
      expect(formatTime(1234.567)).toBe("0:01");
      expect(formatTime(65432.1)).toBe("1:05");
      expect(formatTime(3661000.99)).toBe("1:01:01");
    });
  });

  describe("Invalid & Non-Finite Fallbacks", () => {
    it("safely falls back to 0:00 for NaN, Infinity, -Infinity", () => {
      expect(formatTime(NaN)).toBe("0:00");
      expect(formatTime(Infinity)).toBe("0:00");
      expect(formatTime(-Infinity)).toBe("0:00");
    });

    it("safely falls back to 0:00 for null, undefined, or non-numeric types", () => {
      expect(formatTime(null as any)).toBe("0:00");
      expect(formatTime(undefined as any)).toBe("0:00");
      expect(formatTime("invalid" as any)).toBe("0:00");
      expect(formatTime({} as any)).toBe("0:00");
    });
  });

  describe("Dual-Oracle Parity (deterministic PRNG)", () => {
    it("matches time-oracle.js across 1,000 seeded pseudo-random timestamps", () => {
      // Mulberry32: seeded PRNG so any parity failure is exactly reproducible.
      // (Unseeded Math.random made failures non-reproducible.)
      const mulberry32 = (seed: number) => () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const rand = mulberry32(0xc0ffee);
      for (let i = 0; i < 1000; i++) {
        const randomMs = Math.floor(rand() * 10_000_000);
        expect(formatTime(randomMs)).toBe(oracleFormatTime(randomMs));
      }
    });
  });
});
