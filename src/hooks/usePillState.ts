import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import type { InteractionState } from "../types/pill";

const HOVER_DELAY_MS = 100;
const EXIT_DELAY_MS = 120;
const TOGGLE_COOLDOWN_MS = 180;

export type { InteractionState };

interface UsePillStateReturn {
  isBooting: boolean;
  isIdle: boolean;
  isHovering: boolean;
  isExpanded: boolean;
  handleMouseEnter: () => void;
  handleMouseLeave: () => void;
  handleClick: () => void;
  handleClickOutside: () => void;
  expand: () => void;
  collapse: () => void;
  toggle: () => void;
  completeBootAnimation: () => void;
}

export function usePillState(): UsePillStateReturn {
  const [interactionState, setInteractionState] = useState<InteractionState>("boot");
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interactionStateRef = useRef<InteractionState>(interactionState);
  interactionStateRef.current = interactionState;
  const lastTransitionTimeRef = useRef(0);

  const clearHoverTimeout = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  }, []);

  const clearExitTimeout = useCallback(() => {
    if (exitTimeoutRef.current) {
      clearTimeout(exitTimeoutRef.current);
      exitTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearHoverTimeout();
      clearExitTimeout();
    };
  }, [clearExitTimeout, clearHoverTimeout]);

  const completeBootAnimation = useCallback(() => {
    setInteractionState("idle");
  }, []);

  const handleMouseEnter = useCallback(() => {
    const currentState = interactionStateRef.current;
    if (currentState === "boot" || currentState === "expanded") return;

    clearExitTimeout();
    clearHoverTimeout();
    hoverTimeoutRef.current = setTimeout(() => {
      if (interactionStateRef.current === "idle") {
        setInteractionState("hover");
      }
    }, HOVER_DELAY_MS);
  }, [clearExitTimeout, clearHoverTimeout]);

  const handleMouseLeave = useCallback(() => {
    clearHoverTimeout();
    if (interactionStateRef.current !== "hover") return;

    clearExitTimeout();
    exitTimeoutRef.current = setTimeout(() => {
      if (interactionStateRef.current === "hover") {
        setInteractionState("idle");
      }
    }, EXIT_DELAY_MS);
  }, [clearExitTimeout, clearHoverTimeout]);

  const collapse = useCallback(() => {
    if (
      interactionStateRef.current === "boot" ||
      interactionStateRef.current === "idle"
    ) {
      return;
    }

    clearHoverTimeout();
    clearExitTimeout();
    interactionStateRef.current = "idle";
    setInteractionState("idle");
  }, [clearExitTimeout, clearHoverTimeout]);

  const expand = useCallback(() => {
    if (
      interactionStateRef.current === "boot" ||
      interactionStateRef.current === "expanded"
    ) {
      return;
    }

    clearHoverTimeout();
    clearExitTimeout();
    interactionStateRef.current = "expanded";
    setInteractionState("expanded");
  }, [clearExitTimeout, clearHoverTimeout]);

  const toggle = useCallback(() => {
    if (interactionStateRef.current === "boot") return;
    const now = Date.now();
    if (now - lastTransitionTimeRef.current < TOGGLE_COOLDOWN_MS) return;
    lastTransitionTimeRef.current = now;

    if (interactionStateRef.current === "expanded") {
      collapse();
    } else {
      expand();
    }
  }, [collapse, expand]);

  const handleClick = useCallback(() => {
    toggle();
  }, [toggle]);

  const handleClickOutside = useCallback(() => {
    collapse();
  }, [collapse]);

  const derivedInteractionState = useMemo(() => ({
    isBooting: interactionState === "boot",
    isIdle: interactionState === "idle",
    isHovering: interactionState === "hover",
    isExpanded: interactionState === "expanded",
  }), [interactionState]);

  return {
    ...derivedInteractionState,
    handleMouseEnter,
    handleMouseLeave,
    handleClick,
    handleClickOutside,
    expand,
    collapse,
    toggle,
    completeBootAnimation,
  };
}
