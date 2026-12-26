import type { PetMood, PetRecord } from "../../types/pet";
import { getSpeciesDef } from "../../lib/pet/speciesCatalog";
import { PetRoomStage } from "./PetRoomStage";

export interface PetMiniCardProps {
  pet: PetRecord | null;
  mood: PetMood;
  glance?: { x: number; y: number };
  isOutside: boolean;
  isExploring?: boolean;
  reducedMotion?: boolean;
  onOpenFullPetView: () => void;
  onToggleDesktopMode: () => void;
  onPet: () => void;
}

/**
 * Compact left-side animal window displayed alongside Musique/Notifications
 * whenever the user clicks the top pill body. Clicking it expands into the full
 * Tamagotchi view replacing the app.
 */
export function PetMiniCard({
  pet,
  mood,
  glance,
  isOutside,
  isExploring = false,
  reducedMotion = false,
  onOpenFullPetView,
  onToggleDesktopMode,
  onPet,
}: PetMiniCardProps) {
  if (!pet) {
    return (
      <div
        data-testid="pet-mini-card"
        className="w-[144px] flex-shrink-0 flex flex-col items-center justify-center gap-2 p-2.5 rounded-2xl bg-gradient-to-b from-white/85 to-pink-50/85 border border-pink-200/75 text-center"
      >
        <span className="text-[26px]">🌸</span>
        <p className="text-[11px] font-semibold text-[#2A1823] leading-tight">
          Choisis ton compagnon !
        </p>
        <button
          type="button"
          data-testid="mini-card-adopt-btn"
          onClick={onOpenFullPetView}
          className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-pink-500 hover:bg-pink-600 text-white shadow-sm transition-colors cursor-pointer"
        >
          Adopter
        </button>
      </div>
    );
  }

  const def = getSpeciesDef(pet.species);

  return (
    <div
      data-testid="pet-mini-card"
      className="w-[144px] flex-shrink-0 flex flex-col justify-between gap-1.5 p-2 rounded-2xl bg-gradient-to-b from-white/88 to-pink-50/80 border border-pink-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
    >
      {/* Header: Pet Name + Gender */}
      <div className="flex items-center justify-between gap-1 min-w-0">
        <button
          type="button"
          data-testid="mini-card-open-pet-btn"
          onClick={onOpenFullPetView}
          className="flex items-center gap-1 min-w-0 text-left cursor-pointer group"
          title={`Ouvrir la vue complète de ${pet.name}`}
        >
          <span className="text-[11.5px] font-bold text-[#2A1823] group-hover:text-pink-600 truncate transition-colors">
            {pet.name}
          </span>
          <span
            className={`text-[10px] font-bold flex-shrink-0 ${
              pet.gender === "female" ? "text-pink-500" : "text-sky-500"
            }`}
          >
            {pet.gender === "female" ? "♀" : "♂"}
          </span>
        </button>
        <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-pink-100 text-pink-700 truncate">
          {def.label}
        </span>
      </div>

      {/* Compact Room Preview (mouse-pettable & click-to-expand) */}
      <PetRoomStage
        pet={pet}
        mood={mood}
        glance={glance}
        compact={true}
        isOutside={isOutside}
        reducedMotion={reducedMotion}
        onPet={onPet}
        onStageClick={onOpenFullPetView}
      />

      {/* Quick Actions: Open Studio / Pop Out on Desktop */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="mini-card-toggle-desktop-btn"
          onClick={(e) => {
            e.stopPropagation();
            onToggleDesktopMode();
          }}
          className={`flex-1 py-1 px-1.5 rounded-xl text-[10px] font-semibold transition-colors cursor-pointer truncate border ${
            isOutside
              ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 border-emerald-400/40"
              : "bg-pink-500/12 hover:bg-pink-500/20 text-pink-700 border-pink-300/50"
          }`}
          title={
            isOutside
              ? `Remettre ${pet.name} dans l'application`
              : `Faire sortir ${pet.name} sur l'écran`
          }
        >
          {isExploring ? "🧭 Rappeler" : isOutside ? "🏠 Rentrer" : "🖥️ Sortir"}
        </button>

        <button
          type="button"
          onClick={onOpenFullPetView}
          className="w-6 h-6 rounded-xl bg-white hover:bg-pink-100/80 border border-pink-200/80 flex items-center justify-center text-pink-600 text-[11px] cursor-pointer transition-colors"
          aria-label="Ouvrir la vue complète de l'animal"
          title="Agrandir"
        >
          ⤢
        </button>
      </div>
    </div>
  );
}
