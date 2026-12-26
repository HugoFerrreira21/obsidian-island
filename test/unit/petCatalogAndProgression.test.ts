import { describe, it, expect } from "vitest";
import {
  SPECIES_LIST,
  getSpeciesDef,
  getFoodReactionForSpecies,
} from "../../src/lib/pet/speciesCatalog";
import { FOOD_CATALOG } from "../../src/lib/pet/foodCatalog";
import { ROOM_DECOR_CATALOG } from "../../src/lib/pet/roomCatalog";
import {
  applySoftProgressionUnlocks,
  computeCozyPoints,
  isDecorUnlocked,
  isFoodUnlocked,
} from "../../src/lib/pet/progression";
import { DEFAULT_PET_STORE, type SakuraPetStore } from "../../src/types/pet";

describe("Sakura Pet Catalog & Soft Progression", () => {
  it("defines all 9 requested species with accurate flight and exploration flags", () => {
    const ids = SPECIES_LIST.map((s) => s.id).sort();
    expect(ids).toEqual([
      "axolotl",
      "bat",
      "cat",
      "dog",
      "dragon",
      "fox",
      "owl",
      "rabbit",
      "wolf",
    ]);

    const flyers = SPECIES_LIST.filter((s) => s.canFly).map((s) => s.id).sort();
    expect(flyers).toEqual(["bat", "dragon", "owl"]);

    const homebodies = SPECIES_LIST.filter((s) => !s.canExplore).map((s) => s.id).sort();
    expect(homebodies).toEqual(["axolotl", "rabbit"]);

    for (const sp of SPECIES_LIST) {
      if (sp.canExplore) {
        expect(sp.expeditionLoot.length).toBeGreaterThanOrEqual(3);
      } else {
        expect(sp.expeditionLoot.length).toBe(0);
      }
    }
  });

  it("distinguishes species food preferences (loved / liked / disliked)", () => {
    expect(getFoodReactionForSpecies("dog", "bone_biscuit")).toBe("loved");
    expect(getFoodReactionForSpecies("dog", "sour_lemon")).toBe("disliked");
    expect(getFoodReactionForSpecies("cat", "salmon_sushi")).toBe("loved");
    expect(getFoodReactionForSpecies("dragon", "spicy_chili")).toBe("loved");
    expect(getFoodReactionForSpecies("rabbit", "crunchy_carrot")).toBe("loved");
    expect(getFoodReactionForSpecies("axolotl", "sakura_mochi")).toBe("liked");
    expect(getSpeciesDef("cat").jumpPower).toBeGreaterThan(getSpeciesDef("dog").jumpPower);
  });

  it("unlocks bonus treats & decor equitably via play/petting/feeding even without expeditions", () => {
    const start: SakuraPetStore = {
      ...DEFAULT_PET_STORE,
      stats: { play_count: 0, feed_count: 0, pet_count: 0, expedition_count: 0 },
    };
    expect(computeCozyPoints(start.stats)).toBe(0);
    expect(isFoodUnlocked(start, "sakura_mochi")).toBe(true);
    expect(isFoodUnlocked(start, "star_candy")).toBe(false);
    expect(isDecorUnlocked(start, "sakura_blush")).toBe(true);
    expect(isDecorUnlocked(start, "aurora_shimmer")).toBe(false);

    // Homebody species (Rabbit / Axolotl) with 0 expeditions can still unlock everything
    const playedStore: SakuraPetStore = {
      ...start,
      stats: { play_count: 8, feed_count: 5, pet_count: 4, expedition_count: 0 },
    };
    expect(computeCozyPoints(playedStore.stats)).toBe(25);

    const { nextStore, newlyUnlocked } = applySoftProgressionUnlocks(playedStore);
    expect(newlyUnlocked.length).toBeGreaterThan(0);

    for (const food of FOOD_CATALOG) {
      expect(isFoodUnlocked(nextStore, food.id)).toBe(true);
    }
    for (const decor of ROOM_DECOR_CATALOG) {
      expect(isDecorUnlocked(nextStore, decor.id)).toBe(true);
    }
  });
});
