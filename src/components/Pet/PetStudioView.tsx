import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DesktopPetRuntimeState,
  InventoryItem,
  PetGender,
  PetMood,
  PetRecord,
  PetSpeciesId,
  RoomZone,
  SakuraPetStore,
} from "../../types/pet";
import { FOOD_CATALOG, getFoodItem } from "../../lib/pet/foodCatalog";
import { describeItemInteraction } from "../../lib/pet/inventory";
import {
  getNextUnlockMilestone,
  isDecorUnlocked,
  isFoodUnlocked,
  type UnlockReward,
} from "../../lib/pet/progression";
import {
  getRoomDecorByZone,
  ROOM_ZONE_LABELS,
} from "../../lib/pet/roomCatalog";
import { getSpeciesDef } from "../../lib/pet/speciesCatalog";
import { answerPetQuestion } from "../../lib/pet/chatEngine";
import {
  playPetInteractionSound,
  playSpeciesVoice,
  type PetSoundOptions,
} from "../../lib/pet/petSound";
import { PetAdoptionWizard } from "./PetAdoptionWizard";
import { PetRoomStage } from "./PetRoomStage";
import { SpeciesSprite } from "./SpeciesSprite";

type StudioSubTab = "live" | "feed" | "inventory" | "room" | "refuge";

const ROOM_ZONES: RoomZone[] = [
  "wall",
  "floor",
  "bed",
  "decor_left",
  "decor_right",
  "lighting",
];

export interface PetStudioViewProps {
  store: SakuraPetStore;
  activePet: PetRecord | null;
  refugePets: PetRecord[];
  lastUnlocks: UnlockReward[];
  onClearLastUnlocks: () => void;
  desktopState: DesktopPetRuntimeState;
  glance?: { x: number; y: number };
  currentTrack?: {
    title?: string | null;
    artist?: string | null;
    isPlaying?: boolean;
  } | null;
  soundOptions: PetSoundOptions;
  reducedMotion?: boolean;
  onToggleSoundMute: () => void;
  onBackToApp: () => void;
  onClose: () => void;
  onDragStart?: (e: React.PointerEvent) => void;
  onAdoptPet: (params: {
    name: string;
    species: PetSpeciesId;
    gender: PetGender;
    showGenderAccent?: boolean;
  }) => Promise<PetRecord>;
  onSelectFromRefuge: (petId: string) => Promise<void>;
  onSendToRefuge: () => Promise<void>;
  onRenamePet: (petId: string, nextName: string) => Promise<void>;
  onUpdatePetGender: (
    petId: string,
    gender: PetGender,
    showGenderAccent?: boolean
  ) => Promise<void>;
  onUpdateRoom: (zone: RoomZone, decorId: string) => Promise<void>;
  onFeedPet: (foodId: string) => Promise<"loved" | "liked" | "disliked" | null>;
  onPetAction: () => Promise<void>;
  onPlayAction: () => Promise<void>;
  onDiscardInventoryItem: (itemId: string) => Promise<void>;
  onToggleDesktopMode: () => void;
  onStartExpedition: () => void;
  onCancelExpedition: () => void;
  onThrowItemOnDesktop: (item: InventoryItem) => void;
}

export function PetStudioView({
  store,
  activePet,
  refugePets,
  lastUnlocks,
  onClearLastUnlocks,
  desktopState,
  glance,
  currentTrack,
  soundOptions,
  reducedMotion = false,
  onToggleSoundMute,
  onBackToApp,
  onClose,
  onDragStart,
  onAdoptPet,
  onSelectFromRefuge,
  onSendToRefuge,
  onRenamePet,
  onUpdatePetGender,
  onUpdateRoom,
  onFeedPet,
  onPetAction,
  onPlayAction,
  onDiscardInventoryItem,
  onToggleDesktopMode,
  onStartExpedition,
  onCancelExpedition,
  onThrowItemOnDesktop,
}: PetStudioViewProps) {
  const [subTab, setSubTab] = useState<StudioSubTab>("live");
  const [showAdoption, setShowAdoption] = useState(false);
  const [mood, setMood] = useState<PetMood>("idle");
  const [speechText, setSpeechText] = useState<string | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const [thrownToyEmoji, setThrownToyEmoji] = useState<string | null>(null);
  const [activeRoomZone, setActiveRoomZone] = useState<RoomZone>("wall");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  const moodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
      if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
    };
  }, []);

  const flashMood = useCallback((nextMood: PetMood, durationMs = 2400) => {
    setMood(nextMood);
    if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
    moodTimerRef.current = setTimeout(() => setMood("idle"), durationMs);
  }, []);

  const say = useCallback((message: string, durationMs = 4500) => {
    setSpeechText(message);
    if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
    speechTimerRef.current = setTimeout(() => setSpeechText(null), durationMs);
  }, []);

  useEffect(() => {
    if (lastUnlocks.length === 0) return;
    playPetInteractionSound("unlock", soundOptions);
    const label = lastUnlocks.map((u) => `${u.emoji} ${u.name}`).join(", ");
    say(`Nouveau déblocage cosy : ${label} !`, 5000);
    const t = setTimeout(() => onClearLastUnlocks(), 4500);
    return () => clearTimeout(t);
  }, [lastUnlocks, onClearLastUnlocks, say, soundOptions]);

  const milestone = useMemo(() => getNextUnlockMilestone(store), [store]);

  const handlePetMouseRub = useCallback(() => {
    if (!activePet) return;
    flashMood("petted", 1800);
    playPetInteractionSound("pet", soundOptions);
    void onPetAction();
  }, [activePet, flashMood, onPetAction, soundOptions]);

  const handleFeed = useCallback(
    async (foodId: string) => {
      if (!activePet) return;
      const food = getFoodItem(foodId);
      const reaction = await onFeedPet(foodId);
      if (!reaction || !food) return;

      if (reaction === "loved") {
        flashMood("eating", 2200);
        playPetInteractionSound("eat_loved", soundOptions);
        say(`Miam !! ${activePet.name} adore ${food.emoji} ${food.name} ! 💖`);
      } else if (reaction === "disliked") {
        flashMood("disgusted", 2200);
        playPetInteractionSound("eat_disliked", soundOptions);
        say(`Beurk ! ${activePet.name} n'aime pas trop ${food.emoji} ${food.name}… 😖`);
      } else {
        flashMood("eating", 1800);
        playPetInteractionSound("eat_liked", soundOptions);
        say(`Miam, ${food.emoji} ${food.name} c'est bon ! 😊`);
      }
      setSubTab("live");
    },
    [activePet, flashMood, onFeedPet, say, soundOptions]
  );

  const handleQuickPlay = useCallback(async () => {
    if (!activePet) return;
    flashMood("playing", 2200);
    setThrownToyEmoji("🎾");
    setTimeout(() => setThrownToyEmoji(null), 2000);
    playSpeciesVoice(activePet.species, activePet.gender, soundOptions);
    playPetInteractionSound("jump", soundOptions);
    await onPlayAction();
    say(`${activePet.name} s'amuse comme un petit fou ! 🎾`);
  }, [activePet, flashMood, onPlayAction, say, soundOptions]);

  const handleUseInventoryItem = useCallback(
    async (item: InventoryItem) => {
      if (!activePet) return;
      playPetInteractionSound("item_throw", soundOptions);
      await onPlayAction();
      if (desktopState.isOutside) {
        onThrowItemOnDesktop(item);
        say(`${item.emoji} ${item.name} lancé sur le bureau !`);
      } else {
        flashMood("playing", 2400);
        setThrownToyEmoji(item.emoji);
        setTimeout(() => setThrownToyEmoji(null), 2400);
        say(describeItemInteraction(activePet.name, activePet.species, item));
        setSubTab("live");
      }
    },
    [
      activePet,
      desktopState.isOutside,
      flashMood,
      onPlayAction,
      onThrowItemOnDesktop,
      say,
      soundOptions,
    ]
  );

  const handleAskQuestion = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!activePet) return;
      const trimmed = questionInput.trim();
      if (!trimmed) return;
      const reply = answerPetQuestion({
        question: trimmed,
        pet: activePet,
        currentTrack,
        isOutside: desktopState.isOutside,
        inventoryCount: store.inventory.length,
      });
      setQuestionInput("");
      flashMood(reply.mood, 2800);
      playPetInteractionSound("dialog_pop", soundOptions);
      playSpeciesVoice(activePet.species, activePet.gender, soundOptions);
      say(reply.text, 6000);
    },
    [
      activePet,
      currentTrack,
      desktopState.isOutside,
      flashMood,
      questionInput,
      say,
      soundOptions,
      store.inventory.length,
    ]
  );

  const handleCommitRename = useCallback(async () => {
    if (!activePet) return;
    const clean = nameDraft.trim();
    if (clean) {
      await onRenamePet(activePet.id, clean);
    }
    setEditingName(false);
  }, [activePet, nameDraft, onRenamePet]);

  const isOnboardingOrAdoption = showAdoption || !activePet;
  const activeSpeciesDef = activePet ? getSpeciesDef(activePet.species) : null;
  const isExploring = Boolean(desktopState.expedition?.active);

  return (
    <div
      data-testid="pet-studio-view"
      className="flex flex-col flex-1 min-h-0 text-[#2A1823] select-none"
    >
      {/* Top Drag Handle */}
      <div
        className="group w-full flex items-center justify-center -mt-1 pt-0.5 pb-1 cursor-default"
        onPointerDown={onDragStart}
        title="Glisser pour déplacer Sakura Island"
      >
        <div className="w-10 h-1 rounded-full bg-pink-300/70 group-hover:bg-pink-400 transition-colors" />
      </div>

      {/* Top Navigation & Companion Controls */}
      <div
        className="flex items-center justify-between gap-1.5 mb-2 flex-shrink-0"
        onPointerDown={(e) => {
          if (!(e.target as HTMLElement).closest("button, input")) {
            onDragStart?.(e);
          }
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            data-testid="pet-back-to-app-btn"
            onClick={onBackToApp}
            className="px-2 py-1 rounded-full bg-pink-100/85 hover:bg-pink-200/85 border border-pink-300/50 text-[10.5px] font-semibold text-pink-800 transition-colors cursor-pointer flex-shrink-0"
            title="Revenir à Musique & Notifs"
          >
            ← App
          </button>

          {activePet && !showAdoption && (
            <div className="flex items-center gap-1 min-w-0">
              {editingName ? (
                <input
                  type="text"
                  data-testid="pet-rename-input"
                  value={nameDraft}
                  maxLength={28}
                  autoFocus
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => void handleCommitRename()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleCommitRename();
                    if (e.key === "Escape") setEditingName(false);
                  }}
                  className="w-[104px] px-2 py-0.5 rounded-lg bg-white border border-pink-400 text-[11.5px] font-bold text-[#2A1823] focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  data-testid="pet-name-btn"
                  onClick={() => {
                    setNameDraft(activePet.name);
                    setEditingName(true);
                  }}
                  className="text-[12.5px] font-bold text-[#2A1823] hover:text-pink-600 truncate cursor-pointer"
                  title="Cliquer pour renommer"
                >
                  {activePet.name}
                </button>
              )}

              <button
                type="button"
                data-testid="pet-gender-toggle-btn"
                onClick={() =>
                  void onUpdatePetGender(
                    activePet.id,
                    activePet.gender === "female" ? "male" : "female"
                  )
                }
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border ${
                  activePet.gender === "female"
                    ? "bg-pink-100 text-pink-600 border-pink-300/60"
                    : "bg-sky-100 text-sky-600 border-sky-300/60"
                }`}
                title="Basculer Mâle / Femelle"
              >
                {activePet.gender === "female" ? "♀" : "♂"}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {activePet && !showAdoption && (
            <button
              type="button"
              data-testid="studio-toggle-desktop-btn"
              onClick={onToggleDesktopMode}
              className={`px-2 py-1 rounded-full text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                desktopState.isOutside
                  ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 border-emerald-400/45"
                  : "bg-pink-500 hover:bg-pink-600 text-white border-pink-500"
              }`}
              title={
                desktopState.isOutside
                  ? "Remettre l'animal dans l'application"
                  : "Faire sortir l'animal sur l'écran (multi-écrans)"
              }
            >
              {desktopState.isOutside ? "🏠 Rentrer" : "🖥️ Sortir"}
            </button>
          )}

          <button
            type="button"
            data-testid="pet-sound-mute-btn"
            onClick={onToggleSoundMute}
            className="w-6 h-6 rounded-full bg-white/80 hover:bg-pink-100 border border-pink-200/80 flex items-center justify-center text-[11px] cursor-pointer"
            aria-label={soundOptions.enabled === false ? "Activer les bruitages" : "Couper les bruitages"}
            title={soundOptions.enabled === false ? "Bruitages coupés" : "Bruitages actifs"}
          >
            {soundOptions.enabled === false ? "🔇" : "🔊"}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer Sakura Island"
            className="w-6 h-6 rounded-full bg-white/80 hover:bg-pink-100 border border-pink-200/80 flex items-center justify-center text-[#5A354D] hover:text-[#2A1823] text-[11px] font-bold cursor-pointer"
          >
            ×
          </button>
        </div>
      </div>

      {/* Onboarding / Adoption Wizard OR Full Studio */}
      {isOnboardingOrAdoption ? (
        <div className="flex flex-col flex-1 min-h-0">
          {!activePet && refugePets.length > 0 && !showAdoption ? (
            <div className="flex flex-col flex-1 min-h-0 gap-2">
              <div className="rounded-2xl bg-white/85 border border-pink-200 p-3 text-center">
                <p className="text-[12px] font-semibold text-[#2A1823]">
                  Tous tes compagnons se reposent au Refuge 🌸
                </p>
                <p className="text-[10px] text-[#6B4A5F] mt-0.5">
                  Rappelle-en un ci-dessous ou adopte un nouvel ami !
                </p>
                <button
                  type="button"
                  data-testid="open-adoption-from-empty-btn"
                  onClick={() => setShowAdoption(true)}
                  className="mt-2 px-3 py-1 rounded-full bg-pink-500 hover:bg-pink-600 text-white text-[11px] font-semibold cursor-pointer"
                >
                  + Adopter un nouvel animal
                </button>
              </div>
              <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-1.5">
                {refugePets.map((rp) => (
                  <button
                    key={rp.id}
                    type="button"
                    data-testid={`refuge-recall-${rp.id}`}
                    onClick={() => void onSelectFromRefuge(rp.id)}
                    className="flex items-center gap-2 p-2 rounded-xl bg-white/85 hover:bg-pink-50 border border-pink-200/80 text-left cursor-pointer"
                  >
                    <SpeciesSprite species={rp.species} gender={rp.gender} size={38} reducedMotion={true} />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold truncate">{rp.name}</div>
                      <div className="text-[9.5px] text-pink-700">{getSpeciesDef(rp.species).label}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <PetAdoptionWizard
              canCancel={Boolean(activePet) || refugePets.length > 0}
              onCancel={() => setShowAdoption(false)}
              onAdopt={async (params) => {
                const adopted = await onAdoptPet(params);
                setShowAdoption(false);
                setSubTab("live");
                playSpeciesVoice(adopted.species, adopted.gender, soundOptions);
                say(getSpeciesDef(adopted.species).greetingByGender[adopted.gender], 5000);
              }}
            />
          )}
        </div>
      ) : (
        <>
          {/* Studio Sub-Tabs */}
          <div
            className="flex items-center gap-1 p-0.5 rounded-full bg-pink-100/75 border border-pink-200/80 mb-2 flex-shrink-0"
            role="tablist"
            aria-label="Sections du compagnon"
          >
            {(
              [
                { id: "live", label: "🌸 Vivre" },
                { id: "feed", label: "🍡 Nourrir" },
                { id: "inventory", label: `🎒 Sac (${store.inventory.length})` },
                { id: "room", label: "🛋️ Pièce" },
                { id: "refuge", label: `🏡 Refuge (${refugePets.length})` },
              ] as Array<{ id: StudioSubTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={subTab === t.id}
                data-testid={`pet-subtab-${t.id}`}
                onClick={() => setSubTab(t.id)}
                className={`flex-1 py-1 px-1.5 rounded-full text-[10px] font-semibold transition-all cursor-pointer truncate ${
                  subTab === t.id
                    ? "bg-white text-pink-700 shadow-sm border border-pink-200/70"
                    : "text-[#6B4A5F] hover:text-[#2A1823]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Sub-Tab Content */}
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {subTab === "live" && (
              <div className="flex flex-col flex-1 min-h-0 gap-2">
                <PetRoomStage
                  pet={activePet}
                  mood={mood}
                  glance={glance}
                  speechText={speechText}
                  thrownItemEmoji={thrownToyEmoji}
                  isOutside={desktopState.isOutside}
                  reducedMotion={reducedMotion}
                  onPet={handlePetMouseRub}
                />

                {/* Care & Expedition Action Row */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    data-testid="pet-action-pet-btn"
                    onClick={handlePetMouseRub}
                    className="flex-1 py-1 rounded-xl bg-pink-100/90 hover:bg-pink-200/80 border border-pink-300/60 text-[10.5px] font-semibold text-pink-800 cursor-pointer"
                  >
                    💖 Caresser
                  </button>
                  <button
                    type="button"
                    data-testid="pet-action-play-btn"
                    onClick={() => void handleQuickPlay()}
                    className="flex-1 py-1 rounded-xl bg-amber-100/85 hover:bg-amber-200/80 border border-amber-300/60 text-[10.5px] font-semibold text-amber-900 cursor-pointer"
                  >
                    🎾 Jouer
                  </button>
                  {activeSpeciesDef?.canExplore && (
                    <button
                      type="button"
                      data-testid="pet-action-explore-btn"
                      onClick={isExploring ? onCancelExpedition : onStartExpedition}
                      className={`flex-1 py-1 rounded-xl border text-[10.5px] font-semibold cursor-pointer ${
                        isExploring
                          ? "bg-rose-500 text-white border-rose-500 animate-pulse"
                          : "bg-sky-100/85 hover:bg-sky-200/80 border-sky-300/60 text-sky-900"
                      }`}
                      title={
                        isExploring
                          ? "Rappeler immédiatement ton animal"
                          : "Envoyer chercher un objet hors-écran (8-15 s max)"
                      }
                    >
                      {isExploring ? "↩ Rappeler" : "🧭 Chercher"}
                    </button>
                  )}
                </div>

                {/* Offline Q&A Input */}
                <form onSubmit={handleAskQuestion} className="flex items-center gap-1.5 flex-shrink-0">
                  <input
                    type="text"
                    data-testid="pet-question-input"
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    placeholder={`Pose une question à ${activePet.name}...`}
                    aria-label={`Poser une question à ${activePet.name}`}
                    className="flex-1 px-2.5 py-1.5 rounded-xl bg-white/90 border border-pink-200 text-[11px] text-[#2A1823] placeholder:text-pink-400 focus:outline-none focus:border-pink-500"
                  />
                  <button
                    type="submit"
                    data-testid="pet-question-submit"
                    className="px-3 py-1.5 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Demander
                  </button>
                </form>
              </div>
            )}

            {subTab === "feed" && (
              <div className="flex flex-col flex-1 min-h-0 gap-1.5">
                <div className="flex items-center justify-between text-[10px] text-[#6B4A5F] px-0.5">
                  <span>Découvre les plats préférés de {activePet.name}</span>
                  <span>
                    {milestone.nextLabel
                      ? `Prochain bonus : ${milestone.points}/${milestone.nextAt}`
                      : "Tout débloqué 🌸"}
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto grid grid-cols-3 gap-1.5 pr-0.5">
                  {FOOD_CATALOG.map((food) => {
                    const unlocked = isFoodUnlocked(store, food.id);
                    const discovered = activePet.discovered_foods[food.id];
                    return (
                      <button
                        key={food.id}
                        type="button"
                        disabled={!unlocked}
                        data-testid={`food-item-${food.id}`}
                        onClick={() => void handleFeed(food.id)}
                        className={`flex flex-col items-center justify-between p-2 rounded-xl border text-center transition-all ${
                          unlocked
                            ? "bg-white/90 hover:bg-pink-50 border-pink-200/80 cursor-pointer"
                            : "bg-pink-50/40 border-pink-200/40 opacity-60 cursor-not-allowed"
                        }`}
                      >
                        <span className="text-[20px]">{unlocked ? food.emoji : "🔒"}</span>
                        <span className="text-[10px] font-semibold text-[#2A1823] leading-tight mt-0.5">
                          {food.name}
                        </span>
                        <span className="text-[8.5px] font-medium mt-0.5">
                          {!unlocked
                            ? `${food.unlockPoints} pts cosy`
                            : discovered === "loved"
                            ? "💖 Adoré"
                            : discovered === "disliked"
                            ? "😖 Beurk"
                            : discovered === "liked"
                            ? "😊 Aimé"
                            : "À goûter"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {subTab === "inventory" && (
              <div className="flex flex-col flex-1 min-h-0 gap-1.5">
                <div className="flex items-center justify-between text-[10px] text-[#6B4A5F] px-0.5">
                  <span>Inventaire partagé ({store.inventory.length} objets)</span>
                  <span>Jouer avec ou jeter</span>
                </div>
                {store.inventory.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-2xl bg-white/75 border border-pink-200/70 text-center p-4">
                    <span className="text-[24px] mb-1">🎒</span>
                    <p className="text-[11px] font-semibold text-[#2A1823]">Inventaire vide</p>
                    <p className="text-[10px] text-[#6B4A5F] mt-0.5">
                      Envoie un compagnon explorateur chercher des trésors !
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-1.5 pr-0.5">
                    {store.inventory.map((item) => (
                      <div
                        key={item.id}
                        data-testid={`inventory-item-${item.id}`}
                        className="flex items-center justify-between gap-1.5 p-2 rounded-xl bg-white/90 border border-pink-200/80"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[19px] flex-shrink-0">{item.emoji}</span>
                          <div className="min-w-0">
                            <div className="text-[10.5px] font-bold text-[#2A1823] truncate">
                              {item.name}
                            </div>
                            <div className="text-[8.5px] text-[#6B4A5F] truncate">
                              {item.species_origin
                                ? `Trouvé (${getSpeciesDef(item.species_origin).label})`
                                : "Jouet Sakura"}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            data-testid={`inventory-use-${item.id}`}
                            onClick={() => void handleUseInventoryItem(item)}
                            className="px-1.5 py-1 rounded-lg bg-pink-100 hover:bg-pink-200 text-[9.5px] font-semibold text-pink-800 cursor-pointer"
                            title="Lancer / jouer avec"
                          >
                            Jouer
                          </button>
                          <button
                            type="button"
                            data-testid={`inventory-trash-${item.id}`}
                            onClick={() => {
                              playPetInteractionSound("item_trash", soundOptions);
                              void onDiscardInventoryItem(item.id);
                            }}
                            className="px-1.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-[9.5px] text-rose-600 cursor-pointer"
                            aria-label={`Jeter ${item.name}`}
                            title="Jeter définitivement"
                          >
                            🗑️
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {subTab === "room" && (
              <div className="flex flex-col flex-1 min-h-0 gap-1.5">
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 flex-shrink-0">
                  {ROOM_ZONES.map((zone) => (
                    <button
                      key={zone}
                      type="button"
                      data-testid={`room-zone-${zone}`}
                      onClick={() => setActiveRoomZone(zone)}
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border cursor-pointer whitespace-nowrap ${
                        activeRoomZone === zone
                          ? "bg-pink-500 text-white border-pink-500"
                          : "bg-white/80 text-[#6B4A5F] border-pink-200 hover:bg-pink-50"
                      }`}
                    >
                      {ROOM_ZONE_LABELS[zone]}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5 overflow-y-auto flex-1 pr-0.5">
                  {getRoomDecorByZone(activeRoomZone).map((opt) => {
                    const unlocked = isDecorUnlocked(store, opt.id);
                    const isEquipped = activePet.room[activeRoomZone] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!unlocked}
                        data-testid={`room-decor-${opt.id}`}
                        onClick={() => {
                          playPetInteractionSound("dialog_pop", soundOptions);
                          void onUpdateRoom(activeRoomZone, opt.id);
                        }}
                        className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all ${
                          isEquipped
                            ? "bg-pink-100/95 border-pink-500 shadow-sm"
                            : unlocked
                            ? "bg-white/90 hover:bg-pink-50 border-pink-200/80 cursor-pointer"
                            : "bg-pink-50/40 border-pink-200/40 opacity-60 cursor-not-allowed"
                        }`}
                      >
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[15px] border border-pink-200/70 flex-shrink-0"
                          style={{ background: opt.previewColor }}
                        >
                          {unlocked ? opt.emoji : "🔒"}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10.5px] font-bold text-[#2A1823] truncate">
                            {opt.name}
                          </div>
                          <div className="text-[8.5px] text-[#6B4A5F]">
                            {isEquipped
                              ? "✓ Installé"
                              : unlocked
                              ? "Disponible"
                              : `Débloque à ${opt.unlockPoints} pts`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="text-[9.5px] text-[#6B4A5F] text-center bg-white/70 rounded-lg py-1 border border-pink-200/60">
                  Pièce sauvegardée pour <strong>{activePet.name}</strong> ·{" "}
                  {milestone.nextLabel
                    ? `Prochain bonus (${milestone.nextLabel}) : ${milestone.points}/${milestone.nextAt} pts`
                    : "Toutes les décos débloquées ! 🌸"}
                </div>
              </div>
            )}

            {subTab === "refuge" && (
              <div className="flex flex-col flex-1 min-h-0 gap-2">
                <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/85 border border-pink-200/80 flex-shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <SpeciesSprite
                      species={activePet.species}
                      gender={activePet.gender}
                      size={34}
                      reducedMotion={true}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold truncate">
                        {activePet.name} (Actif)
                      </div>
                      <div className="text-[9px] text-[#6B4A5F]">
                        Sa pièce est toujours sauvegardée au Refuge
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      data-testid="refuge-retire-active-btn"
                      onClick={() => void onSendToRefuge()}
                      className="px-2 py-1 rounded-lg bg-pink-100 hover:bg-pink-200 text-[9.5px] font-semibold text-pink-800 cursor-pointer"
                    >
                      Au Refuge
                    </button>
                    <button
                      type="button"
                      data-testid="refuge-adopt-new-btn"
                      onClick={() => setShowAdoption(true)}
                      className="px-2 py-1 rounded-lg bg-pink-500 hover:bg-pink-600 text-[9.5px] font-semibold text-white cursor-pointer"
                    >
                      + Adopter
                    </button>
                  </div>
                </div>

                {refugePets.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-2xl bg-white/75 border border-pink-200/70 text-center p-3">
                    <span className="text-[22px] mb-1">🏡</span>
                    <p className="text-[11px] font-semibold text-[#2A1823]">
                      Le Refuge est tout calme
                    </p>
                    <p className="text-[9.5px] text-[#6B4A5F] mt-0.5">
                      Quand tu changes ou dégages un animal, il attend ici avec sa pièce et tu peux le rappeler quand tu veux !
                    </p>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-1.5 pr-0.5">
                    {refugePets.map((rp) => (
                      <div
                        key={rp.id}
                        data-testid={`refuge-card-${rp.id}`}
                        className="flex items-center justify-between gap-1.5 p-2 rounded-xl bg-white/90 border border-pink-200/80"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <SpeciesSprite
                            species={rp.species}
                            gender={rp.gender}
                            showGenderAccent={rp.show_gender_accent}
                            size={34}
                            reducedMotion={true}
                          />
                          <div className="min-w-0">
                            <div className="text-[10.5px] font-bold truncate">
                              {rp.name}{" "}
                              <span className={rp.gender === "female" ? "text-pink-500" : "text-sky-500"}>
                                {rp.gender === "female" ? "♀" : "♂"}
                              </span>
                            </div>
                            <div className="text-[8.5px] text-[#6B4A5F] truncate">
                              {getSpeciesDef(rp.species).label}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`refuge-recall-${rp.id}`}
                          onClick={async () => {
                            await onSelectFromRefuge(rp.id);
                            playSpeciesVoice(rp.species, rp.gender, soundOptions);
                            setSubTab("live");
                          }}
                          className="px-2 py-1 rounded-lg bg-pink-500 hover:bg-pink-600 text-white text-[9.5px] font-semibold cursor-pointer flex-shrink-0"
                        >
                          Appeler
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
