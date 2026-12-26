import type { PetGender, PetMood, PetSpeciesId } from "../../types/pet";
import { getSpeciesDef } from "../../lib/pet/speciesCatalog";
import { mapGlanceToPupilPixels } from "./SpeciesEyes";

export interface SpeciesSpriteProps {
  species: PetSpeciesId;
  gender: PetGender;
  showGenderAccent?: boolean;
  mood?: PetMood;
  glance?: { x: number; y: number };
  facing?: "left" | "right";
  size?: number;
  heldItemEmoji?: string | null;
  reducedMotion?: boolean;
  className?: string;
}

/**
 * Full-color articulated SVG companion renderer for all 9 Sakura Island species.
 * Crisp at any DPI (from compact pill mini-card to multi-monitor desktop roaming).
 */
export function SpeciesSprite({
  species,
  gender,
  showGenderAccent = true,
  mood = "idle",
  glance = { x: 0, y: 0 },
  facing = "right",
  size = 96,
  heldItemEmoji = null,
  reducedMotion = false,
  className = "",
}: SpeciesSpriteProps) {
  const def = getSpeciesDef(species);
  const p = def.palette;
  const pupil = mapGlanceToPupilPixels(
    facing === "left" ? -glance.x : glance.x,
    glance.y,
    2.6,
    2.1
  );

  const isFlying = mood === "flying" || (def.canFly && mood === "exploring");
  const isHappy = mood === "happy" || mood === "petted" || mood === "playing";
  const isSleeping = mood === "sleeping";
  const isDisgusted = mood === "disgusted";
  const isEating = mood === "eating";
  const isTalking = mood === "talking";
  const isJumping = mood === "jumping";

  const animClass = reducedMotion
    ? ""
    : isFlying
    ? "animate-[bounce_1.3s_ease-in-out_infinite]"
    : isJumping || mood === "playing"
    ? "animate-[bounce_0.55s_ease-in-out_infinite]"
    : isEating
    ? "animate-[pulse_0.45s_ease-in-out_infinite]"
    : "";

  const renderEarsOrCrest = () => {
    switch (species) {
      case "dog":
        return (
          <g>
            {/* Floppy ears */}
            <ellipse cx="26" cy="48" rx="9" ry="18" transform="rotate(14 26 48)" fill={p.bodySecondary} />
            <ellipse cx="74" cy="48" rx="9" ry="18" transform="rotate(-14 74 48)" fill={p.bodySecondary} />
          </g>
        );
      case "cat":
        return (
          <g>
            <polygon points="26,38 22,12 43,26" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" strokeLinejoin="round" />
            <polygon points="27,32 25,18 38,27" fill={p.earInner} />
            <polygon points="74,38 78,12 57,26" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" strokeLinejoin="round" />
            <polygon points="73,32 75,18 62,27" fill={p.earInner} />
          </g>
        );
      case "dragon":
        return (
          <g>
            {/* Curved golden horns */}
            <path d="M35 28 Q26 12 34 8 Q39 16 42 25 Z" fill={p.earInner} stroke="#D97706" strokeWidth="1.5" />
            <path d="M65 28 Q74 12 66 8 Q61 16 58 25 Z" fill={p.earInner} stroke="#D97706" strokeWidth="1.5" />
            {/* Small side fins */}
            <polygon points="22,42 12,35 20,49" fill={p.bodySecondary} />
            <polygon points="78,42 88,35 80,49" fill={p.bodySecondary} />
          </g>
        );
      case "fox":
        return (
          <g>
            <polygon points="25,38 18,9 44,24" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" strokeLinejoin="round" />
            <polygon points="26,33 22,16 39,25" fill={p.earInner} />
            <polygon points="20,14 18,9 26,13" fill="#3B2314" />
            <polygon points="75,38 82,9 56,24" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" strokeLinejoin="round" />
            <polygon points="74,33 78,16 61,25" fill={p.earInner} />
            <polygon points="80,14 82,9 74,13" fill="#3B2314" />
          </g>
        );
      case "bat":
        return (
          <g>
            <polygon points="28,36 22,8 44,25" fill={p.bodySecondary} />
            <polygon points="30,32 26,14 40,25" fill={p.earInner} />
            <polygon points="72,36 78,8 56,25" fill={p.bodySecondary} />
            <polygon points="70,32 74,14 60,25" fill={p.earInner} />
          </g>
        );
      case "owl":
        return (
          <g>
            {/* Feathered ear tufts */}
            <polygon points="26,32 19,15 38,24" fill={p.bodySecondary} />
            <polygon points="74,32 81,15 62,24" fill={p.bodySecondary} />
          </g>
        );
      case "rabbit":
        return (
          <g>
            <ellipse cx="36" cy="18" rx="7.5" ry="18" transform="rotate(-10 36 18)" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" />
            <ellipse cx="36" cy="19" rx="3.8" ry="12" transform="rotate(-10 36 19)" fill={p.earInner} />
            <ellipse cx="64" cy="18" rx="7.5" ry="18" transform="rotate(10 64 18)" fill={p.bodyPrimary} stroke={p.bodySecondary} strokeWidth="2" />
            <ellipse cx="64" cy="19" rx="3.8" ry="12" transform="rotate(10 64 19)" fill={p.earInner} />
          </g>
        );
      case "wolf":
        return (
          <g>
            <polygon points="26,38 22,10 43,25" fill={p.bodySecondary} stroke="#475569" strokeWidth="1.5" strokeLinejoin="round" />
            <polygon points="28,33 26,16 39,26" fill={p.earInner} />
            <polygon points="74,38 78,10 57,25" fill={p.bodySecondary} stroke="#475569" strokeWidth="1.5" strokeLinejoin="round" />
            <polygon points="72,33 74,16 61,26" fill={p.earInner} />
          </g>
        );
      case "axolotl":
        return (
          <g>
            {/* Iconic rosy external frilled gills */}
            <g stroke={p.bodySecondary} strokeWidth="4" strokeLinecap="round">
              <line x1="22" y1="36" x2="8" y2="28" />
              <line x1="20" y1="45" x2="6" y2="44" />
              <line x1="22" y1="54" x2="10" y2="58" />
              <line x1="78" y1="36" x2="92" y2="28" />
              <line x1="80" y1="45" x2="94" y2="44" />
              <line x1="78" y1="54" x2="90" y2="58" />
            </g>
            {[
              [8, 28],
              [6, 44],
              [10, 58],
              [92, 28],
              [94, 44],
              [90, 58],
            ].map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r="3.2" fill={p.earInner} />
            ))}
          </g>
        );
    }
  };

  const renderWingsOrTail = () => {
    const wingTilt = isFlying ? -18 : 6;
    if (species === "dragon") {
      return (
        <g>
          <path
            d="M24 58 Q4 36 10 56 Q14 66 26 66 Z"
            fill={p.wingColor}
            stroke={p.bodySecondary}
            strokeWidth="1.8"
            transform={`rotate(${wingTilt} 24 58)`}
          />
          <path
            d="M76 58 Q96 36 90 56 Q86 66 74 66 Z"
            fill={p.wingColor}
            stroke={p.bodySecondary}
            strokeWidth="1.8"
            transform={`rotate(${-wingTilt} 76 58)`}
          />
          {/* Spade tail */}
          <path d="M72 78 Q90 80 92 66" fill="none" stroke={p.bodySecondary} strokeWidth="4.5" strokeLinecap="round" />
          <polygon points="92,62 98,67 91,71 87,66" fill={p.earInner} />
        </g>
      );
    }
    if (species === "bat") {
      return (
        <g>
          <path
            d="M25 56 Q4 38 6 60 Q13 56 17 64 Q22 60 27 66 Z"
            fill={p.bodySecondary}
            transform={`rotate(${wingTilt} 25 56)`}
          />
          <path
            d="M75 56 Q96 38 94 60 Q87 56 83 64 Q78 60 73 66 Z"
            fill={p.bodySecondary}
            transform={`rotate(${-wingTilt} 75 56)`}
          />
        </g>
      );
    }
    if (species === "owl") {
      return (
        <g>
          <ellipse
            cx="21"
            cy="63"
            rx="9"
            ry="15"
            fill={p.wingColor}
            stroke={p.bodySecondary}
            strokeWidth="1.5"
            transform={`rotate(${isFlying ? 32 : 14} 21 63)`}
          />
          <ellipse
            cx="79"
            cy="63"
            rx="9"
            ry="15"
            fill={p.wingColor}
            stroke={p.bodySecondary}
            strokeWidth="1.5"
            transform={`rotate(${isFlying ? -32 : -14} 79 63)`}
          />
        </g>
      );
    }
    if (species === "fox" || species === "wolf") {
      return (
        <g>
          <path
            d="M70 76 Q96 76 92 52 Q82 54 74 68 Z"
            fill={p.bodyPrimary}
            stroke={p.bodySecondary}
            strokeWidth="1.5"
          />
          <path d="M87 60 Q93 52 92 52 Q85 52 83 58 Z" fill={p.belly} />
        </g>
      );
    }
    if (species === "cat" || species === "dog") {
      return (
        <path
          d={species === "cat" ? "M72 78 Q92 72 88 52" : "M72 76 Q89 68 86 58"}
          fill="none"
          stroke={p.bodySecondary}
          strokeWidth="5.5"
          strokeLinecap="round"
        />
      );
    }
    if (species === "rabbit") {
      return <circle cx="77" cy="76" r="8" fill="#FFFFFF" stroke={p.bodySecondary} strokeWidth="1.5" />;
    }
    // Axolotl tail fin
    return (
      <path
        d="M71 75 Q95 72 93 62 Q86 82 71 80 Z"
        fill={p.bodySecondary}
        opacity="0.85"
      />
    );
  };

  const renderEyes = () => {
    if (isSleeping) {
      return (
        <g stroke="#2A1823" strokeWidth="2.3" strokeLinecap="round" fill="none">
          <path d="M32 48 Q37 52 42 48" />
          <path d="M58 48 Q63 52 68 48" />
        </g>
      );
    }
    if (isDisgusted) {
      return (
        <g stroke="#2A1823" strokeWidth="2.3" strokeLinecap="round">
          <path d="M33 44 L41 51 M41 44 L33 51" />
          <path d="M59 44 L67 51 M67 44 L59 51" />
        </g>
      );
    }
    if (isHappy) {
      return (
        <g stroke="#2A1823" strokeWidth="2.5" strokeLinecap="round" fill="none">
          <path d="M32 49 Q37 42 42 49" />
          <path d="M58 49 Q63 42 68 49" />
        </g>
      );
    }
    const isSlit = def.eyePupilShape === "slit";
    const isWide = def.eyePupilShape === "wide";
    const r = isWide ? 8 : 6.4;

    return (
      <g>
        {[37, 63].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy={47} r={r} fill={p.eyeSclera} stroke={p.bodySecondary} strokeWidth="1.2" />
            <circle cx={cx + pupil.x} cy={47 + pupil.y} r={r * 0.66} fill={p.eyeIris} />
            {isSlit ? (
              <ellipse cx={cx + pupil.x} cy={47 + pupil.y} rx="1.6" ry="3.8" fill="#140C18" />
            ) : (
              <circle cx={cx + pupil.x} cy={47 + pupil.y} r={r * 0.34} fill="#140C18" />
            )}
            <circle cx={cx + pupil.x + 1.8} cy={47 + pupil.y - 1.8} r="1.7" fill="#FFFFFF" />
          </g>
        ))}
      </g>
    );
  };

  const renderMouthAndNose = () => {
    if (species === "owl") {
      return (
        <polygon
          points="50,51 45.5,56 50,60 54.5,56"
          fill="#F59E0B"
          stroke="#B45309"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      );
    }
    return (
      <g>
        {species !== "axolotl" && (
          <ellipse
            cx="50"
            cy="54"
            rx={species === "dog" || species === "wolf" ? "4.2" : "3"}
            ry="2.2"
            fill={species === "cat" || species === "rabbit" ? "#F472B6" : "#2A1823"}
          />
        )}
        {isDisgusted ? (
          <path d="M43 60 Q46 57 50 60 Q54 63 57 60" fill="none" stroke="#2A1823" strokeWidth="2" strokeLinecap="round" />
        ) : isEating || isTalking ? (
          <ellipse cx="50" cy="60" rx="4.2" ry="3.4" fill="#FB7185" stroke="#2A1823" strokeWidth="1.5" />
        ) : species === "axolotl" ? (
          <path d="M41 56 Q50 63 59 56" fill="none" stroke="#2A1823" strokeWidth="2.1" strokeLinecap="round" />
        ) : (
          <path d="M44 58 Q47 62 50 58 Q53 62 56 58" fill="none" stroke="#2A1823" strokeWidth="1.9" strokeLinecap="round" />
        )}
        {species === "bat" && !isDisgusted && (
          <g fill="#FFFFFF">
            <polygon points="46,59 47.4,62.2 48.8,59" />
            <polygon points="51.2,59 52.6,62.2 54,59" />
          </g>
        )}
        {species === "cat" && (
          <g stroke={p.bodySecondary} strokeWidth="1.3" strokeLinecap="round" opacity="0.8">
            <line x1="24" y1="53" x2="33" y2="55" />
            <line x1="24" y1="58" x2="33" y2="58" />
            <line x1="76" y1="53" x2="67" y2="55" />
            <line x1="76" y1="58" x2="67" y2="58" />
          </g>
        )}
      </g>
    );
  };

  return (
    <div
      data-testid="species-sprite"
      data-species={species}
      data-gender={gender}
      data-mood={mood}
      className={`relative inline-flex items-center justify-center select-none ${animClass} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        className="overflow-visible drop-shadow-[0_4px_8px_rgba(236,72,153,0.18)]"
        style={{
          transform: facing === "left" ? "scaleX(-1)" : undefined,
        }}
      >
        {/* Ground shadow */}
        {!isFlying && (
          <ellipse cx="50" cy="91" rx="25" ry="4.5" fill="rgba(42, 24, 35, 0.14)" />
        )}

        {renderWingsOrTail()}
        {renderEarsOrCrest()}

        {/* Cute rounded body */}
        <ellipse
          cx="50"
          cy="70"
          rx="24"
          ry="20"
          fill={p.bodyPrimary}
          stroke={p.bodySecondary}
          strokeWidth="2"
        />
        <ellipse cx="50" cy="73" rx="14" ry="12" fill={p.belly} />

        {/* Paws / Feet */}
        <ellipse cx="38" cy="86" rx="6.5" ry="4.5" fill={p.bodySecondary} />
        <ellipse cx="62" cy="86" rx="6.5" ry="4.5" fill={p.bodySecondary} />

        {/* Head */}
        <ellipse
          cx="50"
          cy="46"
          rx="27"
          ry="23"
          fill={p.bodyPrimary}
          stroke={p.bodySecondary}
          strokeWidth="2"
        />

        {/* Cheeks / Snout highlight */}
        {(species === "fox" || species === "wolf") && (
          <path d="M25 50 Q50 46 75 50 Q70 67 50 68 Q30 67 25 50 Z" fill={p.belly} />
        )}

        {/* Rosy blush cheeks */}
        <ellipse cx="29" cy="54" rx="4.5" ry="2.6" fill={p.cheekBlush} opacity={mood === "petted" ? 0.9 : 0.55} />
        <ellipse cx="71" cy="54" rx="4.5" ry="2.6" fill={p.cheekBlush} opacity={mood === "petted" ? 0.9 : 0.55} />

        {renderEyes()}
        {renderMouthAndNose()}

        {/* Optional subtle gender visual accent */}
        {showGenderAccent && gender === "female" && (
          <g transform="translate(65, 22) rotate(14)">
            <ellipse cx="-4.5" cy="0" rx="4.8" ry="3.2" fill="#EC4899" />
            <ellipse cx="4.5" cy="0" rx="4.8" ry="3.2" fill="#EC4899" />
            <circle cx="0" cy="0" r="2.2" fill="#FBCFE8" />
          </g>
        )}
        {showGenderAccent && gender === "male" && (
          <g transform="translate(50, 67)">
            <path d="M-11 -2 Q0 4 11 -2 L0 6 Z" fill="#38BDF8" stroke="#0284C7" strokeWidth="1" />
            <circle cx="0" cy="2" r="1.8" fill="#FEF08A" />
          </g>
        )}

        {/* Floating mood badges */}
        {mood === "petted" && (
          <g fill="#EC4899" fontSize="12">
            <text x="14" y="22">♥</text>
            <text x="78" y="18">♥</text>
          </g>
        )}
        {isSleeping && (
          <text x="76" y="24" fill="#EC4899" fontSize="12" fontWeight="700">
            Zzz
          </text>
        )}
      </svg>

      {heldItemEmoji && (
        <span
          data-testid="pet-held-item"
          className="absolute -bottom-1 right-0 text-[18px] drop-shadow-sm pointer-events-none"
          aria-hidden="true"
        >
          {heldItemEmoji}
        </span>
      )}
    </div>
  );
}
