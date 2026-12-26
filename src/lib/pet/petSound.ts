/**
 * Zero-dependency Web Audio synthesizer for Sakura Island companions.
 * Generates cute species voices (pitch-adjusted by gender) and cozy UI/care
 * sound effects without shipping bulky external audio files.
 */

import type { PetGender, PetSpeciesId } from "../../types/pet";
import { getSpeciesDef } from "./speciesCatalog";

export type PetSoundEffect =
  | "eat_loved"
  | "eat_liked"
  | "eat_disliked"
  | "pet"
  | "jump"
  | "fly_flap"
  | "item_found"
  | "item_throw"
  | "item_trash"
  | "unlock"
  | "dialog_pop"
  | "enter_desktop"
  | "return_app";

export interface PetSoundOptions {
  enabled?: boolean;
  /** Master volume from 0 to 100. */
  volume?: number;
}

let petAudioCtx: AudioContext | null = null;

function getPetAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!petAudioCtx) {
    try {
      petAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (petAudioCtx.state === "suspended") {
    void petAudioCtx.resume().catch(() => {});
  }
  return petAudioCtx;
}

export function resolveGenderPitchMultiplier(gender: PetGender): number {
  return gender === "female" ? 1.14 : 0.92;
}

export function normalizeSoundGain(volumePercent = 65): number {
  const clamped = Number.isFinite(volumePercent)
    ? Math.max(0, Math.min(100, volumePercent))
    : 65;
  return (clamped / 100) * 0.085;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    delaySec?: number;
    durationSec: number;
    peakGain: number;
  }
): void {
  const now = ctx.currentTime + (opts.delaySec ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(Math.max(40, opts.startFreq), now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(40, opts.endFreq),
    now + opts.durationSec
  );

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.peakGain), now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + opts.durationSec + 0.015);
}

/**
 * Plays a cute synthesized signature voice for the given species and gender.
 */
export function playSpeciesVoice(
  species: PetSpeciesId,
  gender: PetGender,
  options: PetSoundOptions = {}
): void {
  if (options.enabled === false) return;
  const peak = normalizeSoundGain(options.volume);
  if (peak <= 0.0001) return;
  const ctx = getPetAudioContext();
  if (!ctx) return;

  const def = getSpeciesDef(species);
  const mult = resolveGenderPitchMultiplier(gender);
  const f0 = def.soundSignature.baseFreqHz * mult;
  const f1 = def.soundSignature.endFreqHz * mult;

  try {
    switch (def.soundSignature.pattern) {
      case "bark":
        scheduleTone(ctx, { type: "triangle", startFreq: f0, endFreq: f1, durationSec: 0.07, peakGain: peak });
        scheduleTone(ctx, { type: "triangle", startFreq: f0 * 1.1, endFreq: f1 * 0.9, delaySec: 0.09, durationSec: 0.08, peakGain: peak * 0.9 });
        break;
      case "meow":
        scheduleTone(ctx, { type: "sine", startFreq: f0, endFreq: f1, durationSec: 0.11, peakGain: peak });
        scheduleTone(ctx, { type: "sine", startFreq: f1, endFreq: f0 * 0.92, delaySec: 0.1, durationSec: 0.13, peakGain: peak * 0.75 });
        break;
      case "flame":
        scheduleTone(ctx, { type: "sawtooth", startFreq: f0, endFreq: f1, durationSec: 0.14, peakGain: peak * 0.65 });
        scheduleTone(ctx, { type: "triangle", startFreq: f1 * 1.2, endFreq: f0 * 0.8, delaySec: 0.08, durationSec: 0.12, peakGain: peak * 0.55 });
        break;
      case "hoot":
        scheduleTone(ctx, { type: "sine", startFreq: f0, endFreq: f1, durationSec: 0.12, peakGain: peak * 0.9 });
        scheduleTone(ctx, { type: "sine", startFreq: f0 * 0.96, endFreq: f1 * 0.85, delaySec: 0.16, durationSec: 0.18, peakGain: peak * 0.85 });
        break;
      case "howl":
        scheduleTone(ctx, { type: "triangle", startFreq: f0, endFreq: f1 * 1.25, durationSec: 0.24, peakGain: peak * 0.85 });
        break;
      case "bloop":
        scheduleTone(ctx, { type: "sine", startFreq: f0 * 0.8, endFreq: f1 * 1.35, durationSec: 0.11, peakGain: peak });
        break;
      default:
        // yip, chirp, squeak
        scheduleTone(ctx, { type: def.soundSignature.waveform, startFreq: f0, endFreq: f1, durationSec: 0.085, peakGain: peak });
        break;
    }
  } catch {
    // Best-effort audio playback
  }
}

/**
 * Plays a cozy synthesized interaction sound effect.
 */
export function playPetInteractionSound(
  effect: PetSoundEffect,
  options: PetSoundOptions = {}
): void {
  if (options.enabled === false) return;
  const peak = normalizeSoundGain(options.volume);
  if (peak <= 0.0001) return;
  const ctx = getPetAudioContext();
  if (!ctx) return;

  try {
    switch (effect) {
      case "eat_loved":
        scheduleTone(ctx, { type: "sine", startFreq: 523.25, endFreq: 659.25, durationSec: 0.09, peakGain: peak });
        scheduleTone(ctx, { type: "sine", startFreq: 659.25, endFreq: 783.99, delaySec: 0.08, durationSec: 0.09, peakGain: peak });
        scheduleTone(ctx, { type: "sine", startFreq: 783.99, endFreq: 1046.5, delaySec: 0.16, durationSec: 0.13, peakGain: peak });
        break;
      case "eat_liked":
        scheduleTone(ctx, { type: "triangle", startFreq: 420, endFreq: 580, durationSec: 0.07, peakGain: peak * 0.85 });
        scheduleTone(ctx, { type: "triangle", startFreq: 480, endFreq: 660, delaySec: 0.08, durationSec: 0.08, peakGain: peak * 0.85 });
        break;
      case "eat_disliked":
        scheduleTone(ctx, { type: "sawtooth", startFreq: 310, endFreq: 190, durationSec: 0.14, peakGain: peak * 0.55 });
        break;
      case "pet":
        scheduleTone(ctx, { type: "sine", startFreq: 440, endFreq: 587, durationSec: 0.1, peakGain: peak * 0.7 });
        scheduleTone(ctx, { type: "sine", startFreq: 587, endFreq: 698, delaySec: 0.09, durationSec: 0.12, peakGain: peak * 0.65 });
        break;
      case "jump":
        scheduleTone(ctx, { type: "sine", startFreq: 280, endFreq: 640, durationSec: 0.11, peakGain: peak * 0.75 });
        break;
      case "fly_flap":
        scheduleTone(ctx, { type: "triangle", startFreq: 240, endFreq: 360, durationSec: 0.07, peakGain: peak * 0.45 });
        break;
      case "item_found":
      case "unlock":
        scheduleTone(ctx, { type: "sine", startFreq: 587.33, endFreq: 587.33, durationSec: 0.08, peakGain: peak });
        scheduleTone(ctx, { type: "sine", startFreq: 880, endFreq: 880, delaySec: 0.08, durationSec: 0.09, peakGain: peak });
        scheduleTone(ctx, { type: "sine", startFreq: 1174.66, endFreq: 1318.5, delaySec: 0.17, durationSec: 0.18, peakGain: peak });
        break;
      case "item_throw":
        scheduleTone(ctx, { type: "sine", startFreq: 360, endFreq: 760, durationSec: 0.12, peakGain: peak * 0.7 });
        break;
      case "item_trash":
        scheduleTone(ctx, { type: "triangle", startFreq: 320, endFreq: 160, durationSec: 0.09, peakGain: peak * 0.6 });
        break;
      case "enter_desktop":
        scheduleTone(ctx, { type: "sine", startFreq: 440, endFreq: 740, durationSec: 0.12, peakGain: peak * 0.85 });
        break;
      case "return_app":
        scheduleTone(ctx, { type: "sine", startFreq: 680, endFreq: 420, durationSec: 0.11, peakGain: peak * 0.8 });
        break;
      case "dialog_pop":
        scheduleTone(ctx, { type: "sine", startFreq: 520, endFreq: 680, durationSec: 0.065, peakGain: peak * 0.6 });
        break;
    }
  } catch {
    // Best-effort audio playback
  }
}

export function resetPetAudioContextForTests(): void {
  petAudioCtx = null;
}
