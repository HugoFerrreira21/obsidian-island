import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";

export interface CursorGlanceVector {
  x: number;
  y: number;
}

/**
 * Tracks the mouse cursor globally across all monitors (via Win32 `GetCursorPos`
 * in Tauri) or inside the viewport in browser/test environments, returning a
 * normalized glance vector in `[-1, 1]`.
 */
export function useGlobalCursorGlance(enabled: boolean): CursorGlanceVector {
  const [glance, setGlance] = useState<CursorGlanceVector>({ x: 0, y: 0 });

  useEffect(() => {
    if (!enabled) {
      setGlance({ x: 0, y: 0 });
      if (isTauriAvailable()) {
        void tauriInvoke("set_eye_tracking_enabled", { enabled: false }).catch(() => {});
      }
      return;
    }

    if (isTauriAvailable()) {
      let cancelled = false;
      let unlisten: (() => void) | null = null;

      void tauriInvoke("set_eye_tracking_enabled", { enabled: true }).catch(() => {});

      listen<CursorGlanceVector>("sakura://cursor-glance", (event) => {
        if (cancelled || !event.payload) return;
        const { x, y } = event.payload;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          setGlance({
            x: Math.max(-1, Math.min(1, x)),
            y: Math.max(-1, Math.min(1, y)),
          });
        }
      })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => {});

      return () => {
        cancelled = true;
        if (unlisten) unlisten();
        void tauriInvoke("set_eye_tracking_enabled", { enabled: false }).catch(() => {});
      };
    }

    // Browser / jsdom fallback
    const onPointerMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const nx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (e.clientY / h) * 2 - 1));
      setGlance({ x: nx, y: ny });
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, [enabled]);

  return glance;
}
