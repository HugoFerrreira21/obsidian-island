import { useEffect, useState, type MouseEvent } from "react";

export interface MascotIslandProps {
  isHovering?: boolean;
  isSleeping?: boolean;
  audioLevel?: number;
  accentColor?: string;
  isInteractive?: boolean;
  reducedMotion?: boolean;
  className?: string;
  onClick?: (e: MouseEvent) => void;
}

/**
 * Calculates pupil glance offset constrained within circular ocular boundary.
 */
export function calculateGlanceOffset(
  targetX: number,
  targetY: number,
  maxOffset = 2.5
): { x: number; y: number } {
  const mag = Math.sqrt(targetX * targetX + targetY * targetY) || 1;
  return {
    x: (targetX / mag) * maxOffset,
    y: (targetY / mag) * maxOffset,
  };
}

export function MascotIsland({
  isHovering = false,
  isSleeping = false,
  audioLevel = 0,
  accentColor = "#7C5CFF",
  reducedMotion = false,
  className = "",
  onClick,
}: MascotIslandProps) {
  const [blink, setBlink] = useState(false);
  const [glance, setGlance] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (isSleeping && !isHovering) {
      setBlink(false);
      setGlance({ x: 0, y: 0 });
      return;
    }

    let blinkTimer: ReturnType<typeof setTimeout>;
    let nextBlinkTimer: ReturnType<typeof setTimeout>;

    const blinkDuration = reducedMotion ? 50 : 130;

    const runBlink = () => {
      setBlink(true);
      blinkTimer = setTimeout(() => setBlink(false), blinkDuration);
      const nextDelay = reducedMotion
        ? 6000
        : 3200 + Math.random() * 2800;
      nextBlinkTimer = setTimeout(runBlink, nextDelay);
    };

    nextBlinkTimer = setTimeout(runBlink, reducedMotion ? 4000 : 2200);

    const glanceInterval = setInterval(() => {
      if (reducedMotion) {
        setGlance({ x: 0, y: 0 });
        return;
      }
      const positions = [
        { x: -1.5, y: 0 },
        { x: 1.5, y: 0 },
        { x: 0, y: -0.8 },
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ];
      setGlance(positions[Math.floor(Math.random() * positions.length)]);
    }, 2600);

    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(nextBlinkTimer);
      clearInterval(glanceInterval);
    };
  }, [isSleeping, isHovering, reducedMotion]);

  const mascotState = isHovering ? "hover" : isSleeping ? "sleeping" : "awake";
  const clampedAudio = Number.isFinite(audioLevel) ? Math.max(0, Math.min(1, audioLevel)) : 0;
  const eyeScaleY = blink ? 0.12 : isSleeping ? 0.28 : 1 + clampedAudio * 0.08;

  return (
    <div
      data-testid="mascot-island"
      data-mascot-state={mascotState}
      className={`relative flex items-center gap-[5px] pl-0.5 select-none ${className}`}
      title="Island Mascot"
      role="img"
      aria-label="Island Mascot"
      onClick={onClick}
    >
      {isHovering ? (
        // Crisp SVG happy arch eyes on hover: ^ ^
        <svg width="20" height="9" viewBox="0 0 20 9" fill="none" className="overflow-visible">
          <path
            d="M1.5 6.5C2.5 3 6.5 3 7.5 6.5"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M12.5 6.5C13.5 3 17.5 3 18.5 6.5"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        // Expressive Cyber-Pet eyes with dark pupils and specular catchlight (or cozy half-closed eyelids in Sieste mode)
        <div className="relative flex items-center gap-[4px]">
          {[0, 1].map((eyeIdx) => (
            <div
              key={eyeIdx}
              className="w-[6px] h-[9.5px] rounded-full flex items-center justify-center relative overflow-hidden transition-all duration-200 ease-out"
              style={{
                backgroundColor: isSleeping
                  ? "rgba(255, 255, 255, 0.72)"
                  : "rgba(255, 255, 255, 0.95)",
                transform: `scaleY(${eyeScaleY.toFixed(3)})`,
                boxShadow:
                  clampedAudio > 0.08 && !isSleeping
                    ? `0 0 ${Math.round(6 + clampedAudio * 8)}px ${accentColor}`
                    : "0 0 6px rgba(255, 255, 255, 0.28)",
              }}
            >
              {!isSleeping && (
                <div
                  className="w-[3.2px] h-[4.2px] bg-[#07080d] rounded-full transition-transform duration-300 ease-out relative"
                  style={{
                    transform: `translate(${glance.x}px, ${glance.y}px)`,
                  }}
                >
                  <div className="w-[1.2px] h-[1.2px] bg-white rounded-full absolute top-[0.5px] right-[0.5px]" />
                </div>
              )}
            </div>
          ))}
          {isSleeping && (
            <span
              data-testid="mascot-sleep-z"
              className="absolute -right-2 -top-1 text-[7px] font-bold leading-none text-indigo-300/80 animate-pulse"
            >
              z
            </span>
          )}
        </div>
      )}
    </div>
  );
}
