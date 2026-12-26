import type { PetGender, PetRecord } from "../../types/pet";
import { getFoodItem } from "./foodCatalog";
import { getSpeciesDef } from "./speciesCatalog";

export interface PetChatContext {
  question: string;
  pet: PetRecord;
  now?: Date;
  currentTrack?: {
    title?: string | null;
    artist?: string | null;
    isPlaying?: boolean;
  } | null;
  isOutside?: boolean;
  inventoryCount?: number;
  rng?: () => number;
}

export interface PetChatReply {
  text: string;
  mood: "happy" | "talking" | "playing" | "petted";
}

function g(gender: PetGender, masc: string, fem: string): string {
  return gender === "male" ? masc : fem;
}

function pick<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
  return items[idx];
}

function normalizeQuestion(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const SPECIES_JOKES: Record<string, string[]> = {
  dog: [
    "Que fait un chien quand il n'a plus de Wi-Fi ? Il aboie sur la box ! 🐾",
    "Pourquoi j'adore les os ? Parce que ça ne tombe jamais en panne de batterie ! 🦴",
  ],
  cat: [
    "Pourquoi les chats détestent l'informatique ? À cause des souris trop rapides ! 🐭",
    "Mon activité préférée ? Dormir 18 heures pour préparer ma sieste du soir. 😺",
  ],
  dragon: [
    "Pourquoi un dragon ne mange jamais froid ? Il souffle toujours sur son plat ! 🔥",
    "Un conseil de dragon : garde toujours un cristal rose dans ton inventaire ! 💎",
  ],
  fox: [
    "Qu'est-ce qui est roux, malin et adore bondir sur tes fenêtres ? Moi ! 🦊",
    "Si tu perds tes clés, vérifie près du bureau… j'ai peut-être caché un gland à la place ! 🌰",
  ],
  bat: [
    "Pourquoi je vois tout à l'envers ? Parce que le monde est plus joli la tête en bas ! 🌙",
    "Mon heure préférée ? Dès que les petites étoiles s'allument sur ton écran ! ⭐",
  ],
  owl: [
    "Hou-hou ! Qui est là ? Ton compagnon le plus sage du bureau ! 🦉",
    "Un bon hibou ne rate jamais une notification… même à minuit ! 💌",
  ],
  rabbit: [
    "Pourquoi les lapins ne portent pas de lunettes ? Grâce aux carottes croquantes ! 🥕",
    "Mon secret de forme : 10 grands sauts sur tes fenêtres avant le goûter ! 🐇",
  ],
  wolf: [
    "Aouuu~ Quand la lune brille, même les bugs de ton PC se cachent ! 🐺",
    "Un loup ne s'égare jamais : je connais chaque pixel de ton bureau ! ❄️",
  ],
  axolotl: [
    "Bloup ! Pourquoi je souris tout le temps ? Parce que je suis à côté de toi ! 🌸",
    "Mon super-pouvoir ? Faire des bulles plus vite que ton navigateur ! 🫧",
  ],
};

/**
 * 100% offline, species-flavored & gender-aware French Q&A responder.
 */
export function answerPetQuestion(ctx: PetChatContext): PetChatReply {
  const raw = ctx.question.trim();
  const q = normalizeQuestion(raw);
  const rng = ctx.rng ?? Math.random;
  const now = ctx.now ?? new Date();
  const def = getSpeciesDef(ctx.pet.species);
  const name = ctx.pet.name;
  const gender = ctx.pet.gender;

  if (!q) {
    return {
      text: `Pose-moi une question, je suis ${g(gender, "tout ouïe", "toute ouïe")} ! 🌸`,
      mood: "talking",
    };
  }

  // 1. Time / Date
  if (/(quelle heure|l'heure|heure est|quel jour|la date|aujourd'hui)/.test(q)) {
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const dateLabel = now.toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    const moment =
      now.getHours() < 12
        ? "Belle matinée"
        : now.getHours() < 18
        ? "Bel après-midi"
        : "Douce soirée";
    return {
      text: `Il est ${hh}h${mm} (${dateLabel}). ${moment} avec moi ! 🕒`,
      mood: "talking",
    };
  }

  // 2. Currently playing music (live SMTC context)
  if (/(musique|chanson|ecoute|titre|morceau|spotify|son joue)/.test(q)) {
    if (ctx.currentTrack?.title) {
      const artistPart = ctx.currentTrack.artist ? ` de ${ctx.currentTrack.artist}` : "";
      return {
        text: ctx.currentTrack.isPlaying
          ? `On écoute « ${ctx.currentTrack.title} »${artistPart} ! J'adore le rythme ! 🎵`
          : `« ${ctx.currentTrack.title} »${artistPart} est en pause. Tu veux relancer ? 🎶`,
        mood: "happy",
      };
    }
    return {
      text: `C'est tout calme ici ! Lance une musique et je bougerai en rythme ! 🎧`,
      mood: "talking",
    };
  }

  // 3. Greetings
  if (/^(bonjour|salut|coucou|hello|hey|bonsoir|yo|wesh)\b/.test(q)) {
    return {
      text: `Coucou ! ${def.greetingByGender[gender]}`,
      mood: "happy",
    };
  }

  // 4. Identity / Name / Species / Gender
  if (/(qui es|t'appelles|ton nom|ton prenom|espece|quel animal|garcon|fille|male|femelle)/.test(q)) {
    const genreLabel = gender === "male" ? "un petit mâle" : "une petite femelle";
    const mobility = def.canFly
      ? "je peux voler partout sur tes écrans"
      : "j'adore sauter sur tes fenêtres";
    return {
      text: `Je m'appelle ${name}, je suis ${genreLabel} ${def.label.toLowerCase()} et ${mobility} ! ✨`,
      mood: "happy",
    };
  }

  // 5. Food preferences
  if (/(faim|manger|nourriture|prefere|plat|gouter|miam|friandise)/.test(q)) {
    const lovedId = def.foodPreferences.loved[0];
    const lovedItem = lovedId ? getFoodItem(lovedId) : undefined;
    const hint = lovedItem
      ? `j'adore vraiment ${lovedItem.emoji} ${lovedItem.name}`
      : "j'adore les friandises sucrées";
    return {
      text: `Je n'ai jamais de stress pour manger, mais entre nous, ${hint} !`,
      mood: "happy",
    };
  }

  // 6. Jokes
  if (/(blague|rigole|drole|humour|raconte)/.test(q)) {
    const jokes = SPECIES_JOKES[ctx.pet.species] ?? SPECIES_JOKES.cat;
    return {
      text: pick(jokes, rng),
      mood: "playing",
    };
  }

  // 7. Compliments / Affection
  if (/(mignon|mignonne|beau|belle|adorable|je t'aime|j'adore|bravo|gentil|super|trop bien)/.test(q)) {
    return {
      text: pick(
        [
          `Ohh merci ! Je suis trop ${g(gender, "content", "contente")} d'être ton compagnon ! 💖`,
          `Tu me fais rougir… viens me faire une caresse à la souris ! 🌸`,
          `C'est toi ${g(gender, "le", "la")} meilleur(e) ! Je reste toujours là pour toi ! ✨`,
        ],
        rng
      ),
      mood: "petted",
    };
  }

  // 8. How are you / Mood
  if (/(ca va|comment vas|tu vas bien|humeur|forme|fatigue)/.test(q)) {
    return {
      text: ctx.isOutside
        ? `Super bien ! Je suis ${g(gender, "ravi", "ravie")} de me balader librement sur ton bureau !`
        : `Je vais super bien dans ma pièce ! Je suis ${g(gender, "prêt", "prête")} à jouer ou sortir sur l'écran quand tu veux ! 🌸`,
      mood: "happy",
    };
  }

  // 9. Desktop / Exploration / Inventory / Refuge
  if (/(bureau|sortir|ecran|fenetre|objet|inventaire|explorer|chercher|refuge)/.test(q)) {
    const invCount = ctx.inventoryCount ?? 0;
    if (def.canExplore) {
      return {
        text: `Si tu me fais sortir sur l'écran, je peux vite filer chercher un trésor (jamais longtemps !) — on a déjà ${invCount} objet${invCount > 1 ? "s" : ""} dans l'inventaire ! 🧭`,
        mood: "playing",
      };
    }
    return {
      text: `Moi je préfère rester bien près de toi, mais j'adore jouer avec les ${invCount} objet${invCount > 1 ? "s" : ""} de notre inventaire ! 🎀`,
      mood: "happy",
    };
  }

  // 10. Explicit Yes / No / Choice questions (Magic 8-ball companion feel)
  if (/^(est-ce|dois-je|puis-je|vais-je|peux-tu|tu crois|tu penses|oui ou non)/.test(q)) {
    return {
      text: pick(
        [
          `Mon instinct de ${def.label.toLowerCase()} te dit un grand OUI ! ✨`,
          `Oui, fonce ! Je suis ${g(gender, "persuadé", "persuadée")} que ça va bien se passer ! 🌸`,
          `Hmm… prends une petite pause d'abord, puis réessaie avec le sourire ! 💭`,
          `Carrément ! Et si ça marche, on fête ça avec une friandise ! 🍡`,
          `Pas tout de suite selon mes moustaches… attends le bon moment ! 🌙`,
          `À 100 % oui ! Je te soutiens depuis le haut de l'écran ! 💖`,
        ],
        rng
      ),
      mood: "talking",
    };
  }

  // 11. Advice / Help / Boredom
  if (/(conseil|idee|ennuie|quoi faire|pause|aide)/.test(q)) {
    return {
      text: pick(
        [
          "Et si tu prenais 2 minutes pour boire un verre d'eau et me lancer un jouet ? 💧🌸",
          "Redécore un petit coin de ma pièce ou fais-moi sortir sur le bureau pendant que tu travailles ! ✨",
          "Mets ta chanson préférée, fais-moi une caresse et tout ira mieux ! 🎵",
        ],
        rng
      ),
      mood: "talking",
    };
  }

  // 12. Open-ended '?' questions
  if (raw.endsWith("?")) {
    return {
      text: pick(
        [
          `Mon instinct de ${def.label.toLowerCase()} te dit un grand OUI ! ✨`,
          `Oui, fonce ! Je suis ${g(gender, "persuadé", "persuadée")} que ça va bien se passer ! 🌸`,
          `Hmm… prends une petite pause d'abord, puis réessaie avec le sourire ! 💭`,
          `Carrément ! Et si ça marche, on fête ça avec une friandise ! 🍡`,
          `Pas tout de suite selon mes moustaches… attends le bon moment ! 🌙`,
          `À 100 % oui ! Je te soutiens depuis le haut de l'écran ! 💖`,
        ],
        rng
      ),
      mood: "talking",
    };
  }

  // 12. Warm conversational fallback
  return {
    text: pick(
      [
        `Intéressant ! En tant que ${def.label.toLowerCase()}, je trouve que ça mérite au moins une caresse ! 🌸`,
        `Je t'écoute attentivement ! Tu veux jouer, me nourrir ou me faire sortir sur l'écran ? ✨`,
        `Noté dans mon petit carnet de ${name} ! N'hésite pas si tu as une vraie question (avec un « ? ») ! 💬`,
        `Je suis toujours ${g(gender, "heureux", "heureuse")} de papoter avec toi ! 💖`,
      ],
      rng
    ),
    mood: "talking",
  };
}
