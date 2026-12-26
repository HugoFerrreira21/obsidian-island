import type { InventoryItem, PetSpeciesId } from "../../types/pet";
import { getSpeciesDef } from "./speciesCatalog";

const MAX_INVENTORY = 60;

export function pickExpeditionItem(
  species: PetSpeciesId,
  rng: () => number = Math.random,
  nowMs: number = Date.now()
): InventoryItem | null {
  const def = getSpeciesDef(species);
  if (!def.canExplore || def.expeditionLoot.length === 0) {
    return null;
  }
  const idx = Math.min(
    def.expeditionLoot.length - 1,
    Math.max(0, Math.floor(rng() * def.expeditionLoot.length))
  );
  const template = def.expeditionLoot[idx];
  return {
    id: `loot-${species}-${nowMs}-${Math.floor(rng() * 100_000)}`,
    item_key: template.itemKey,
    name: template.name,
    species_origin: species,
    emoji: template.emoji,
    category: template.category,
    found_at_ms: nowMs,
  };
}

export function addInventoryItem(
  inventory: InventoryItem[],
  item: InventoryItem
): InventoryItem[] {
  const next = [item, ...inventory];
  return next.slice(0, MAX_INVENTORY);
}

export function discardInventoryItem(
  inventory: InventoryItem[],
  itemId: string
): InventoryItem[] {
  return inventory.filter((item) => item.id !== itemId);
}

export function describeItemInteraction(
  petName: string,
  species: PetSpeciesId,
  item: InventoryItem
): string {
  const def = getSpeciesDef(species);
  if (item.species_origin === species) {
    return `${petName} adore jouer avec ${item.emoji} ${item.name} !`;
  }
  if (def.canFly) {
    return `${petName} attrape ${item.emoji} ${item.name} en plein vol !`;
  }
  return `${petName} bondit joyeusement après ${item.emoji} ${item.name} !`;
}
