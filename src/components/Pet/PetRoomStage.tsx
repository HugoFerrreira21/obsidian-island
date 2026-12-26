import { useCallback, useRef, useState } from "react";
import type { PetMood, PetRecord } from "../../types/pet";
import { getRoomDecorOption } from "../../lib/pet/roomCatalog";
import { SpeciesSprite } from "./SpeciesSprite";

export interface PetRoomStageProps {
  pet: PetRecord;
  mood: PetMood;
  glance?: { x: number; y: number };
  speechText?: string | null;
  thrownItemEmoji?: string | null;
  heldItemEmoji?: string | null;
  compact?: boolean;
  isOutside?: boolean;
  reducedMotion?: boolean;
  onPet?: () => void;
  onStageClick?: () => void;
}

const PET_RUB_THRESHOLD_PX = 52;
const PET_COOLDOWN_MS = 650;

/**
 * Renders the companion inside its customizable room (guided zones: wall,
 * floor, bed, left decor, right decor, lighting) with direct mouse-rub petting,
 * thrown toy animation and speech bubble.
 */
export function PetRoomStage({
  pet,
  mood,
  glance = { x: 0, y: 0 },
  speechText = null,
  thrownItemEmoji = null,
  heldItemEmoji = null,
  compact = false,
  isOutside = false,
  reducedMotion = false,
  onPet,
  onStageClick,
}: PetRoomStageProps) {
  const [hearts, setHearts] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const rubAccumRef = useRef(0);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastPetAtRef = useRef(0);

  const wallOpt = getRoomDecorOption(pet.room.wall);
  const floorOpt = getRoomDecorOption(pet.room.floor);
  const bedOpt = getRoomDecorOption(pet.room.bed);
  const leftOpt = getRoomDecorOption(pet.room.decor_left);
  const rightOpt = getRoomDecorOption(pet.room.decor_right);
  const lightOpt = getRoomDecorOption(pet.room.lighting);

  const isDarkWall = pet.room.wall === "starry_night";

  const handlePetPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onPet || isOutside) return;
      const prev = lastPointerRef.current;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (!prev) return;
      const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      rubAccumRef.current += dist;

      const now = Date.now();
      if (rubAccumRef.current >= PET_RUB_THRESHOLD_PX && now - lastPetAtRef.current >= PET_COOLDOWN_MS) {
        rubAccumRef.current = 0;
        lastPetAtRef.current = now;
        const rect = e.currentTarget.getBoundingClientRect();
        const hx = Math.max(12, Math.min(rect.width - 12, e.clientX - rect.left));
        const hy = Math.max(12, Math.min(rect.height - 12, e.clientY - rect.top));
        const id = now + Math.floor(Math.random() * 1000);
        setHearts((cur) => [...cur.slice(-4), { id, x: hx, y: hy }]);
        setTimeout(() => {
          setHearts((cur) => cur.filter((h) => h.id !== id));
        }, 850);
        onPet();
      }
    },
    [isOutside, onPet]
  );

  const handlePetPointerLeave = useCallback(() => {
    lastPointerRef.current = null;
    rubAccumRef.current = 0;
  }, []);

  return (
    <div
      data-testid={compact ? "pet-room-stage-compact" : "pet-room-stage"}
      onClick={onStageClick}
      className={`relative w-full overflow-hidden select-none border border-pink-200/75 ${
        compact ? "h-[118px] rounded-2xl cursor-pointer" : "h-[148px] rounded-2xl"
      }`}
      style={{
        background: wallOpt?.previewColor ?? "linear-gradient(180deg, #FFF5F9 0%, #FCE7F3 100%)",
      }}
    >
      {/* Ambient lighting overlay */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            pet.room.lighting === "fairy_lights"
              ? "radial-gradient(circle at 20% 10%, rgba(253,224,71,0.34), transparent 38%), radial-gradient(circle at 80% 12%, rgba(244,114,182,0.28), transparent 40%)"
              : pet.room.lighting === "aurora_shimmer"
              ? "linear-gradient(125deg, rgba(167,139,250,0.25) 0%, rgba(244,114,182,0.18) 50%, rgba(56,189,248,0.22) 100%)"
              : `radial-gradient(90% 70% at 50% 0%, ${lightOpt?.previewColor ?? "rgba(255,241,200,0.3)"} 0%, transparent 75%)`,
        }}
      />

      {/* Fairy lights garland if selected */}
      {pet.room.lighting === "fairy_lights" && (
        <div className="absolute top-1 inset-x-3 flex items-center justify-between pointer-events-none opacity-90">
          {["#FDE047", "#F472B6", "#38BDF8", "#A78BFA", "#FDE047", "#FB7185"].map((c, idx) => (
            <span
              key={idx}
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: c, boxShadow: `0 0 6px ${c}` }}
            />
          ))}
        </div>
      )}

      {/* Subtle stars on starry wall */}
      {isDarkWall && (
        <div className="absolute inset-x-3 top-2 flex justify-around text-[9px] text-amber-200/80 pointer-events-none">
          <span>✦</span>
          <span>✧</span>
          <span>✦</span>
        </div>
      )}

      {/* Floor strip */}
      <div
        className="absolute bottom-0 inset-x-0 border-t border-pink-300/35"
        style={{
          height: compact ? "34px" : "42px",
          background: floorOpt?.previewColor ?? "linear-gradient(180deg, #FDE8D7 0%, #F5D0B5 100%)",
        }}
      />

      {/* Left Decor */}
      <div
        className={`absolute pointer-events-none ${
          compact ? "left-2 bottom-[22px] text-[18px]" : "left-3.5 bottom-[26px] text-[24px]"
        } drop-shadow-sm`}
        title={leftOpt?.name}
      >
        {leftOpt?.emoji ?? "🌸"}
      </div>

      {/* Right Decor */}
      <div
        className={`absolute pointer-events-none ${
          compact ? "right-2 top-2.5 text-[18px]" : "right-3.5 top-3 text-[24px]"
        } drop-shadow-sm`}
        title={rightOpt?.name}
      >
        {rightOpt?.emoji ?? "🪟"}
      </div>

      {/* Pet Bed / Cushion on the floor */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none border border-white/70 shadow-inner ${
          compact ? "bottom-2 w-[66px] h-[16px]" : "bottom-2.5 w-[96px] h-[22px]"
        }`}
        style={{ backgroundColor: bedOpt?.previewColor ?? "#F9A8D4", opacity: 0.9 }}
        title={bedOpt?.name}
      />

      {/* Speech Bubble */}
      {speechText && !compact && (
        <div
          data-testid="pet-speech-bubble"
          className="absolute top-2 left-1/2 -translate-x-1/2 z-20 max-w-[88%] px-2.5 py-1 rounded-2xl bg-white/95 border border-pink-300/60 shadow-sm text-[10.5px] font-medium text-[#2A1823] text-center leading-snug"
        >
          {speechText}
        </div>
      )}

      {/* Thrown Toy inside room */}
      {thrownItemEmoji && !isOutside && (
        <span
          data-testid="pet-room-thrown-toy"
          className={`absolute right-8 bottom-6 z-20 text-[20px] pointer-events-none ${
            reducedMotion ? "" : "animate-bounce"
          }`}
        >
          {thrownItemEmoji}
        </span>
      )}

      {/* Companion interactive petting zone */}
      <div
        data-testid="pet-petting-zone"
        onPointerMove={handlePetPointerMove}
        onPointerLeave={handlePetPointerLeave}
        className={`absolute left-1/2 -translate-x-1/2 z-10 flex items-center justify-center ${
          compact ? "bottom-2" : "bottom-2.5"
        } ${isOutside ? "opacity-45" : "cursor-grab"}`}
        title={isOutside ? `${pet.name} se promène sur ton bureau` : `Passe la souris sur ${pet.name} pour caresser`}
      >
        {isOutside ? (
          <div className="flex flex-col items-center gap-0.5 px-2.5 py-1.5 rounded-xl bg-white/85 border border-pink-200/80 text-center">
            <span className="text-[14px]">🐾</span>
            <span className="text-[9.5px] font-semibold text-pink-700 leading-tight">
              Sur le bureau
            </span>
          </div>
        ) : (
          <SpeciesSprite
            species={pet.species}
            gender={pet.gender}
            showGenderAccent={pet.show_gender_accent}
            mood={mood}
            glance={glance}
            size={compact ? 66 : 90}
            heldItemEmoji={heldItemEmoji}
            reducedMotion={reducedMotion}
          />
        )}

        {/* Floating petting hearts */}
        {hearts.map((heart) => (
          <span
            key={heart.id}
            data-testid="petting-heart"
            className="absolute text-pink-500 text-[13px] pointer-events-none animate-ping"
            style={{ left: heart.x, top: Math.max(0, heart.y - 16) }}
          >
            ♥
          </span>
        ))}
      </div>
    </div>
  );
}
