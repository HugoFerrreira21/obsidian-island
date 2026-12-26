import type { PetStats, SakuraPetStore } from "../../types/pet";
import { FOOD_CATALOG } from "./foodCatalog";
import { ROOM_DECOR_CATALOG } from "./roomCatalog";

export interface UnlockReward {
  kind: "food" | "decor";
  id: string;
  name: string;
  emoji: string;
}

/**
 * Computes cozy progression points from all non-punitive interactions.
 * Both explorer species and homebody species (Rabbit, Axolotl) earn points
 * effortlessly through playing, petting, feeding, and optional expeditions.
 */
export function computeCozyPoints(stats: PetStats): number {
  return (
    Math.max(0, stats.play_count) * 2 +
    Math.max(0, stats.pet_count) +
    Math.max(0, stats.feed_count) +
    Math.max(0, stats.expedition_count) * 2
  );
}

export function isFoodUnlocked(store: SakuraPetStore, foodId: string): boolean {
  const item = FOOD_CATALOG.find((f) => f.id === foodId);
  if (!item) return false;
  if (item.starter) return true;
  if (store.unlocked_food_ids.includes(foodId)) return true;
  return computeCozyPoints(store.stats) >= item.unlockPoints;
}

export function isDecorUnlocked(store: SakuraPetStore, decorId: string): boolean {
  const item = ROOM_DECOR_CATALOG.find((d) => d.id === decorId);
  if (!item) return false;
  if (item.starter) return true;
  if (store.unlocked_decor_ids.includes(decorId)) return true;
  return computeCozyPoints(store.stats) >= item.unlockPoints;
}

/**
 * Evaluates whether current stats unlock any newly reached bonus treats or
 * room decorations, returning the updated store and any fresh rewards to
 * celebrate with a soft toast/chime.
 */
export function applySoftProgressionUnlocks(store: SakuraPetStore): {
  nextStore: SakuraPetStore;
  newlyUnlocked: UnlockReward[];
} {
  const points = computeCozyPoints(store.stats);
  const unlockedFoods = new Set(store.unlocked_food_ids);
  const unlockedDecors = new Set(store.unlocked_decor_ids);
  const newlyUnlocked: UnlockReward[] = [];

  for (const food of FOOD_CATALOG) {
    if (!food.starter && points >= food.unlockPoints && !unlockedFoods.has(food.id)) {
      unlockedFoods.add(food.id);
      newlyUnlocked.push({
        kind: "food",
        id: food.id,
        name: food.name,
        emoji: food.emoji,
      });
    }
  }

  for (const decor of ROOM_DECOR_CATALOG) {
    if (!decor.starter && points >= decor.unlockPoints && !unlockedDecors.has(decor.id)) {
      unlockedDecors.add(decor.id);
      newlyUnlocked.push({
        kind: "decor",
        id: decor.id,
        name: decor.name,
        emoji: decor.emoji,
      });
    }
  }

  if (newlyUnlocked.length === 0) {
    return { nextStore: store, newlyUnlocked };
  }

  return {
    nextStore: {
      ...store,
      unlocked_food_ids: Array.from(unlockedFoods),
      unlocked_decor_ids: Array.from(unlockedDecors),
    },
    newlyUnlocked,
  };
}

export function getNextUnlockMilestone(store: SakuraPetStore): {
  points: number;
  nextAt: number | null;
  nextLabel: string | null;
} {
  const points = computeCozyPoints(store.stats);
  const pending = [
    ...FOOD_CATALOG.filter((f) => !isFoodUnlocked(store, f.id)).map((f) => ({
      at: f.unlockPoints,
      label: `${f.emoji} ${f.name}`,
    })),
    ...ROOM_DECOR_CATALOG.filter((d) => !isDecorUnlocked(store, d.id)).map((d) => ({
      at: d.unlockPoints,
      label: `${d.emoji} ${d.name}`,
    })),
  ].sort((a, b) => a.at - b.at);

  if (pending.length === 0) {
    return { points, nextAt: null, nextLabel: null };
  }
  return { points, nextAt: pending[0].at, nextLabel: pending[0].label };
}
