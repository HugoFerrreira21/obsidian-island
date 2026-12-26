import { describe, it, expect } from "vitest";
import { answerPetQuestion } from "../../src/lib/pet/chatEngine";
import { DEFAULT_ROOM_CONFIG, type PetRecord } from "../../src/types/pet";

function makePet(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: "pet-1",
    name: "Mochi",
    species: "cat",
    gender: "female",
    show_gender_accent: true,
    room: { ...DEFAULT_ROOM_CONFIG },
    discovered_foods: {},
    created_at_ms: 1000,
    ...overrides,
  };
}

describe("Sakura Offline Pet Q&A Engine", () => {
  it("answers time/date questions using the provided clock", () => {
    const fixedNow = new Date(2026, 4, 10, 14, 35, 0);
    const reply = answerPetQuestion({
      question: "Quelle heure est-il ?",
      pet: makePet(),
      now: fixedNow,
    });
    expect(reply.text).toContain("14h35");
  });

  it("answers live music questions using the currently playing track", () => {
    const playingReply = answerPetQuestion({
      question: "On écoute quelle musique ?",
      pet: makePet(),
      currentTrack: { title: "Sakura Drops", artist: "Utada", isPlaying: true },
    });
    expect(playingReply.text).toContain("Sakura Drops");
    expect(playingReply.text).toContain("Utada");

    const silentReply = answerPetQuestion({
      question: "Tu entends la musique ?",
      pet: makePet(),
      currentTrack: null,
    });
    expect(silentReply.text.toLowerCase()).toContain("calme");
  });

  it("adapts French gender agreements and species identity cleanly", () => {
    const femaleDragon = makePet({ name: "Sora", species: "dragon", gender: "female" });
    const maleWolf = makePet({ name: "Fenrir", species: "wolf", gender: "male" });

    const r1 = answerPetQuestion({ question: "Qui es-tu ?", pet: femaleDragon });
    expect(r1.text).toContain("Sora");
    expect(r1.text).toContain("femelle");
    expect(r1.text).toContain("voler");

    const r2 = answerPetQuestion({ question: "Qui es-tu ?", pet: maleWolf });
    expect(r2.text).toContain("Fenrir");
    expect(r2.text).toContain("mâle");
    expect(r2.text).toContain("sauter");

    const greetMale = answerPetQuestion({ question: "Bonjour", pet: maleWolf });
    expect(greetMale.text).toContain("fidèle");
  });

  it("answers food preference, jokes and open yes/no questions offline", () => {
    const dog = makePet({ name: "Rex", species: "dog", gender: "male" });
    const foodReply = answerPetQuestion({ question: "Tu as faim ? Tu préfères manger quoi ?", pet: dog });
    expect(foodReply.text).toContain("Biscuit Os");

    const jokeReply = answerPetQuestion({ question: "Raconte une blague", pet: dog, rng: () => 0 });
    expect(jokeReply.text.length).toBeGreaterThan(10);

    const magicReply = answerPetQuestion({
      question: "Est-ce que je devrais faire une pause ?",
      pet: dog,
      rng: () => 0,
    });
    expect(magicReply.text).toContain("OUI");
  });
});
