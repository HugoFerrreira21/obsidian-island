import type { FoodReaction, PetGender, PetSpeciesId } from "../../types/pet";

export type EyePupilShape = "round" | "slit" | "wide" | "starry";

export interface ExpeditionLootTemplate {
  itemKey: string;
  name: string;
  emoji: string;
  category: string;
}

export interface SpeciesPalette {
  bodyPrimary: string;
  bodySecondary: string;
  belly: string;
  earInner: string;
  eyeIris: string;
  eyeSclera: string;
  cheekBlush: string;
  accent: string;
  wingColor?: string;
}

export interface SpeciesDefinition {
  id: PetSpeciesId;
  label: string;
  tagline: string;
  canFly: boolean;
  /** Jump height capability in logical pixels (higher = jumps on taller windows). */
  jumpPower: number;
  /** Horizontal speed in logical px/sec. */
  walkSpeed: number;
  /** Whether this species can leave the outer screen edge on short item expeditions. */
  canExplore: boolean;
  eyePupilShape: EyePupilShape;
  palette: SpeciesPalette;
  expeditionLoot: ExpeditionLootTemplate[];
  foodPreferences: {
    loved: string[];
    disliked: string[];
  };
  soundSignature: {
    baseFreqHz: number;
    endFreqHz: number;
    waveform: OscillatorType;
    pattern: "bark" | "meow" | "flame" | "yip" | "chirp" | "hoot" | "squeak" | "howl" | "bloop";
  };
  greetingByGender: Record<PetGender, string>;
}

export const SPECIES_CATALOG: Record<PetSpeciesId, SpeciesDefinition> = {
  dog: {
    id: "dog",
    label: "Chien",
    tagline: "Loyal, joueur & roi des os",
    canFly: false,
    jumpPower: 260,
    walkSpeed: 108,
    canExplore: true,
    eyePupilShape: "round",
    palette: {
      bodyPrimary: "#E8A96B",
      bodySecondary: "#C67D3E",
      belly: "#FFF3E2",
      earInner: "#F5B5B5",
      eyeIris: "#5B3418",
      eyeSclera: "#FFFFFF",
      cheekBlush: "#FDA4AF",
      accent: "#EC4899",
    },
    expeditionLoot: [
      { itemKey: "golden_bone", name: "Os Doré", emoji: "🦴", category: "treasure" },
      { itemKey: "tennis_ball", name: "Balle Rebonds", emoji: "🎾", category: "toy" },
      { itemKey: "lucky_stick", name: "Bâton Chanceux", emoji: "🪵", category: "toy" },
    ],
    foodPreferences: {
      loved: ["bone_biscuit", "honey_croissant", "sakura_mochi"],
      disliked: ["sour_lemon", "spicy_chili"],
    },
    soundSignature: { baseFreqHz: 320, endFreqHz: 480, waveform: "triangle", pattern: "bark" },
    greetingByGender: {
      male: "Wouf ! Je suis prêt à courir et te rapporter des os !",
      female: "Wouf ! Je suis prête à jouer et te rapporter des trésors !",
    },
  },
  cat: {
    id: "cat",
    label: "Chat",
    tagline: "Agile, malin & sauteur de fenêtres",
    canFly: false,
    jumpPower: 430,
    walkSpeed: 112,
    canExplore: true,
    eyePupilShape: "slit",
    palette: {
      bodyPrimary: "#FFE4EE",
      bodySecondary: "#F9A8D4",
      belly: "#FFFFFF",
      earInner: "#F472B6",
      eyeIris: "#10B981",
      eyeSclera: "#F0FDF4",
      cheekBlush: "#FB7185",
      accent: "#EC4899",
    },
    expeditionLoot: [
      { itemKey: "plush_mouse", name: "Petite Souris", emoji: "🐭", category: "toy" },
      { itemKey: "pink_yarn", name: "Pelote de Laine", emoji: "🧶", category: "toy" },
      { itemKey: "silk_feather", name: "Plume Douce", emoji: "🪶", category: "treasure" },
    ],
    foodPreferences: {
      loved: ["salmon_sushi", "strawberry_milk", "golden_taiyaki"],
      disliked: ["sour_lemon", "spicy_chili"],
    },
    soundSignature: { baseFreqHz: 540, endFreqHz: 740, waveform: "sine", pattern: "meow" },
    greetingByGender: {
      male: "Miaou~ Je suis ravi de m'installer en haut de ton écran !",
      female: "Miaou~ Je suis ravie de ronronner près de toi !",
    },
  },
  dragon: {
    id: "dragon",
    label: "Dragon",
    tagline: "Ailé, flamboyant & chasseur de gemmes",
    canFly: true,
    jumpPower: 480,
    walkSpeed: 126,
    canExplore: true,
    eyePupilShape: "slit",
    palette: {
      bodyPrimary: "#FB7185",
      bodySecondary: "#E11D48",
      belly: "#FEF08A",
      earInner: "#FDE047",
      eyeIris: "#F59E0B",
      eyeSclera: "#FEF9C3",
      cheekBlush: "#F43F5E",
      accent: "#F59E0B",
      wingColor: "#FDA4AF",
    },
    expeditionLoot: [
      { itemKey: "rose_crystal", name: "Cristal Rose", emoji: "💎", category: "treasure" },
      { itemKey: "warm_ember", name: "Braise Tiède", emoji: "🔥", category: "treasure" },
      { itemKey: "dragon_scale", name: "Écaille Irisée", emoji: "✨", category: "treasure" },
    ],
    foodPreferences: {
      loved: ["spicy_chili", "star_candy", "golden_taiyaki"],
      disliked: ["crunchy_carrot", "fresh_berries"],
    },
    soundSignature: { baseFreqHz: 210, endFreqHz: 360, waveform: "sawtooth", pattern: "flame" },
    greetingByGender: {
      male: "Grrr~ Je suis prêt à survoler tes fenêtres tel un grand dragon !",
      female: "Grrr~ Je suis prête à veiller sur ton écran depuis les airs !",
    },
  },
  fox: {
    id: "fox",
    label: "Renard",
    tagline: "Espiègle, rapide & bondissant",
    canFly: false,
    jumpPower: 395,
    walkSpeed: 122,
    canExplore: true,
    eyePupilShape: "slit",
    palette: {
      bodyPrimary: "#FB923C",
      bodySecondary: "#EA580C",
      belly: "#FFF7ED",
      earInner: "#FED7AA",
      eyeIris: "#D97706",
      eyeSclera: "#FFFFFF",
      cheekBlush: "#FDA4AF",
      accent: "#F97316",
    },
    expeditionLoot: [
      { itemKey: "autumn_leaf", name: "Feuille d'Érable", emoji: "🍁", category: "treasure" },
      { itemKey: "golden_acorn", name: "Gland Doré", emoji: "🌰", category: "treasure" },
      { itemKey: "forest_bell", name: "Grelot Sylvestre", emoji: "🔔", category: "toy" },
    ],
    foodPreferences: {
      loved: ["fresh_berries", "honey_croissant", "sakura_mochi"],
      disliked: ["sour_lemon"],
    },
    soundSignature: { baseFreqHz: 590, endFreqHz: 860, waveform: "triangle", pattern: "yip" },
    greetingByGender: {
      male: "Yip ! Je suis curieux de découvrir tout ce que tu fais ici !",
      female: "Yip ! Je suis curieuse d'explorer ton bureau avec toi !",
    },
  },
  bat: {
    id: "bat",
    label: "Chauve-souris",
    tagline: "Ailée, nocturne & amie des étoiles",
    canFly: true,
    jumpPower: 460,
    walkSpeed: 120,
    canExplore: true,
    eyePupilShape: "starry",
    palette: {
      bodyPrimary: "#A78BFA",
      bodySecondary: "#7C3AED",
      belly: "#F5F3FF",
      earInner: "#F472B6",
      eyeIris: "#EC4899",
      eyeSclera: "#FFF1F2",
      cheekBlush: "#F9A8D4",
      accent: "#A855F7",
      wingColor: "#C4B5FD",
    },
    expeditionLoot: [
      { itemKey: "moon_charm", name: "Breloque Lune", emoji: "🌙", category: "treasure" },
      { itemKey: "glow_star", name: "Étoile Brillante", emoji: "⭐", category: "treasure" },
      { itemKey: "night_berry", name: "Fruit Nocturne", emoji: "🫐", category: "toy" },
    ],
    foodPreferences: {
      loved: ["fresh_berries", "star_candy", "sakura_mochi"],
      disliked: ["bone_biscuit", "salmon_sushi"],
    },
    soundSignature: { baseFreqHz: 920, endFreqHz: 1380, waveform: "sine", pattern: "chirp" },
    greetingByGender: {
      male: "Kii~ Je suis content de voltiger dans ce ciel tout rose !",
      female: "Kii~ Je suis contente de voltiger autour de toi !",
    },
  },
  owl: {
    id: "owl",
    label: "Chouette",
    tagline: "Ailée, sage & messagère dorée",
    canFly: true,
    jumpPower: 460,
    walkSpeed: 110,
    canExplore: true,
    eyePupilShape: "wide",
    palette: {
      bodyPrimary: "#D6B59C",
      bodySecondary: "#9A7459",
      belly: "#FFFBF5",
      earInner: "#FDE68A",
      eyeIris: "#F59E0B",
      eyeSclera: "#FEF3C7",
      cheekBlush: "#FBCFE8",
      accent: "#D97706",
      wingColor: "#C49A7C",
    },
    expeditionLoot: [
      { itemKey: "secret_letter", name: "Lettre Secrète", emoji: "💌", category: "treasure" },
      { itemKey: "golden_quill", name: "Plume Dorée", emoji: "🪶", category: "treasure" },
      { itemKey: "tiny_key", name: "Clé Mystère", emoji: "🗝️", category: "treasure" },
    ],
    foodPreferences: {
      loved: ["fresh_berries", "honey_croissant", "star_candy"],
      disliked: ["spicy_chili", "sour_lemon"],
    },
    soundSignature: { baseFreqHz: 370, endFreqHz: 290, waveform: "sine", pattern: "hoot" },
    greetingByGender: {
      male: "Hou-hou ! Je suis prêt à veiller sagement sur tes fenêtres.",
      female: "Hou-hou ! Je suis prête à t'accompagner et te porter conseil.",
    },
  },
  rabbit: {
    id: "rabbit",
    label: "Lapin",
    tagline: "Doux, casanier & champion des grands sauts",
    canFly: false,
    jumpPower: 440,
    walkSpeed: 116,
    canExplore: false,
    eyePupilShape: "round",
    palette: {
      bodyPrimary: "#FFFFFF",
      bodySecondary: "#FBCFE8",
      belly: "#FFF5F9",
      earInner: "#F472B6",
      eyeIris: "#EC4899",
      eyeSclera: "#FFFFFF",
      cheekBlush: "#FDA4AF",
      accent: "#F472B6",
    },
    expeditionLoot: [],
    foodPreferences: {
      loved: ["crunchy_carrot", "fresh_berries", "sakura_mochi"],
      disliked: ["salmon_sushi", "spicy_chili"],
    },
    soundSignature: { baseFreqHz: 680, endFreqHz: 940, waveform: "sine", pattern: "squeak" },
    greetingByGender: {
      male: "Hop hop ! Je suis trop heureux de bondir près de toi !",
      female: "Hop hop ! Je suis trop heureuse de sautiller avec toi !",
    },
  },
  wolf: {
    id: "wolf",
    label: "Loup",
    tagline: "Protecteur, fier & chasseur lunaire",
    canFly: false,
    jumpPower: 380,
    walkSpeed: 124,
    canExplore: true,
    eyePupilShape: "slit",
    palette: {
      bodyPrimary: "#94A3B8",
      bodySecondary: "#64748B",
      belly: "#F8FAFC",
      earInner: "#F9A8D4",
      eyeIris: "#38BDF8",
      eyeSclera: "#F0F9FF",
      cheekBlush: "#FDA4AF",
      accent: "#0EA5E9",
    },
    expeditionLoot: [
      { itemKey: "moonstone", name: "Pierre de Lune", emoji: "🔮", category: "treasure" },
      { itemKey: "ancient_bone", name: "Os Ancien", emoji: "🦴", category: "treasure" },
      { itemKey: "frost_crystal", name: "Cristal Polaire", emoji: "❄️", category: "treasure" },
    ],
    foodPreferences: {
      loved: ["bone_biscuit", "salmon_sushi", "golden_taiyaki"],
      disliked: ["sour_lemon", "crunchy_carrot"],
    },
    soundSignature: { baseFreqHz: 280, endFreqHz: 420, waveform: "triangle", pattern: "howl" },
    greetingByGender: {
      male: "Aouuu~ Je suis fidèle au poste, toujours prêt à explorer !",
      female: "Aouuu~ Je suis fidèle au poste, je veille sur ton bureau !",
    },
  },
  axolotl: {
    id: "axolotl",
    label: "Axolotl",
    tagline: "Souriant, casanier & fan de bulles",
    canFly: false,
    jumpPower: 220,
    walkSpeed: 88,
    canExplore: false,
    eyePupilShape: "round",
    palette: {
      bodyPrimary: "#FBCFE8",
      bodySecondary: "#F472B6",
      belly: "#FFF1F2",
      earInner: "#EC4899",
      eyeIris: "#1E1B4B",
      eyeSclera: "#FFFFFF",
      cheekBlush: "#FB7185",
      accent: "#EC4899",
    },
    expeditionLoot: [],
    foodPreferences: {
      loved: ["salmon_sushi", "bubble_tea", "strawberry_milk"],
      disliked: ["spicy_chili", "bone_biscuit"],
    },
    soundSignature: { baseFreqHz: 420, endFreqHz: 690, waveform: "sine", pattern: "bloop" },
    greetingByGender: {
      male: "Bloup ! Je suis ravi de sourire juste là à côté de toi !",
      female: "Bloup ! Je suis ravie de faire des bulles avec toi !",
    },
  },
};

export const SPECIES_LIST: SpeciesDefinition[] = Object.values(SPECIES_CATALOG);

export function getSpeciesDef(species: PetSpeciesId): SpeciesDefinition {
  return SPECIES_CATALOG[species] ?? SPECIES_CATALOG.cat;
}

export function getFoodReactionForSpecies(
  species: PetSpeciesId,
  foodId: string
): FoodReaction {
  const def = getSpeciesDef(species);
  if (def.foodPreferences.loved.includes(foodId)) return "loved";
  if (def.foodPreferences.disliked.includes(foodId)) return "disliked";
  return "liked";
}
