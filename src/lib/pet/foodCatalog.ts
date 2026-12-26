export interface FoodItem {
  id: string;
  name: string;
  emoji: string;
  description: string;
  starter: boolean;
  /** Cozy points required to unlock if not starter. */
  unlockPoints: number;
}

export const FOOD_CATALOG: FoodItem[] = [
  {
    id: "sakura_mochi",
    name: "Mochi Sakura",
    emoji: "🍡",
    description: "Douceur rose toute moelleuse",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "bone_biscuit",
    name: "Biscuit Os",
    emoji: "🦴",
    description: "Croquant au beurre doux",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "salmon_sushi",
    name: "Sushi Saumon",
    emoji: "🍣",
    description: "Frais et fondant",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "crunchy_carrot",
    name: "Carotte Croquante",
    emoji: "🥕",
    description: "Fraîche du jardin",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "fresh_berries",
    name: "Baies Sucrées",
    emoji: "🍓",
    description: "Fraises et myrtilles de saison",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "sour_lemon",
    name: "Citron Acidulé",
    emoji: "🍋",
    description: "Attention, ça pique la langue !",
    starter: true,
    unlockPoints: 0,
  },
  // Soft-progression unlockable treats
  {
    id: "strawberry_milk",
    name: "Lait Fraise",
    emoji: "🥛",
    description: "Boisson veloutée à la fraise",
    starter: false,
    unlockPoints: 3,
  },
  {
    id: "honey_croissant",
    name: "Croissant Miel",
    emoji: "🥐",
    description: "Doré et encore tiède",
    starter: false,
    unlockPoints: 6,
  },
  {
    id: "spicy_chili",
    name: "Piment Flamme",
    emoji: "🌶️",
    description: "Réservé aux palais courageux",
    starter: false,
    unlockPoints: 9,
  },
  {
    id: "bubble_tea",
    name: "Bubble Tea Rose",
    emoji: "🧋",
    description: "Perles sucrées à la fleur de cerisier",
    starter: false,
    unlockPoints: 12,
  },
  {
    id: "golden_taiyaki",
    name: "Taiyaki Doré",
    emoji: "🐟",
    description: "Gaufre poisson fourrée vanille",
    starter: false,
    unlockPoints: 16,
  },
  {
    id: "star_candy",
    name: "Konpeito Étoile",
    emoji: "🍬",
    description: "Bonbon cristallin qui pétille",
    starter: false,
    unlockPoints: 20,
  },
];

export function getFoodItem(id: string): FoodItem | undefined {
  return FOOD_CATALOG.find((f) => f.id === id);
}
