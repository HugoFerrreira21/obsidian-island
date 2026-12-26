import { useState } from "react";
import type { PetGender, PetSpeciesId } from "../../types/pet";
import { SPECIES_LIST } from "../../lib/pet/speciesCatalog";
import { SpeciesSprite } from "./SpeciesSprite";

const NAME_SUGGESTIONS = ["Mochi", "Sakura", "Yuki", "Noisette", "Kitsu", "Pêche", "Lune", "Sora"];

export interface PetAdoptionWizardProps {
  canCancel?: boolean;
  onAdopt: (params: {
    name: string;
    species: PetSpeciesId;
    gender: PetGender;
    showGenderAccent: boolean;
  }) => void;
  onCancel?: () => void;
}

export function PetAdoptionWizard({
  canCancel = false,
  onAdopt,
  onCancel,
}: PetAdoptionWizardProps) {
  const [species, setSpecies] = useState<PetSpeciesId>("cat");
  const [gender, setGender] = useState<PetGender>("female");
  const [showGenderAccent, setShowGenderAccent] = useState(true);
  const [name, setName] = useState("Mochi");

  const selectedDef = SPECIES_LIST.find((s) => s.id === species) ?? SPECIES_LIST[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAdopt({
      name: name.trim() || "Mochi",
      species,
      gender,
      showGenderAccent,
    });
  };

  return (
    <form
      data-testid="pet-adoption-wizard"
      onSubmit={handleSubmit}
      className="flex flex-col flex-1 min-h-0 gap-2 text-[#2A1823]"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-bold text-[#2A1823] leading-tight">
            🌸 Adopter un compagnon
          </h2>
          <p className="text-[10px] text-[#6B4A5F]">
            Sans barre d&apos;affection ni mort — change quand tu veux !
          </p>
        </div>
        {canCancel && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-pink-100/80 hover:bg-pink-200/80 text-pink-700 cursor-pointer"
          >
            Retour
          </button>
        )}
      </div>

      {/* 9-species colorful grid */}
      <div
        className="grid grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 max-h-[142px]"
        role="radiogroup"
        aria-label="Choisir une espèce"
      >
        {SPECIES_LIST.map((sp) => {
          const isSelected = sp.id === species;
          return (
            <button
              key={sp.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`adopt-species-${sp.id}`}
              onClick={() => setSpecies(sp.id)}
              className={`flex items-center gap-1.5 p-1.5 rounded-xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? "bg-pink-100/90 border-pink-400 shadow-sm"
                  : "bg-white/80 hover:bg-pink-50/80 border-pink-200/60"
              }`}
            >
              <SpeciesSprite
                species={sp.id}
                gender={gender}
                showGenderAccent={showGenderAccent}
                size={34}
                reducedMotion={true}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[10.5px] font-bold text-[#2A1823] truncate">
                  {sp.label}
                </div>
                <div className="text-[8.5px] font-medium text-pink-700/80 truncate">
                  {sp.canFly ? "🪽 Vole" : "🐾 Sol"}
                  {sp.canExplore ? " · 🧭" : ""}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected species detail + Gender + Name */}
      <div className="rounded-2xl bg-white/85 border border-pink-200/80 p-2 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="font-semibold text-pink-700 truncate">
            {selectedDef.label} — {selectedDef.tagline}
          </span>
          <div className="inline-flex rounded-full bg-pink-100/70 p-0.5 border border-pink-200/80 flex-shrink-0">
            <button
              type="button"
              data-testid="adopt-gender-female"
              onClick={() => setGender("female")}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                gender === "female"
                  ? "bg-pink-500 text-white"
                  : "text-pink-700 hover:bg-pink-200/50"
              }`}
            >
              ♀ Femelle
            </button>
            <button
              type="button"
              data-testid="adopt-gender-male"
              onClick={() => setGender("male")}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                gender === "male"
                  ? "bg-sky-500 text-white"
                  : "text-sky-700 hover:bg-sky-100"
              }`}
            >
              ♂ Mâle
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            data-testid="adopt-name-input"
            value={name}
            maxLength={28}
            onChange={(e) => setName(e.target.value)}
            placeholder="Donne un prénom..."
            aria-label="Nom de l'animal"
            className="flex-1 px-2.5 py-1 rounded-xl bg-pink-50/70 border border-pink-200 text-[11.5px] font-semibold text-[#2A1823] placeholder:text-pink-400 focus:outline-none focus:border-pink-500"
          />
          <button
            type="button"
            onClick={() => {
              const next =
                NAME_SUGGESTIONS[
                  (NAME_SUGGESTIONS.indexOf(name) + 1) % NAME_SUGGESTIONS.length
                ];
              setName(next);
            }}
            className="px-2 py-1 rounded-xl bg-pink-100/80 hover:bg-pink-200/80 text-[10px] font-semibold text-pink-700 cursor-pointer"
            title="Idée de prénom"
          >
            🎲
          </button>
          <label className="inline-flex items-center gap-1 text-[9.5px] text-[#6B4A5F] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showGenderAccent}
              onChange={(e) => setShowGenderAccent(e.target.checked)}
              className="accent-pink-500"
            />
            <span>Accessoire</span>
          </label>
        </div>
      </div>

      <button
        type="submit"
        data-testid="adopt-confirm-btn"
        className="w-full py-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-400 hover:from-pink-600 hover:to-rose-500 text-white text-[12px] font-bold shadow-sm transition-all cursor-pointer"
      >
        Accueillir {name.trim() || "Mochi"} 🌸
      </button>
    </form>
  );
}
