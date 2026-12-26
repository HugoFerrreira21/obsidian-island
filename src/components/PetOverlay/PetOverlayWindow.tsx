import { useCallback, useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { usePetStore } from "../../hooks/usePetStore";
import { useSettings } from "../../hooks/useSettings";
import { isTauriAvailable, tauriInvoke } from "../../lib/tauri";
import {
  cancelDesktopExpedition,
  createInitialDesktopSimState,
  PET_OVERLAY_SIZE,
  resolveFullscreenAvoidance,
  startDesktopExpedition,
  stepDesktopPetPhysics,
  type DesktopMonitorRect,
  type DesktopPetSimState,
  type WindowLedge,
} from "../../lib/pet/desktopPhysics";
import { answerPetQuestion } from "../../lib/pet/chatEngine";
import {
  playPetInteractionSound,
  playSpeciesVoice,
  type PetSoundOptions,
} from "../../lib/pet/petSound";
import { getSpeciesDef } from "../../lib/pet/speciesCatalog";
import { SpeciesSprite } from "../Pet/SpeciesSprite";
import type { DesktopPetCommand, DesktopPetRuntimeState } from "../../types/pet";

interface OverlayHitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Full-screen transparent multi-monitor desktop pet overlay window (`pet_overlay`).
 * Click-through everywhere except the animal hitbox, active thrown toy, or
 * right-click mini-menu.
 */
export function PetOverlayWindow() {
  const { activePet, store, recordPetting, recordPlay, addExpeditionLoot } = usePetStore();
  const { settings } = useSettings();
  const [monitors, setMonitors] = useState<DesktopMonitorRect[]>([]);
  const [sim, setSim] = useState<DesktopPetSimState | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState("");

  const monitorsRef = useRef<DesktopMonitorRect[]>([]);
  const ledgesRef = useRef<WindowLedge[]>([]);
  const simRef = useRef<DesktopPetSimState | null>(null);
  const lastHitSyncRef = useRef<{ x: number; y: number; menu: boolean; ask: boolean }>({
    x: -999,
    y: -999,
    menu: false,
    ask: false,
  });
  const rubAccumRef = useRef(0);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);
  const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const soundOptions: PetSoundOptions = {
    enabled: settings.behavior?.pet_sound_enabled !== false,
    volume: settings.behavior?.pet_sound_volume ?? 65,
  };
  const soundOptionsRef = useRef(soundOptions);
  soundOptionsRef.current = soundOptions;

  const showBubble = useCallback((text: string, durationMs = 4200) => {
    setBubble(text);
    if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = setTimeout(() => setBubble(null), durationMs);
  }, []);

  const broadcastRuntimeState = useCallback(
    (s: DesktopPetSimState, isOutside = true, lastFoundItemName: string | null = null) => {
      if (!isTauriAvailable()) return;
      const payload: DesktopPetRuntimeState = {
        isOutside,
        monitorIndex: s.monitorIndex,
        expedition: s.expedition,
        lastFoundItemName,
      };
      void emit("sakura://desktop_pet_state", payload).catch(() => {});
    },
    []
  );

  // Sync interactive click-through hit rects to Rust WM_NCHITTEST
  const syncHitRects = useCallback(
    (s: DesktopPetSimState | null, force = false) => {
      if (!isTauriAvailable()) return;
      if (!s || s.hiddenByFullscreen || s.expeditionPhase === "away") {
        void tauriInvoke("set_pet_overlay_hit_rects", { rects: [] }).catch(() => {});
        lastHitSyncRef.current = { x: -999, y: -999, menu: false, ask: false };
        return;
      }

      const prev = lastHitSyncRef.current;
      if (
        !force &&
        Math.abs(prev.x - s.x) < 4 &&
        Math.abs(prev.y - s.y) < 4 &&
        prev.menu === menuOpen &&
        prev.ask === askOpen
      ) {
        return;
      }
      lastHitSyncRef.current = { x: s.x, y: s.y, menu: menuOpen, ask: askOpen };

      const rects: OverlayHitRect[] = [
        {
          x: Math.max(0, s.x - 8),
          y: Math.max(0, s.y - 8),
          width: PET_OVERLAY_SIZE + 16,
          height: PET_OVERLAY_SIZE + 16,
        },
      ];
      if (menuOpen || askOpen) {
        rects.push({
          x: Math.max(8, s.x - 36),
          y: Math.max(8, s.y - 165),
          width: 215,
          height: 175,
        });
      }
      void tauriInvoke("set_pet_overlay_hit_rects", { rects }).catch(() => {});
    },
    [askOpen, menuOpen]
  );

  // Initial monitor topology & periodic window ledges / fullscreen polling
  useEffect(() => {
    let cancelled = false;

    const refreshTopology = async () => {
      if (!isTauriAvailable()) return;
      const topo = await tauriInvoke<DesktopMonitorRect[]>("get_desktop_topology").catch(() => null);
      if (cancelled || !topo || topo.length === 0) return;
      monitorsRef.current = topo;
      setMonitors(topo);
    };

    void refreshTopology();

    const pollInterval = setInterval(async () => {
      if (!isTauriAvailable() || cancelled) return;
      const curSim = simRef.current;
      const curMons = monitorsRef.current;
      if (!curSim || curMons.length === 0) return;

      const [ledges, fsMons] = await Promise.all([
        tauriInvoke<WindowLedge[]>("get_monitor_window_ledges", {
          monitorIndex: curSim.monitorIndex,
        }).catch(() => []),
        tauriInvoke<number[]>("get_fullscreen_monitors").catch(() => []),
      ]);
      if (cancelled) return;
      if (Array.isArray(ledges)) {
        ledgesRef.current = ledges;
      }

      if (settings.behavior?.auto_hide_fullscreen !== false && Array.isArray(fsMons)) {
        const { nextState, monitorHopTo } = resolveFullscreenAvoidance(
          curSim,
          curMons,
          fsMons
        );
        if (nextState !== curSim) {
          simRef.current = nextState;
          setSim(nextState);
          if (monitorHopTo !== null) {
            void tauriInvoke("move_pet_overlay_to_monitor", {
              monitorIndex: monitorHopTo,
            }).catch(() => {});
          }
          syncHitRects(nextState, true);
        }
      }
    }, 900);

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
    };
  }, [settings.behavior?.auto_hide_fullscreen, syncHitRects]);

  // Initialize or switch species when activePet changes
  useEffect(() => {
    if (!activePet || monitors.length === 0) return;
    const primaryIdx = Math.max(
      0,
      monitors.findIndex((m) => m.isPrimary)
    );
    const existing = simRef.current;
    if (existing && existing.species === activePet.species) return;
    const initial = createInitialDesktopSimState(
      activePet.species,
      monitors,
      existing?.monitorIndex ?? primaryIdx
    );
    simRef.current = initial;
    setSim(initial);
    syncHitRects(initial, true);
    broadcastRuntimeState(initial, true);
  }, [activePet, broadcastRuntimeState, monitors, syncHitRects]);

  // Listen for commands sent from main pill (`recall_to_app`, `start_expedition`, `cancel_expedition`, `throw_item`)
  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    listen<DesktopPetCommand>("sakura://pet_command", (event) => {
      if (cancelled || !event.payload) return;
      const cur = simRef.current;
      if (!cur) return;

      if (event.payload.type === "recall_to_app") {
        setMenuOpen(false);
        setAskOpen(false);
        const restored = cancelDesktopExpedition(cur, monitorsRef.current);
        simRef.current = restored;
        setSim(restored);
        broadcastRuntimeState(restored, false);
        void tauriInvoke("close_pet_overlay").catch(() => {});
        return;
      }

      if (event.payload.type === "start_expedition") {
        const started = startDesktopExpedition(cur, monitorsRef.current);
        simRef.current = started;
        setSim(started);
        broadcastRuntimeState(started, true);
        showBubble("Je pars vite chercher un trésor ! 🧭");
        return;
      }

      if (event.payload.type === "cancel_expedition") {
        const cancelledState = cancelDesktopExpedition(cur, monitorsRef.current);
        simRef.current = cancelledState;
        setSim(cancelledState);
        broadcastRuntimeState(cancelledState, true);
        showBubble("Me revoilà tout de suite ! 🌸");
        return;
      }

      if (event.payload.type === "throw_item") {
        const item = event.payload.item;
        const withToy: DesktopPetSimState = {
          ...cur,
          thrownToy: {
            item,
            x: cur.x + (cur.facing === "right" ? 90 : -90),
            y: Math.max(40, cur.y - 60),
            vx: cur.facing === "right" ? 210 : -210,
            vy: -280,
            ttlMs: 8000,
          },
        };
        simRef.current = withToy;
        setSim(withToy);
        showBubble(`Attrape ${item.emoji} ${item.name} !`);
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
    };
  }, [broadcastRuntimeState, showBubble]);

  // 60fps desktop roaming physics loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = (now - lastTs) / 1000;
      lastTs = now;
      const cur = simRef.current;
      const curMons = monitorsRef.current;

      if (cur && curMons.length > 0 && activePet) {
        const { nextState, monitorHopTo, foundItem, jumped, caughtToy } =
          stepDesktopPetPhysics(cur, dtSec, curMons, ledgesRef.current, Date.now());

        const expeditionChanged =
          Boolean(cur.expedition?.active) !== Boolean(nextState.expedition?.active);
        simRef.current = nextState;
        setSim(nextState);
        syncHitRects(nextState, false);

        if (monitorHopTo !== null && isTauriAvailable()) {
          void tauriInvoke("move_pet_overlay_to_monitor", {
            monitorIndex: monitorHopTo,
          }).catch(() => {});
          broadcastRuntimeState(nextState, true);
        }

        if (jumped) {
          playPetInteractionSound("jump", soundOptionsRef.current);
        }
        if (caughtToy) {
          playSpeciesVoice(activePet.species, activePet.gender, soundOptionsRef.current);
          void recordPlay();
        }
        if (foundItem) {
          playPetInteractionSound("item_found", soundOptionsRef.current);
          void addExpeditionLoot(foundItem);
          showBubble(`J'ai trouvé ${foundItem.emoji} ${foundItem.name} ! 🎒`, 5500);
          broadcastRuntimeState(nextState, true, foundItem.name);
        } else if (expeditionChanged) {
          broadcastRuntimeState(nextState, true);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activePet, addExpeditionLoot, broadcastRuntimeState, recordPlay, showBubble, syncHitRects]);

  // Re-sync hit rects immediately whenever menu/ask popovers open or close
  useEffect(() => {
    syncHitRects(simRef.current, true);
  }, [menuOpen, askOpen, syncHitRects]);

  const handleReturnToApp = useCallback(() => {
    const cur = simRef.current;
    setMenuOpen(false);
    setAskOpen(false);
    playPetInteractionSound("return_app", soundOptionsRef.current);
    if (cur) {
      broadcastRuntimeState(cur, false);
    }
    void tauriInvoke("close_pet_overlay").catch(() => {});
  }, [broadcastRuntimeState]);

  const handlePetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !simRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOffsetRef.current = {
      dx: e.clientX - simRef.current.x,
      dy: e.clientY - simRef.current.y,
    };
    const next = { ...simRef.current, isDragging: true, grounded: false, perchedLedgeTop: null };
    simRef.current = next;
    setSim(next);
  };

  const handlePetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = simRef.current;
    if (!cur || !activePet) return;

    if (cur.isDragging && dragOffsetRef.current) {
      const next = {
        ...cur,
        x: e.clientX - dragOffsetRef.current.dx,
        y: e.clientY - dragOffsetRef.current.dy,
        vx: 0,
        vy: 0,
      };
      simRef.current = next;
      setSim(next);
      syncHitRects(next, false);
      return;
    }

    // Hover rubbing -> pet the companion right on the desktop!
    const prev = lastPointerRef.current;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    if (!prev) return;
    rubAccumRef.current += Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
    if (rubAccumRef.current >= 58) {
      rubAccumRef.current = 0;
      const happy = { ...cur, mood: "petted" as const };
      simRef.current = happy;
      setSim(happy);
      playPetInteractionSound("pet", soundOptionsRef.current);
      void recordPetting();
    }
  };

  const handlePetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragOffsetRef.current = null;
    if (!simRef.current) return;
    const next = { ...simRef.current, isDragging: false };
    simRef.current = next;
    setSim(next);
  };

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePet || !question.trim()) return;
    const reply = answerPetQuestion({
      question,
      pet: activePet,
      isOutside: true,
      inventoryCount: store.inventory.length,
    });
    setQuestion("");
    setAskOpen(false);
    playPetInteractionSound("dialog_pop", soundOptionsRef.current);
    playSpeciesVoice(activePet.species, activePet.gender, soundOptionsRef.current);
    showBubble(reply.text, 5500);
  };

  if (!activePet || !sim || sim.hiddenByFullscreen || sim.expeditionPhase === "away") {
    return <div className="w-screen h-screen bg-transparent pointer-events-none" />;
  }

  const def = getSpeciesDef(activePet.species);

  return (
    <div
      data-testid="pet-overlay-root"
      className="relative w-screen h-screen bg-transparent overflow-hidden select-none"
    >
      {/* Active Thrown Toy on Desktop */}
      {sim.thrownToy && (
        <div
          className="absolute text-[24px] pointer-events-none drop-shadow-md"
          style={{ left: sim.thrownToy.x, top: sim.thrownToy.y }}
        >
          {sim.thrownToy.item.emoji}
        </div>
      )}

      {/* Companion Sprite Container */}
      <div
        data-testid="desktop-pet-actor"
        onPointerDown={handlePetPointerDown}
        onPointerMove={handlePetPointerMove}
        onPointerUp={handlePetPointerUp}
        onPointerLeave={() => {
          lastPointerRef.current = null;
          rubAccumRef.current = 0;
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setAskOpen(false);
          setMenuOpen((prev) => !prev);
        }}
        className="absolute cursor-grab active:cursor-grabbing"
        style={{
          left: sim.x,
          top: sim.y,
          width: PET_OVERLAY_SIZE,
          height: PET_OVERLAY_SIZE,
        }}
        title={`${activePet.name} — Caresse, déplace ou clic droit pour les actions`}
      >
        {/* Floating Speech Bubble */}
        {bubble && (
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 w-max max-w-[210px] px-2.5 py-1 rounded-2xl bg-white/95 border border-pink-300/70 shadow-md text-[10.5px] font-medium text-[#2A1823] text-center pointer-events-none">
            {bubble}
          </div>
        )}

        {/* Right-click Quick Menu */}
        {menuOpen && (
          <div
            data-testid="desktop-pet-context-menu"
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-[178px] rounded-2xl bg-white/95 border border-pink-300/70 shadow-xl p-1.5 flex flex-col gap-0.5 text-[#2A1823] z-30"
          >
            <div className="px-2 py-0.5 text-[10px] font-bold text-pink-700 border-b border-pink-100 mb-0.5 flex items-center justify-between">
              <span className="truncate">{activePet.name}</span>
              <span>{activePet.gender === "female" ? "♀" : "♂"}</span>
            </div>
            <button
              type="button"
              onClick={handleReturnToApp}
              className="w-full text-left px-2 py-1 rounded-xl text-[10.5px] font-semibold bg-pink-50 hover:bg-pink-100 text-pink-800 cursor-pointer"
            >
              🏠 Rentrer dans l&apos;app
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setAskOpen(true);
              }}
              className="w-full text-left px-2 py-1 rounded-xl text-[10.5px] hover:bg-pink-50 cursor-pointer"
            >
              💬 Poser une question
            </button>
            {def.canExplore && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  const next = sim.expedition?.active
                    ? cancelDesktopExpedition(sim, monitorsRef.current)
                    : startDesktopExpedition(sim, monitorsRef.current);
                  simRef.current = next;
                  setSim(next);
                  broadcastRuntimeState(next, true);
                }}
                className="w-full text-left px-2 py-1 rounded-xl text-[10.5px] hover:bg-pink-50 cursor-pointer"
              >
                {sim.expedition?.active ? "↩ Rappeler maintenant" : "🧭 Chercher un objet"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="w-full text-left px-2 py-1 rounded-xl text-[10px] text-[#6B4A5F] hover:bg-pink-50 cursor-pointer"
            >
              Fermer le menu
            </button>
          </div>
        )}

        {/* Inline Ask Input on Desktop */}
        {askOpen && (
          <form
            onSubmit={handleAskSubmit}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-[205px] rounded-2xl bg-white/95 border border-pink-300/70 shadow-xl p-2 flex flex-col gap-1.5 z-30"
          >
            <input
              type="text"
              value={question}
              autoFocus
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Question pour ${activePet.name}...`}
              className="w-full px-2 py-1 rounded-lg bg-pink-50 border border-pink-200 text-[10.5px] text-[#2A1823] focus:outline-none"
            />
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                onClick={() => setAskOpen(false)}
                className="px-2 py-0.5 rounded-lg text-[9.5px] text-[#6B4A5F] hover:bg-pink-50 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-2.5 py-0.5 rounded-lg bg-pink-500 text-white text-[9.5px] font-semibold cursor-pointer"
              >
                Envoyer
              </button>
            </div>
          </form>
        )}

        <SpeciesSprite
          species={activePet.species}
          gender={activePet.gender}
          showGenderAccent={activePet.show_gender_accent}
          mood={sim.mood}
          facing={sim.facing}
          size={PET_OVERLAY_SIZE}
          heldItemEmoji={sim.carriedItem?.emoji ?? null}
        />
      </div>
    </div>
  );
}
