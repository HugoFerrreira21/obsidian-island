export const springConfig = {
  appleExpand: {
    type: "spring" as const,
    stiffness: 195,
    damping: 18,
    mass: 0.95,
  },
  appleCollapse: {
    type: "spring" as const,
    stiffness: 250,
    damping: 22,
    mass: 0.85,
  },
  default: {
    type: "spring" as const,
    stiffness: 220,
    damping: 25,
    mass: 1,
  },
  snappy: {
    type: "spring" as const,
    stiffness: 300,
    damping: 28,
    mass: 0.8,
  },
  gentle: {
    type: "spring" as const,
    stiffness: 180,
    damping: 26,
    mass: 1.2,
  },
  bouncy: {
    type: "spring" as const,
    stiffness: 260,
    damping: 18,
    mass: 0.9,
  },
};

export const MIN_ANIMATION_SPEED = 0.5;
export const MAX_ANIMATION_SPEED = 2.0;

export function sanitizeAnimationSpeed(animationSpeed: number | undefined): number {
  return typeof animationSpeed === "number" && Number.isFinite(animationSpeed)
    ? Math.max(MIN_ANIMATION_SPEED, Math.min(MAX_ANIMATION_SPEED, animationSpeed))
    : 1.0;
}

export function scaleSpringForSpeed(
  base: { type: "spring"; stiffness: number; damping: number; mass: number },
  animationSpeed: number | undefined
) {
  const speed = sanitizeAnimationSpeed(animationSpeed);
  if (Math.abs(speed - 1.0) < 0.01) return base;
  return {
    type: "spring" as const,
    stiffness: Math.round(base.stiffness * speed * speed),
    damping: Math.round(base.damping * speed),
    mass: base.mass,
  };
}

export function scaleDuration(duration: number, animationSpeed?: number): number {
  const speed = sanitizeAnimationSpeed(animationSpeed);
  if (Math.abs(speed - 1.0) < 0.01) return duration;
  return Math.round((duration / speed) * 1000) / 1000;
}

export function getPillDurations(reducedMotion: boolean, animationSpeed = 1.0) {
  if (reducedMotion) {
    return {
      fast: 0.05,
      medium: 0.1,
      slow: 0.15,
    };
  }
  return {
    fast: scaleDuration(0.15, animationSpeed),
    medium: scaleDuration(0.25, animationSpeed),
    slow: scaleDuration(0.4, animationSpeed),
  };
}

export function createMicroInteractions(reducedMotion: boolean, animationSpeed = 1.0) {
  const primaryTransition = reducedMotion
    ? { duration: 0.1, ease: "easeOut" as const }
    : scaleSpringForSpeed(springConfig.snappy, animationSpeed);
  const subtleTransition = reducedMotion
    ? { duration: 0.1, ease: "easeOut" as const }
    : scaleSpringForSpeed(springConfig.gentle, animationSpeed);

  return {
    button: {
      whileHover: reducedMotion ? {} : { scale: 1.05 },
      whileTap: reducedMotion ? {} : { scale: 0.95 },
      transition: primaryTransition,
    },
    icon: {
      whileHover: reducedMotion ? {} : { scale: 1.1 },
      whileTap: reducedMotion ? {} : { scale: 0.9 },
      transition: primaryTransition,
    },
    card: {
      whileHover: reducedMotion ? {} : { scale: 1.02 },
      whileTap: reducedMotion ? {} : { scale: 0.98 },
      transition: subtleTransition,
    },
  };
}

export function createNotificationAnimations(reducedMotion: boolean, animationSpeed = 1.0) {
  const durations = getPillDurations(reducedMotion, animationSpeed);
  const reducedTransition = { duration: 0.1, ease: "easeOut" as const };

  return {
    toast: {
      initial: reducedMotion
        ? { opacity: 0 }
        : { y: 30, opacity: 0, scale: 0.85 },
      animate: { y: 0, opacity: 1, scale: 1 },
      exit: reducedMotion
        ? { opacity: 0 }
        : { y: -40, opacity: 0, scale: 0.4 },
    },
    badge: {
      initial: reducedMotion ? { opacity: 0 } : { scale: 0, opacity: 0 },
      animate: { scale: 1, opacity: 1 },
      exit: reducedMotion ? { opacity: 0 } : { scale: 0, opacity: 0 },
    },
    pulse: reducedMotion
      ? {}
      : {
          scale: [1, 1.15, 1],
          transition: { duration: durations.medium },
        },
    spring: reducedMotion
      ? reducedTransition
      : scaleSpringForSpeed(
          {
            type: "spring" as const,
            stiffness: 400,
            damping: 30,
            mass: 0.8,
          },
          animationSpeed
        ),
    absorptionSpring: reducedMotion
      ? reducedTransition
      : scaleSpringForSpeed(
          {
            type: "spring" as const,
            stiffness: 300,
            damping: 25,
            mass: 1,
          },
          animationSpeed
        ),
  };
}

export const gpuLayerHints = {
  transform: {
    willChange: "transform",
    backfaceVisibility: "hidden" as const,
    WebkitBackfaceVisibility: "hidden" as const,
  },
  opacity: {
    willChange: "opacity",
  },
  transformAndOpacity: {
    willChange: "transform, opacity",
    backfaceVisibility: "hidden" as const,
    WebkitBackfaceVisibility: "hidden" as const,
  },
  layout: {
    willChange: "width, height",
  },
  reset: {
    willChange: "auto",
  },
};

// Logical, DPI-aware dimensions. Tauri handles scale-factor conversion.
export const pillDimensions = {
  boot: { width: 8, height: 8, borderRadius: 4 },
  idle: { width: 140, height: 34, borderRadius: 17 },
  peek: { width: 110, height: 6, borderRadius: 4 },
  idleWithBattery: { width: 168, height: 34, borderRadius: 17 },
  idleWithNotifications: { width: 190, height: 34, borderRadius: 17 },
  idleWithBatteryAndNotifications: { width: 216, height: 34, borderRadius: 17 },
  hover: { width: 140, height: 34, borderRadius: 17 },
  hoverWithBattery: { width: 168, height: 34, borderRadius: 17 },
  hoverWithNotifications: { width: 190, height: 34, borderRadius: 17 },
  hoverWithBatteryAndNotifications: { width: 216, height: 34, borderRadius: 17 },
  notification: { width: 356, height: 78, borderRadius: 24 },
  volumeHud: { width: 240, height: 38, borderRadius: 19 },
  bluetoothToast: { width: 310, height: 68, borderRadius: 24 },
  expanded: { width: 388, height: 236, borderRadius: 28 },
} as const;

// Canonical target-style calculation lives in hooks/useWindowSync.ts.
export type PillVisualState =
  | "idle"
  | "peek"
  | "hover"
  | "notification"
  | "volume_hud"
  | "bluetooth"
  | "expanded";
