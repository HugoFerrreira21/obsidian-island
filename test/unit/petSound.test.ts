import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  normalizeSoundGain,
  playPetInteractionSound,
  playSpeciesVoice,
  resetPetAudioContextForTests,
  resolveGenderPitchMultiplier,
} from "../../src/lib/pet/petSound";

describe("Sakura Pet Web Audio Synthesizer", () => {
  const startSpy = vi.fn();
  const stopSpy = vi.fn();
  const setFreqSpy = vi.fn();

  beforeEach(() => {
    resetPetAudioContextForTests();
    startSpy.mockClear();
    stopSpy.mockClear();
    setFreqSpy.mockClear();

    class MockAudioContext {
      currentTime = 0;
      state = "running";
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        return {
          type: "sine",
          frequency: {
            setValueAtTime: setFreqSpy,
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: startSpy,
          stop: stopSpy,
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }

    vi.stubGlobal("AudioContext", MockAudioContext);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetPetAudioContextForTests();
  });

  it("modulates pitch higher for female and lower for male companions", () => {
    expect(resolveGenderPitchMultiplier("female")).toBeGreaterThan(
      resolveGenderPitchMultiplier("male")
    );
    expect(normalizeSoundGain(0)).toBe(0);
    expect(normalizeSoundGain(100)).toBeGreaterThan(normalizeSoundGain(50));
  });

  it("respects enabled=false and volume=0 without scheduling audio oscillators", () => {
    playSpeciesVoice("cat", "female", { enabled: false, volume: 80 });
    playPetInteractionSound("eat_loved", { enabled: true, volume: 0 });
    expect(startSpy).not.toHaveBeenCalled();
  });

  it("synthesizes distinct frequencies for male vs female voices and interaction sounds", () => {
    playSpeciesVoice("cat", "male", { enabled: true, volume: 70 });
    const maleFreq = setFreqSpy.mock.calls[0][0] as number;

    setFreqSpy.mockClear();
    playSpeciesVoice("cat", "female", { enabled: true, volume: 70 });
    const femaleFreq = setFreqSpy.mock.calls[0][0] as number;

    expect(femaleFreq).toBeGreaterThan(maleFreq);

    startSpy.mockClear();
    playPetInteractionSound("item_found", { enabled: true, volume: 70 });
    expect(startSpy).toHaveBeenCalledTimes(3);
  });
});
