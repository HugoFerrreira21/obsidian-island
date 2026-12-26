import { useEffect, useState, type MouseEvent } from "react";
import type { PetSpeciesId } from "../../types/pet";
import { getSpeciesDef } from "../../lib/pet/speciesCatalog";

export interface SpeciesEyesProps {
  species: PetSpeciesId;
  glance?: { x: number; y: number };
  isHovering?: boolean;
  isSleeping?: boolean;
  isOutside?: boolean;
  isExploring?: boolean;
  audioLevel?: number;
  reducedMotion?: boolean;
  className?: string;
  onClick?: (e: MouseEvent) => void;
}

/**
 * Maps a normalized `[-1, 1]` cursor glance vector to bounded pupil pixels.
 */
export function mapGlanceToPupilPixels(
  glanceX: number,
  glanceY: number,
  maxX = 2.4,
  maxY = 1.9
): { x: number; y: number } {
  const sx = Number.isFinite(glanceX) ? Math.max(-1, Math.min(1, glanceX)) : 0;
  const sy = Number.isFinite(glanceY) ? Math.max(-1, Math.min(1, glanceY)) : 0;
  return {
    x: Math.round(sx * maxX * 100) / 100,
    y: Math.round(sy * maxY * 100) / 100,
  };
}

/**
 * Expressive species-specific animal eyes rendered inside the top Sakura Island
 * capsule. Tracks the global mouse cursor and opens the full Tamagotchi studio
 * when clicked.
 */
export function SpeciesEyes({
  species,
  glance = { x: 0, y: 0 },
  isHovering = false,
  isSleeping = false,
  isOutside = false,
  isExploring = false,
  audioLevel = 0,
  reducedMotion = false,
  className = "",
  onClick,
}: SpeciesEyesProps) {
  const [blink, setBlink] = useState(false);
  const def = getSpeciesDef(species);
  const { palette, eyePupilShape } = def;

  useEffect(() => {
    if (isSleeping && !isHovering) {
      setBlink(false);
      return;
    }

    let blinkTimer: ReturnType<typeof setTimeout>;
    let nextBlinkTimer: ReturnType<typeof setTimeout>;
    const blinkDuration = reducedMotion ? 50 : 130;

    const runBlink = () => {
      setBlink(true);
      blinkTimer = setTimeout(() => setBlink(false), blinkDuration);
      const nextDelay = reducedMotion ? 6000 : 2900 + Math.random() * 2600;
      nextBlinkTimer = setTimeout(runBlink, nextDelay);
    };

    nextBlinkTimer = setTimeout(runBlink, reducedMotion ? 4000 : 1900);
    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(nextBlinkTimer);
    };
  }, [isSleeping, isHovering, reducedMotion]);

  const mascotState = isOutside
    ? isExploring
      ? "exploring"
      : "outside"
    : isHovering
    ? "hover"
    : isSleeping
    ? "sleeping"
    : "awake";

  const clampedAudio = Number.isFinite(audioLevel) ? Math.max(0, Math.min(1, audioLevel)) : 0;
  const pupil = mapGlanceToPupilPixels(glance.x, glance.y, 2.2, 1.7);
  const eyeScaleY = blink ? 0.12 : isSleeping ? 0.25 : 1 + clampedAudio * 0.08;

  return (
    <div
      data-testid="mascot-island"
      data-mascot-state={mascotState}
      data-species={species}
      className={`relative flex items-center gap-[4px] select-none ${className}`}
      role="img"
      aria-label={`Yeux de ${def.label}`}
      onClick={onClick}
    >
      {isHovering && !isOutside ? (
        // Happy smiling arch eyes on hover (^ ^) tinted with species color
        <svg width="24" height="12" viewBox="0 0 24 12" fill="none" className="overflow-visible">
          <path
            d="M2 8.5C3.4 3.5 8.2 3.5 9.6 8.5"
            stroke={palette.eyeIris}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M14.4 8.5C15.8 3.5 20.6 3.5 22 8.5"
            stroke={palette.eyeIris}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <circle cx="2.5" cy="9.5" r="1.4" fill={palette.cheekBlush} opacity="0.85" />
          <circle cx="21.5" cy="9.5" r="1.4" fill={palette.cheekBlush} opacity="0.85" />
        </svg>
      ) : (
        <div className="relative flex items-center gap-[3.5px]">
          {[0, 1].map((eyeIdx) => {
            const isSlit = eyePupilShape === "slit";
            const isWide = eyePupilShape === "wide";
            const isStarry = eyePupilShape === "starry";
            const w = isWide ? 10 : 9;
            const h = isWide ? 11.5 : 11;

            return (
              <div
                key={eyeIdx}
                className="relative rounded-full flex items-center justify-center overflow-hidden transition-transform duration-150 ease-out"
                style={{
                  width: `${w}px`,
                  height: `${h}px`,
                  backgroundColor: isOutside ? "rgba(255,255,255,0.6)" : palette.eyeSclera,
                  border: `1.4px solid ${palette.bodySecondary}`,
                  transform: `scaleY(${eyeScaleY.toFixed(3)})`,
                  boxShadow:
                    clampedAudio > 0.08 && !isSleeping
                      ? `0 0 ${Math.round(5 + clampedAudio * 7)}px ${palette.accent}`
                      : `0 1px 4px ${palette.bodySecondary}44`,
                  opacity: isOutside ? 0.72 : 1,
                }}
              >
                {!isSleeping && (
                  <div
                    className="relative flex items-center justify-center rounded-full"
                    style={{
                      width: isWide ? "7px" : "6.2px",
                      height: isWide ? "7.4px" : "7px",
                      backgroundColor: palette.eyeIris,
                      transform: `translate(${pupil.x}px, ${pupil.y}px)`,
                      transition: reducedMotion ? "none" : "transform 60ms linear",
                    }}
                  >
                    {/* Inner pupil shape unique to the species */}
                    <div
                      style={{
                        width: isSlit ? "2.1px" : "3.2px",
                        height: isSlit ? "5.6px" : "3.6px",
                        borderRadius: isSlit ? "999px" : "50%",
                        backgroundColor: "#140C18",
                      }}
                    />
                    {/* Glossy specular catchlight */}
                    <div
                      className="absolute rounded-full bg-white"
                      style={{
                        width: isStarry ? "2px" : "1.7px",
                        height: isStarry ? "2px" : "1.7px",
                        top: "0.7px",
                        right: "0.9px",
                      }}
                    />
                    {isStarry && (
                      <div
                        className="absolute rounded-full bg-pink-200"
                        style={{
                          width: "1.2px",
                          height: "1.2px",
                          bottom: "0.9px",
                          left: "1px",
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {isSleeping && !isOutside && (
            <span
              data-testid="mascot-sleep-z"
              className="absolute -right-2 -top-1 text-[7.5px] font-bold leading-none text-pink-500 animate-pulse"
            >
              z
            </span>
          )}

          {isOutside && (
            <span
              data-testid="mascot-outside-dot"
              className={`absolute -right-1.5 -bottom-0.5 w-2.5 h-2.5 rounded-full border border-white shadow-sm ${
                isExploring ? "bg-amber-400 animate-ping" : "bg-emerald-400"
              }`}
              title={isExploring ? "En expédition hors-écran" : "Sur le bureau"}
            />
          )}
        </div>
      )}
    </div>
  );
}
