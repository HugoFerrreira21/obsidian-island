import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { playMorphSound, resetAudioContextForTests } from "../../src/lib/sound";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
}

describe("Web Audio morph sound synthesizer", () => {
  const originalAudioContext = window.AudioContext;
  const originalWebkitAudioContext = (window as unknown as { webkitAudioContext?: unknown })
    .webkitAudioContext;

  let oscs: MockOscillator[] = [];
  let gains: MockGain[] = [];
  let ctorCalls = 0;
  let resumeSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetAudioContextForTests();
    oscs = [];
    gains = [];
    ctorCalls = 0;
    resumeSpy = vi.fn().mockResolvedValue(undefined);

    class FakeAudioContext {
      currentTime = 1.5;
      state: AudioContextState = "suspended";
      destination = {} as AudioDestinationNode;
      resume = resumeSpy;

      constructor() {
        ctorCalls += 1;
      }

      createOscillator() {
        const osc: MockOscillator = {
          type: "sine",
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscs.push(osc);
        return osc;
      }

      createGain() {
        const gain: MockGain = {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
        gains.push(gain);
        return gain;
      }
    }

    (window as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    resetAudioContextForTests();
    (window as unknown as { AudioContext?: unknown }).AudioContext = originalAudioContext;
    (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext =
      originalWebkitAudioContext;
  });

  it("does not allocate or play audio when enabled=false", () => {
    playMorphSound("expand", false);
    expect(ctorCalls).toBe(0);
    expect(oscs).toHaveLength(0);
    expect(gains).toHaveLength(0);
  });

  it("plays rising sine morph sound on expand and resumes suspended context", () => {
    playMorphSound("expand", true);

    expect(ctorCalls).toBe(1);
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(oscs).toHaveLength(1);
    expect(oscs[0].frequency.setValueAtTime).toHaveBeenCalledWith(340, 1.5);
    expect(oscs[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(520, 1.585);
    expect(oscs[0].start).toHaveBeenCalledWith(1.5);
    expect(oscs[0].stop).toHaveBeenCalledWith(1.61);
  });

  it("plays falling sine morph sound on collapse and reuses cached AudioContext", () => {
    playMorphSound("expand", true);
    playMorphSound("collapse", true);

    expect(ctorCalls).toBe(1);
    expect(oscs).toHaveLength(2);
    expect(oscs[1].frequency.setValueAtTime).toHaveBeenCalledWith(460, 1.5);
    expect(oscs[1].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(280, 1.575);
    expect(oscs[1].stop).toHaveBeenCalledWith(1.595);
  });

  it("plays two-tone chime on notification", () => {
    playMorphSound("notification", true);

    expect(oscs).toHaveLength(1);
    expect(oscs[0].frequency.setValueAtTime).toHaveBeenCalledWith(587.33, 1.5);
    expect(oscs[0].frequency.setValueAtTime).toHaveBeenCalledWith(783.99, 1.555);
    expect(oscs[0].stop).toHaveBeenCalledWith(1.66);
  });

  it("fails silently when AudioContext is unavailable", () => {
    (window as unknown as { AudioContext?: unknown }).AudioContext = undefined;
    (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext = undefined;

    expect(() => playMorphSound("expand", true)).not.toThrow();
  });
});
