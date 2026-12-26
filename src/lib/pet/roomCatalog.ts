import type { RoomZone } from "../../types/pet";

export interface RoomDecorOption {
  id: string;
  zone: RoomZone;
  name: string;
  emoji: string;
  previewColor: string;
  starter: boolean;
  unlockPoints: number;
}

export const ROOM_ZONE_LABELS: Record<RoomZone, string> = {
  wall: "Mur",
  floor: "Sol",
  bed: "Panier",
  decor_left: "Déco G.",
  decor_right: "Déco D.",
  lighting: "Lumière",
};

export const ROOM_DECOR_CATALOG: RoomDecorOption[] = [
  // Walls
  {
    id: "sakura_blush",
    zone: "wall",
    name: "Rose Sakura",
    emoji: "🌸",
    previewColor: "linear-gradient(180deg, #FFF5F9 0%, #FCE7F3 100%)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "cloud_cream",
    zone: "wall",
    name: "Nuage Crème",
    emoji: "☁️",
    previewColor: "linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "pastel_mint",
    zone: "wall",
    name: "Menthe Douce",
    emoji: "🍃",
    previewColor: "linear-gradient(180deg, #F0FDF4 0%, #DCFCE7 100%)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "lavender_dream",
    zone: "wall",
    name: "Rêve Lavande",
    emoji: "🪻",
    previewColor: "linear-gradient(180deg, #FAF5FF 0%, #EDE9FE 100%)",
    starter: false,
    unlockPoints: 5,
  },
  {
    id: "starry_night",
    zone: "wall",
    name: "Ciel Étoilé",
    emoji: "🌌",
    previewColor: "linear-gradient(180deg, #312E81 0%, #6D28D9 65%, #EC4899 100%)",
    starter: false,
    unlockPoints: 14,
  },

  // Floors
  {
    id: "warm_wood",
    zone: "floor",
    name: "Parquet Clair",
    emoji: "🪵",
    previewColor: "linear-gradient(180deg, #FDE8D7 0%, #F5D0B5 100%)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "white_marble",
    zone: "floor",
    name: "Marbre Blanc",
    emoji: "🤍",
    previewColor: "linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "pink_tatami",
    zone: "floor",
    name: "Tapis Pétale",
    emoji: "🎀",
    previewColor: "linear-gradient(180deg, #FBCFE8 0%, #F9A8D4 100%)",
    starter: false,
    unlockPoints: 4,
  },
  {
    id: "meadow_rug",
    zone: "floor",
    name: "Prairie Douce",
    emoji: "🌿",
    previewColor: "linear-gradient(180deg, #BBF7D0 0%, #86EFAC 100%)",
    starter: false,
    unlockPoints: 11,
  },

  // Beds
  {
    id: "pink_cushion",
    zone: "bed",
    name: "Coussin Rose",
    emoji: "🛋️",
    previewColor: "#F9A8D4",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "wicker_basket",
    zone: "bed",
    name: "Panier Osier",
    emoji: "🧺",
    previewColor: "#E6B88A",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "cloud_bed",
    zone: "bed",
    name: "Lit Nuage",
    emoji: "☁️",
    previewColor: "#E0F2FE",
    starter: false,
    unlockPoints: 7,
  },
  {
    id: "royal_pillow",
    zone: "bed",
    name: "Coussin Royal",
    emoji: "👑",
    previewColor: "#FDE047",
    starter: false,
    unlockPoints: 18,
  },

  // Left Decor
  {
    id: "potted_sakura",
    zone: "decor_left",
    name: "Bonsaï Sakura",
    emoji: "🌸",
    previewColor: "#F472B6",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "bookshelf",
    zone: "decor_left",
    name: "Étagère Cosy",
    emoji: "📚",
    previewColor: "#FB923C",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "crystal_tree",
    zone: "decor_left",
    name: "Arbre Cristal",
    emoji: "💎",
    previewColor: "#A855F7",
    starter: false,
    unlockPoints: 8,
  },
  {
    id: "plush_tower",
    zone: "decor_left",
    name: "Coin Peluches",
    emoji: "🧸",
    previewColor: "#FBBF24",
    starter: false,
    unlockPoints: 15,
  },

  // Right Decor
  {
    id: "window_day",
    zone: "decor_right",
    name: "Fenêtre Jour",
    emoji: "🪟",
    previewColor: "#BAE6FD",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "food_bowl",
    zone: "decor_right",
    name: "Gamelle Rose",
    emoji: "🥣",
    previewColor: "#F472B6",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "paper_lantern",
    zone: "decor_right",
    name: "Lanterne Sakura",
    emoji: "🏮",
    previewColor: "#FB7185",
    starter: false,
    unlockPoints: 10,
  },
  {
    id: "moon_window",
    zone: "decor_right",
    name: "Fenêtre Lune",
    emoji: "🌙",
    previewColor: "#818CF8",
    starter: false,
    unlockPoints: 17,
  },

  // Lighting
  {
    id: "soft_sun",
    zone: "lighting",
    name: "Lumière Matin",
    emoji: "☀️",
    previewColor: "rgba(255, 241, 200, 0.35)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "sakura_glow",
    zone: "lighting",
    name: "Halo Sakura",
    emoji: "🌷",
    previewColor: "rgba(244, 114, 182, 0.25)",
    starter: true,
    unlockPoints: 0,
  },
  {
    id: "fairy_lights",
    zone: "lighting",
    name: "Guirlande Fée",
    emoji: "✨",
    previewColor: "rgba(253, 224, 71, 0.32)",
    starter: false,
    unlockPoints: 6,
  },
  {
    id: "aurora_shimmer",
    zone: "lighting",
    name: "Aurore Boréale",
    emoji: "🌈",
    previewColor: "rgba(167, 139, 250, 0.30)",
    starter: false,
    unlockPoints: 19,
  },
];

export function getRoomDecorByZone(zone: RoomZone): RoomDecorOption[] {
  return ROOM_DECOR_CATALOG.filter((item) => item.zone === zone);
}

export function getRoomDecorOption(id: string): RoomDecorOption | undefined {
  return ROOM_DECOR_CATALOG.find((item) => item.id === id);
}
