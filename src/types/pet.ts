/**
 * Authoritative TypeScript types for Sakura Island Tamagotchi companions,
 * custom rooms, Refuge, shared inventory, soft progression and desktop mode.
 */

export type PetSpeciesId =
  | "dog"
  | "cat"
  | "dragon"
  | "fox"
  | "bat"
  | "owl"
  | "rabbit"
  | "wolf"
  | "axolotl";

export type PetGender = "male" | "female";

export type FoodReaction = "loved" | "liked" | "disliked";

export type PetMood =
  | "idle"
  | "happy"
  | "petted"
  | "eating"
  | "disgusted"
  | "playing"
  | "sleeping"
  | "flying"
  | "jumping"
  | "exploring"
  | "talking";

export type RoomZone =
  | "wall"
  | "floor"
  | "bed"
  | "decor_left"
  | "decor_right"
  | "lighting";

export interface PetRoomConfig {
  wall: string;
  floor: string;
  bed: string;
  decor_left: string;
  decor_right: string;
  lighting: string;
}

export interface PetRecord {
  id: string;
  name: string;
  species: PetSpeciesId;
  gender: PetGender;
  show_gender_accent: boolean;
  room: PetRoomConfig;
  discovered_foods: Record<string, FoodReaction>;
  created_at_ms: number;
}

export interface InventoryItem {
  id: string;
  item_key: string;
  name: string;
  species_origin: PetSpeciesId | null;
  emoji: string;
  category: string;
  found_at_ms: number;
}

export interface PetStats {
  play_count: number;
  feed_count: number;
  pet_count: number;
  expedition_count: number;
}

export interface SakuraPetStore {
  schema_version: number;
  active_pet_id: string | null;
  pets: PetRecord[];
  inventory: InventoryItem[];
  unlocked_decor_ids: string[];
  unlocked_food_ids: string[];
  stats: PetStats;
}

export interface DesktopExpeditionState {
  active: boolean;
  startedAtMs: number;
  endsAtMs: number;
  edge: "left" | "right" | "top";
}

export interface DesktopPetRuntimeState {
  isOutside: boolean;
  monitorIndex: number;
  expedition: DesktopExpeditionState | null;
  lastFoundItemName: string | null;
}

export type DesktopPetCommand =
  | { type: "recall_to_app" }
  | { type: "start_expedition" }
  | { type: "cancel_expedition" }
  | { type: "throw_item"; item: InventoryItem }
  | { type: "open_pet_question" };

export const DEFAULT_ROOM_CONFIG: PetRoomConfig = {
  wall: "sakura_blush",
  floor: "warm_wood",
  bed: "pink_cushion",
  decor_left: "potted_sakura",
  decor_right: "window_day",
  lighting: "soft_sun",
};

export const DEFAULT_PET_STORE: SakuraPetStore = {
  schema_version: 1,
  active_pet_id: null,
  pets: [],
  inventory: [
    {
      id: "starter-sakura-ball",
      item_key: "sakura_ball",
      name: "Balle Sakura",
      species_origin: null,
      emoji: "🌸",
      category: "toy",
      found_at_ms: 0,
    },
    {
      id: "starter-ribbon",
      item_key: "silk_ribbon",
      name: "Ruban Rose",
      species_origin: null,
      emoji: "🎀",
      category: "toy",
      found_at_ms: 0,
    },
  ],
  unlocked_decor_ids: [],
  unlocked_food_ids: [],
  stats: {
    play_count: 0,
    feed_count: 0,
    pet_count: 0,
    expedition_count: 0,
  },
};
