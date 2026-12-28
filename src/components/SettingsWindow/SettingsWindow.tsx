import { useCallback, useEffect, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSettings } from "../../hooks/useSettings";
import { useSpotifyPlayer } from "../../hooks/useSpotifyPlayer";
import { isTauriAvailable, tauriInvoke } from "../../lib/tauri";
import { SettingsPanel, type SettingsCategory } from "../Pill/SettingsPanel";

declare global {
  interface Window {
    __OBSIDIAN_ISLAND_SETTINGS_CATEGORY__?: string;
  }
}

const VALID_SETTINGS_CATEGORIES: ReadonlySet<SettingsCategory> = new Set([
  "appearance",
  "behavior",
  "media",
  "live_activities",
  "system",
]);

function isValidSettingsCategory(value: unknown): value is SettingsCategory {
  return typeof value === "string" && VALID_SETTINGS_CATEGORIES.has(value as SettingsCategory);
}

export interface SettingsCategoryItem {
  id: SettingsCategory;
  label: string;
  subtitle: string;
  icon: ReactNode;
}

export const SETTINGS_CATEGORIES: SettingsCategoryItem[] = [
  {
    id: "appearance",
    label: "Apparence & Position",
    subtitle: "Style de l'encoche, couleurs, écran cible et marges",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
        <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
        <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
        <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
      </svg>
    ),
  },
  {
    id: "behavior",
    label: "Comportement",
    subtitle: "Mode Auto-peek, plein écran et règles par application",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
        <line x1="8" y1="21" x2="16" y2="21" />
        <line x1="12" y1="17" x2="12" y2="21" />
      </svg>
    ),
  },
  {
    id: "media",
    label: "Musique & Spotify",
    subtitle: "Filtrage des sources média et connexion Spotify Web API",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    ),
  },
  {
    id: "live_activities",
    label: "Live Activities",
    subtitle: "HUD Volume OLED, Bluetooth, Micro/Caméra et Téléchargements",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
  },
  {
    id: "system",
    label: "Système & Effets",
    subtitle: "Démarrage automatique Windows, effets sonores et réinitialisation",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
];

export function SettingsWindow() {
  const { settings, isLoaded, updateSettings, resetSettings, reload, saveError } = useSettings();
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>(() => {
    const initial =
      typeof window !== "undefined" ? window.__OBSIDIAN_ISLAND_SETTINGS_CATEGORY__ : undefined;
    return isValidSettingsCategory(initial) ? initial : "appearance";
  });
  const [isDocumentVisible, setIsDocumentVisible] = useState<boolean>(() =>
    typeof document === "undefined" ? true : !document.hidden
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => setIsDocumentVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);
  const spotifyPlayer = useSpotifyPlayer({
    enabled: isDocumentVisible && activeCategory === "media",
    isExpanded: isDocumentVisible && activeCategory === "media",
  });
  const [horizontalOffset, setHorizontalOffset] = useState<number>(
    () => settings.window?.x_offset ?? 0
  );
  const [currentWidth, setCurrentWidth] = useState(140);

  useEffect(() => {
    if (!isLoaded) return;
    const saved = Number.isFinite(settings.window?.x_offset) ? settings.window.x_offset : 0;
    setHorizontalOffset(saved);
  }, [isLoaded, settings.window?.x_offset]);

  useEffect(() => {
    if (!isTauriAvailable()) return;
    let cancelled = false;
    let unlistenProfile: (() => void) | null = null;
    let unlistenOffset: (() => void) | null = null;
    let unlistenWidth: (() => void) | null = null;
    let unlistenCategory: (() => void) | null = null;

    listen<{ profileKey: string; xOffset: number; monitorName: string | null }>(
      "monitor-profile-changed",
      (event) => {
        if (cancelled) return;
        const nextOffset = Number.isFinite(event.payload?.xOffset) ? event.payload.xOffset : 0;
        setHorizontalOffset(nextOffset);
        void reload();
      }
    )
      .then((fn) => {
        if (cancelled) fn();
        else unlistenProfile = fn;
      })
      .catch(() => {});

    listen<number>("obsidian://x_offset_updated", (event) => {
      if (cancelled) return;
      if (typeof event.payload === "number" && Number.isFinite(event.payload)) {
        setHorizontalOffset(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenOffset = fn;
      })
      .catch(() => {});

    listen<number>("obsidian://window_width_updated", (event) => {
      if (cancelled) return;
      if (typeof event.payload === "number" && Number.isFinite(event.payload) && event.payload > 0) {
        setCurrentWidth(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenWidth = fn;
      })
      .catch(() => {});

    listen<string>("obsidian://open_settings_category", (event) => {
      if (cancelled) return;
      if (isValidSettingsCategory(event.payload)) {
        setActiveCategory(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenCategory = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlistenProfile) unlistenProfile();
      if (unlistenOffset) unlistenOffset();
      if (unlistenWidth) unlistenWidth();
      if (unlistenCategory) unlistenCategory();
    };
  }, [reload]);

  const handleHorizontalOffsetChange = useCallback(
    (offset: number, persist = false) => {
      const clamped = Math.round(offset);
      setHorizontalOffset(clamped);
      // Single persistence path for the pill offset: the native command
      // updates the live offset, recenters the pill and, when persist=true,
      // atomically merges the offset into settings.json (per-monitor profile
      // aware) and broadcasts obsidian://settings_updated, which every
      // useSettings instance converges from. Calling updateSettings here as
      // well used to persist the same offset twice through two independent
      // paths (and could overwrite concurrent changes from the pill window).
      void tauriInvoke("set_x_offset", {
        x_offset: clamped,
        persist,
        // Let the backend measure the actual main pill window. Hard-coding a
        // width here made the settings and overlay clamp offsets differently.
      }).catch(() => {});
    },
    []
  );

  const handleTitlebarPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    if (isTauriAvailable()) {
      void getCurrentWindow().startDragging().catch(() => {});
    }
  }, []);

  const handleMinimize = useCallback(() => {
    if (isTauriAvailable()) {
      void getCurrentWindow().minimize().catch(() => {});
    }
  }, []);

  const handleClose = useCallback(async () => {
    if (isTauriAvailable()) {
      try {
        const win = getCurrentWindow();
        if (typeof win.hide === "function") {
          await win.hide();
        } else {
          await win.close();
        }
      } catch {
        // Ignore window close/hide errors
      }
    }
  }, []);

  const activeCategoryMeta =
    SETTINGS_CATEGORIES.find((c) => c.id === activeCategory) ?? SETTINGS_CATEGORIES[0];
  const accentColor = settings.appearance?.accent_color || "#EB0028";

  return (
    <div
      data-testid="obsidian-settings-window"
      className="w-screen h-screen flex flex-col bg-[#08080d] text-white border border-white/[0.12] overflow-hidden select-none"
    >
      {/* Custom Obsidian Island Titlebar */}
      <div
        data-testid="settings-window-titlebar"
        onPointerDown={handleTitlebarPointerDown}
        className="h-11 px-4 flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02] flex-shrink-0 cursor-default"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 10px ${accentColor}`,
            }}
          />
          <span className="text-[12.5px] font-semibold tracking-tight text-white/95 truncate">
            Obsidian Island — Réglages
          </span>
          <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
            Direct
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="settings-window-minimize-btn"
            onClick={handleMinimize}
            aria-label="Réduire la fenêtre"
            title="Réduire"
            className="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] flex items-center justify-center text-white/65 hover:text-white transition-colors cursor-pointer"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            data-testid="settings-window-close-btn"
            onClick={handleClose}
            aria-label="Fermer les réglages"
            title="Fermer"
            className="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-rose-500/25 border border-white/[0.08] hover:border-rose-400/40 flex items-center justify-center text-white/65 hover:text-rose-200 transition-colors cursor-pointer"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      {/* Main Body: Sidebar + Active Category Content */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Sidebar Navigation */}
        <aside
          aria-label="Catégories de réglages"
          className="w-[215px] flex-shrink-0 border-r border-white/[0.08] bg-white/[0.015] p-3 flex flex-col justify-between gap-2"
        >
          <nav className="flex flex-col gap-1">
            {SETTINGS_CATEGORIES.map((cat) => {
              const isSelected = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`settings-nav-${cat.id}`}
                  aria-current={isSelected ? "page" : undefined}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`relative w-full text-left px-3 py-2.5 rounded-xl text-[12px] font-medium transition-colors flex items-center gap-2.5 cursor-pointer ${
                    isSelected
                      ? "text-white font-semibold"
                      : "text-white/55 hover:text-white/85 hover:bg-white/[0.04]"
                  }`}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="settings-sidebar-active"
                      className="absolute inset-0 rounded-xl bg-white/[0.09] border border-white/[0.14]"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    />
                  )}
                  <span
                    className="relative z-10 flex-shrink-0"
                    style={{ color: isSelected ? accentColor : undefined }}
                  >
                    {cat.icon}
                  </span>
                  <span className="relative z-10 truncate">{cat.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.06] text-[10px] text-white/40 leading-relaxed">
            Les modifications sont appliquées instantanément sur l&apos;encoche.
          </div>
        </aside>

        {/* Right Category Content */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 p-5 overflow-y-auto">
          <header className="mb-4 pb-3 border-b border-white/[0.08] flex items-center gap-2.5 flex-shrink-0">
            <div
              className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center flex-shrink-0"
              style={{ color: accentColor }}
            >
              {activeCategoryMeta.icon}
            </div>
            <div className="min-w-0">
              <h1 className="text-[15px] font-semibold text-white leading-tight">
                {activeCategoryMeta.label}
              </h1>
              <p className="text-[11px] text-white/45 truncate mt-0.5">
                {activeCategoryMeta.subtitle}
              </p>
            </div>
          </header>

          <div className="flex-1 min-h-0 flex flex-col max-w-[520px]">
            <SettingsPanel
              settings={settings}
              updateSettings={updateSettings}
              resetSettings={resetSettings}
              horizontalOffset={horizontalOffset}
              currentWidth={currentWidth}
              onHorizontalOffsetChange={handleHorizontalOffsetChange}
              onMonitorChanged={(_monitorName, clampedOffset) => {
                setHorizontalOffset(clampedOffset);
              }}
              spotifyPlayer={spotifyPlayer}
              activeCategory={activeCategory}
              saveError={saveError}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
