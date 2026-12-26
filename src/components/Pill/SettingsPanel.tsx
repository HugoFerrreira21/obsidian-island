import { useState, useEffect, useCallback, useMemo, type ChangeEvent } from "react";
import type { AppSettings, DeepPartial, MediaSourceMode } from "../../types/settings";
import { useAutoStart } from "../../hooks/useAutoStart";
import { platformApi } from "../../lib/platform";
import type { useSpotifyPlayer } from "../../hooks/useSpotifyPlayer";
import { createMicroInteractions } from "./animations";
import { resolveReducedMotion } from "./themeTokens";
import { sanitizeHexColor, sanitizeOpacity, type SettingsCategory } from "./settings/settingsFormat";
import { useMonitorMetrics } from "./settings/useMonitorMetrics";
import { useForegroundAppCapture } from "./settings/useForegroundAppCapture";
import { AppearanceSection } from "./settings/AppearanceSection";
import { PositionSection } from "./settings/PositionSection";
import { SpotifySettingsCard } from "./settings/SpotifySettingsCard";
import { FullscreenRulesEditor } from "./settings/FullscreenRulesEditor";
import { LiveActivitiesSection } from "./settings/LiveActivitiesSection";
import { ResetSettingsButton } from "./settings/ResetSettingsButton";
import { playPetInteractionSound } from "../../lib/pet/petSound";

export type { SettingsCategory } from "./settings/settingsFormat";
export { ACCENT_SWATCHES, sanitizeHexColor, sanitizeOpacity } from "./settings/settingsFormat";

export interface SettingsPanelProps {
  settings: AppSettings;
  updateSettings: (partial: DeepPartial<AppSettings>, debounceMs?: number) => Promise<void>;
  resetSettings: () => Promise<void>;
  horizontalOffset?: number;
  currentWidth?: number;
  onHorizontalOffsetChange?: (offset: number, persist?: boolean) => void;
  onMonitorChanged?: (monitorName: string | null, clampedOffset: number) => void;
  spotifyPlayer?: ReturnType<typeof useSpotifyPlayer>;
  activeCategory?: SettingsCategory;
  saveError?: string | null;
}

export function SettingsPanel({
  settings,
  updateSettings,
  resetSettings,
  horizontalOffset = 0,
  currentWidth = 388,
  onHorizontalOffsetChange,
  onMonitorChanged,
  spotifyPlayer,
  activeCategory,
  saveError = null,
}: SettingsPanelProps) {
  const showAppearance = !activeCategory || activeCategory === "appearance";
  const showBehavior = !activeCategory || activeCategory === "behavior";
  const showMedia = !activeCategory || activeCategory === "media";
  const showLiveActivities = !activeCategory || activeCategory === "live_activities";
  const showSystem = !activeCategory || activeCategory === "system";
  const autoStart = useAutoStart();
  const [customHex, setCustomHex] = useState(settings.appearance.accent_color || "#EB0028");
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);

  useEffect(() => {
    setCustomHex(settings.appearance.accent_color || "#EB0028");
  }, [settings.appearance.accent_color]);

  const selectedMonitorName = settings.window?.monitor_name ?? "";
  // Invoked at panel level so the listMonitors fetch, the monitors state and the
  // offset memos live and persist exactly as in the original component.
  const { monitors, maxOffset, clampedHorizontalOffset } = useMonitorMetrics(
    selectedMonitorName,
    currentWidth,
    horizontalOffset
  );

  const mode = settings.appearance.mode === "notch" ? "notch" : "island";
  const opacityPercent = sanitizeOpacity(settings.appearance.opacity);
  const opacityFloat = opacityPercent / 100;
  const useAlbumAccent = settings.appearance.use_album_accent !== false;
  const vinylCover = settings.appearance.vinyl_cover !== false;
  const idleMediaIndicator = settings.layout?.idle_indicators?.media !== false;
  const idleNotificationsIndicator = settings.layout?.idle_indicators?.notifications !== false;
  const autoHideEnabled = settings.behavior?.auto_hide_fullscreen !== false;
  const removeNotificationsFromWindows = Boolean(
    settings.behavior?.remove_notifications_from_windows
  );
  const isSoundOn = settings.behavior?.sound_on_morph ?? true;
  const petSoundEnabled = settings.behavior?.pet_sound_enabled !== false;
  const petSoundVolume = Math.max(
    0,
    Math.min(100, Math.round(settings.behavior?.pet_sound_volume ?? 65))
  );
  const autoPeekEnabled = Boolean(settings.behavior?.auto_peek);
  const pauseOtherSessions = Boolean(settings.behavior?.pause_other_sessions);
  const reducedMotionOverride = settings.motion?.reduced_motion_override ?? "system";
  const microInteractions = useMemo(
    () => createMicroInteractions(resolveReducedMotion(reducedMotionOverride)),
    [reducedMotionOverride]
  );
  const animationSpeed = Number.isFinite(settings.motion?.animation_speed)
    ? Math.max(0.5, Math.min(2.0, settings.motion.animation_speed))
    : 1.0;
  const mediaSourceMode: MediaSourceMode =
    settings.behavior?.media_source_mode ?? "music_spotify";
  const yOffset = Math.max(
    0,
    Math.min(40, Math.round(Number.isFinite(settings.window?.y_offset) ? settings.window.y_offset : 0))
  );
  const alwaysHideApps = settings.behavior?.fullscreen_always_hide_apps ?? [];
  const neverHideApps = settings.behavior?.fullscreen_never_hide_apps ?? [];
  const savedProfileCount = Object.keys(settings.window?.x_offsets_by_monitor ?? {}).length;

  const [ruleInput, setRuleInput] = useState("");
  // Invoked at panel level so captureCountdown, the capture timer and its
  // unmount cleanup keep the original panel-level lifetime.
  const { captureCountdown, handleCaptureForegroundApp } = useForegroundAppCapture(setRuleInput);
  const [spotifyClientIdInput, setSpotifyClientIdInput] = useState(
    spotifyPlayer?.state.clientId ?? ""
  );
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  useEffect(() => {
    if (spotifyPlayer?.state.clientId) {
      setSpotifyClientIdInput((prev) =>
        prev.trim().length === 0 ? spotifyPlayer.state.clientId ?? "" : prev
      );
    }
  }, [spotifyPlayer?.state.clientId]);

  const handleModeChange = useCallback(
    (newMode: "island" | "notch") => {
      void updateSettings({ appearance: { ...settings.appearance, mode: newMode } });
    },
    [settings.appearance, updateSettings]
  );

  const handleOpacityChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const integerVal = sanitizeOpacity(e.target.value);
      void updateSettings({ appearance: { ...settings.appearance, opacity: integerVal } }, 150);
    },
    [settings.appearance, updateSettings]
  );

  const handleAccentChange = useCallback(
    (color: string) => {
      const sanitized = sanitizeHexColor(color);
      setCustomHex(sanitized);
      void updateSettings({ appearance: { ...settings.appearance, accent_color: sanitized } });
    },
    [settings.appearance, updateSettings]
  );

  const handleHexInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      setCustomHex(val);
      if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
        void updateSettings({ appearance: { ...settings.appearance, accent_color: val.toUpperCase() } });
      }
    },
    [settings.appearance, updateSettings]
  );

  const handleToggleAutoStart = useCallback(async () => {
    const next = !autoStart.isEnabled;
    try {
      await autoStart.setEnabled(next);
      await updateSettings({
        behavior: { ...settings.behavior, launch_at_startup: next },
      });
    } catch (e) {
      console.warn("[SettingsPanel] Failed to toggle autostart", e);
    }
  }, [autoStart, settings.behavior, updateSettings]);

  const handleToggleAutoHide = useCallback(async () => {
    const next = !autoHideEnabled;
    await updateSettings({
      behavior: { ...settings.behavior, auto_hide_fullscreen: next },
    });
  }, [autoHideEnabled, settings.behavior, updateSettings]);

  const handleToggleSound = useCallback(async () => {
    const next = !isSoundOn;
    await updateSettings({
      behavior: { ...settings.behavior, sound_on_morph: next },
    });
  }, [isSoundOn, settings.behavior, updateSettings]);

  const handleConfirmReset = useCallback(async () => {
    try {
      await resetSettings();
      onHorizontalOffsetChange?.(0, true);
      if (selectedMonitorName) {
        await platformApi.setTargetMonitor(null).catch(() => {});
      }
      setConfirmReset(false);
      setResetSuccess(true);
      setTimeout(() => setResetSuccess(false), 2000);
    } catch (e) {
      console.warn("[SettingsPanel] Failed to reset settings", e);
    }
  }, [currentWidth, onHorizontalOffsetChange, resetSettings, selectedMonitorName]);

  const handleMonitorChange = useCallback(
    async (e: ChangeEvent<HTMLSelectElement>) => {
      const nextName = e.target.value ? e.target.value : null;
      try {
        const clamped = await platformApi.setTargetMonitor(nextName);
        const safeOffset = typeof clamped === "number" && Number.isFinite(clamped) ? clamped : 0;
        onMonitorChanged?.(nextName, safeOffset);
        await updateSettings({
          window: { monitor_name: nextName, x_offset: safeOffset },
        });
      } catch (err) {
        console.warn("[SettingsPanel] Failed to switch monitor", err);
      }
    },
    [currentWidth, onMonitorChanged, updateSettings]
  );

  const handleOffsetSliderChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const nextVal = Math.round(Number(e.target.value));
      onHorizontalOffsetChange?.(nextVal, false);
    },
    [onHorizontalOffsetChange]
  );

  const handleOffsetSliderCommit = useCallback(
    (e: React.SyntheticEvent<HTMLInputElement>) => {
      const nextVal = Math.round(Number(e.currentTarget.value));
      onHorizontalOffsetChange?.(nextVal, true);
    },
    [onHorizontalOffsetChange]
  );

  const handleYOffsetChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const nextY = Math.max(0, Math.min(40, Math.round(Number(e.target.value))));
      void updateSettings({ window: { y_offset: nextY } }, 80);
    },
    [updateSettings]
  );

  const handleAddFullscreenRule = useCallback(
    (target: "always" | "never") => {
      const clean = ruleInput.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      const nextAlways = alwaysHideApps.filter((a) => a.toLowerCase() !== lower);
      const nextNever = neverHideApps.filter((a) => a.toLowerCase() !== lower);
      if (target === "always") {
        nextAlways.push(clean);
      } else {
        nextNever.push(clean);
      }
      setRuleInput("");
      void updateSettings({
        behavior: {
          fullscreen_always_hide_apps: nextAlways,
          fullscreen_never_hide_apps: nextNever,
        },
      });
    },
    [alwaysHideApps, neverHideApps, ruleInput, updateSettings]
  );

  const handleRemoveFullscreenRule = useCallback(
    (target: "always" | "never", procName: string) => {
      const lower = procName.toLowerCase();
      if (target === "always") {
        void updateSettings({
          behavior: {
            fullscreen_always_hide_apps: alwaysHideApps.filter((a) => a.toLowerCase() !== lower),
          },
        });
      } else {
        void updateSettings({
          behavior: {
            fullscreen_never_hide_apps: neverHideApps.filter((a) => a.toLowerCase() !== lower),
          },
        });
      }
    },
    [alwaysHideApps, neverHideApps, updateSettings]
  );

  return (
    <div
      className="flex flex-col gap-2.5 flex-1 min-h-0 overflow-y-auto px-1 pr-1.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      role="form"
      aria-label="Réglages de l'application"
    >
      {saveError && (
        <div
          role="alert"
          data-testid="settings-save-error"
          className="rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200"
        >
          Échec de l’enregistrement des réglages : {saveError}
        </div>
      )}

      {/* Group 1: Apparence + Group 2: Position & Écran */}
      {showAppearance && (
        <>
          <AppearanceSection
            settings={settings}
            updateSettings={updateSettings}
            customHex={customHex}
            mode={mode}
            opacityPercent={opacityPercent}
            opacityFloat={opacityFloat}
            useAlbumAccent={useAlbumAccent}
            vinylCover={vinylCover}
            idleMediaIndicator={idleMediaIndicator}
            idleNotificationsIndicator={idleNotificationsIndicator}
            handleModeChange={handleModeChange}
            handleOpacityChange={handleOpacityChange}
            handleAccentChange={handleAccentChange}
            handleHexInputChange={handleHexInputChange}
          />
          <PositionSection
            selectedMonitorName={selectedMonitorName}
            monitors={monitors}
            maxOffset={maxOffset}
            clampedHorizontalOffset={clampedHorizontalOffset}
            yOffset={yOffset}
            savedProfileCount={savedProfileCount}
            handleMonitorChange={handleMonitorChange}
            handleOffsetSliderChange={handleOffsetSliderChange}
            handleOffsetSliderCommit={handleOffsetSliderCommit}
            handleYOffsetChange={handleYOffsetChange}
            onHorizontalOffsetChange={onHorizontalOffsetChange}
          />
        </>
      )}

      {/* Group 3: Système, Comportement & Musique */}
      {(showSystem || showBehavior || showMedia) && (
      <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5">
        <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
          {activeCategory === "behavior"
            ? "Comportement & Plein écran"
            : activeCategory === "media"
            ? "Musique & Spotify"
            : "Système & Effets"}
        </span>

        {/* Autostart Toggle */}
        {showSystem && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-white/85">Lancement au démarrage</div>
            <div className="text-[10px] text-white/45">Démarrer Obsidian Island avec Windows</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoStart.isEnabled}
            data-testid="autostart-toggle"
            disabled={autoStart.isLoading}
            onClick={handleToggleAutoStart}
            className={`relative w-8 h-[18px] rounded-full transition-colors ${
              autoStart.isEnabled ? "bg-indigo-500" : "bg-white/15"
            } ${autoStart.isLoading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                autoStart.isEnabled ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        )}

        {/* Fullscreen Auto-Hide Toggle */}
        {showBehavior && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-white/85">Discrétion plein écran</div>
            <div className="text-[10px] text-white/45">Réduire en ligne lumineuse en jeu ou app ciblée</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoHideEnabled}
            data-testid="fullscreen-autohide-toggle"
            onClick={handleToggleAutoHide}
            className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
              autoHideEnabled ? "bg-indigo-500" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                autoHideEnabled ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        )}

        {/* Optional destructive notification interception */}
        {showBehavior && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-white/85">Retirer les notifications de Windows</div>
            <div className="text-[10px] text-white/45">
              Supprime aussi du Centre Windows à leur arrivée. Désactivé par défaut.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={removeNotificationsFromWindows}
            data-testid="remove-notifications-windows-toggle"
            onClick={() => {
              void updateSettings({
                behavior: {
                  ...settings.behavior,
                  remove_notifications_from_windows: !removeNotificationsFromWindows,
                },
              });
            }}
            className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
              removeNotificationsFromWindows ? "bg-indigo-500" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                removeNotificationsFromWindows ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        )}

        {/* Sound Effects Toggle */}
        {showSystem && (
        <>
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-white/85">Effets sonores</div>
            <div className="text-[10px] text-white/45">Son subtil lors des métamorphoses</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isSoundOn}
            data-testid="sound-toggle"
            onClick={handleToggleSound}
            className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
              isSoundOn ? "bg-indigo-500" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                isSoundOn ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Reduced Motion 3-Button Selector */}
        <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">Mouvements réduits</div>
              <div className="text-[10px] text-white/45">
                Contrôler les animations et transitions de l&apos;encoche
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="Mouvements réduits">
            {(
              [
                { value: "system" as const, label: "Système" },
                { value: "on" as const, label: "Activé" },
                { value: "off" as const, label: "Désactivé" },
              ] as const
            ).map((opt) => {
              const active =
                reducedMotionOverride === opt.value ||
                (opt.value === "on" && reducedMotionOverride === "reduce");
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`reduced-motion-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => {
                    void updateSettings({
                      motion: {
                        ...settings.motion,
                        reduced_motion_override: opt.value,
                      },
                    });
                  }}
                  className={`py-1 px-1.5 rounded-lg text-[10.5px] font-medium border transition-all cursor-pointer ${
                    active
                      ? "bg-indigo-500/25 border-indigo-400/50 text-white shadow-sm"
                      : "bg-white/[0.04] border-white/[0.08] text-white/55 hover:text-white/85"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Animation Speed Slider */}
        <div className="flex flex-col gap-1 pt-0.5">
          <div className="flex items-center justify-between">
            <label htmlFor="settings-animation-speed-slider" className="text-[12px] font-medium text-white/85">
              Vitesse d&apos;animation
            </label>
            <span className="text-[11px] font-mono text-white/60 tabular-nums">
              {animationSpeed.toFixed(1)}×
            </span>
          </div>
          <input
            id="settings-animation-speed-slider"
            data-testid="settings-animation-speed-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={animationSpeed}
            onChange={(e) => {
              const nextSpeed = Math.max(
                0.5,
                Math.min(2.0, Math.round(Number(e.target.value) * 10) / 10)
              );
              void updateSettings({
                motion: {
                  ...settings.motion,
                  animation_speed: nextSpeed,
                },
              });
            }}
            aria-label="Vitesse d'animation"
            className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-white/80"
          />
        </div>
        </>
        )}

        {/* Auto-peek Toggle */}
        {showBehavior && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-white/85">Mode Auto-peek</div>
            <div className="text-[10px] text-white/45">Rétracter en ligne lumineuse au repos</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPeekEnabled}
            data-testid="auto-peek-toggle"
            onClick={() => {
              void updateSettings({
                behavior: {
                  ...settings.behavior,
                  auto_peek: !autoPeekEnabled,
                },
              });
            }}
            className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
              autoPeekEnabled ? "bg-indigo-500" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                autoPeekEnabled ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        )}

        {/* Media Source Filter (Music / Spotify priority) */}
        {showMedia && (
        <>
        <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">Sources média</div>
              <div className="text-[10px] text-white/45">
                Ignorer les navigateurs et vidéos, prioriser Spotify
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { value: "music_spotify" as const, label: "Musique" },
                { value: "spotify_only" as const, label: "Spotify" },
                { value: "all" as const, label: "Tout" },
              ] as const
            ).map((opt) => {
              const active = mediaSourceMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`media-source-mode-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => {
                    void updateSettings({
                      behavior: {
                        ...settings.behavior,
                        media_source_mode: opt.value,
                      },
                    });
                  }}
                  className={`py-1 px-1.5 rounded-lg text-[10.5px] font-medium border transition-all cursor-pointer ${
                    active
                      ? "bg-indigo-500/25 border-indigo-400/50 text-white shadow-sm"
                      : "bg-white/[0.04] border-white/[0.08] text-white/55 hover:text-white/85"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-pause Secondary Media Sessions */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
          <div>
            <div className="text-[12px] font-medium text-white/85">
              Pause auto des autres lecteurs
            </div>
            <div className="text-[10px] text-white/45">
              Met en pause les sources secondaires quand la musique démarre
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={pauseOtherSessions}
            data-testid="pause-other-sessions-toggle"
            onClick={() => {
              void updateSettings({
                behavior: {
                  ...settings.behavior,
                  pause_other_sessions: !pauseOtherSessions,
                },
              });
            }}
            className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
              pauseOtherSessions ? "bg-indigo-500" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                pauseOtherSessions ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
        </>
        )}

        {/* Spotify Web API (PKCE OAuth) */}
        {showMedia && spotifyPlayer && (
          <SpotifySettingsCard
            spotifyPlayer={spotifyPlayer}
            spotifyClientIdInput={spotifyClientIdInput}
            copiedRedirect={copiedRedirect}
            setSpotifyClientIdInput={setSpotifyClientIdInput}
            setCopiedRedirect={setCopiedRedirect}
          />
        )}

        {/* Borderless Fullscreen App Rules */}
        {showBehavior && autoHideEnabled && (
          <FullscreenRulesEditor
            alwaysHideApps={alwaysHideApps}
            neverHideApps={neverHideApps}
            ruleInput={ruleInput}
            captureCountdown={captureCountdown}
            setRuleInput={setRuleInput}
            handleAddFullscreenRule={handleAddFullscreenRule}
            handleRemoveFullscreenRule={handleRemoveFullscreenRule}
            handleCaptureForegroundApp={handleCaptureForegroundApp}
          />
        )}
      </div>
      )}

      {/* Group 2b: Live Activities */}
      {showLiveActivities && (
        <LiveActivitiesSection settings={settings} updateSettings={updateSettings} />
      )}

      {/* Group 2c: Bruitages du compagnon Sakura */}
      {showSystem && (
        <div
          data-testid="pet-sound-settings-card"
          className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5"
        >
          <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
            Bruitages du compagnon Sakura
          </span>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">
                Bruitages des animaux
              </div>
              <div className="text-[10px] text-white/45">
                Cris par espèce (♂/♀), caresses, repas, sauts et trésors
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={petSoundEnabled}
              data-testid="pet-sound-enabled-toggle"
              onClick={() => {
                void updateSettings({
                  behavior: {
                    ...settings.behavior,
                    pet_sound_enabled: !petSoundEnabled,
                  },
                });
              }}
              className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
                petSoundEnabled ? "bg-indigo-500" : "bg-white/15"
              }`}
            >
              <span
                className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                  petSoundEnabled ? "translate-x-[14px]" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {petSoundEnabled && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="pet-sound-volume-slider"
                  className="text-[12px] font-medium text-white/85"
                >
                  Volume des bruitages
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-white/60 tabular-nums">
                    {petSoundVolume}%
                  </span>
                  <button
                    type="button"
                    data-testid="pet-sound-preview-btn"
                    onClick={() =>
                      playPetInteractionSound("item_found", {
                        enabled: true,
                        volume: petSoundVolume,
                      })
                    }
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.12] border border-white/[0.14] text-white/85 cursor-pointer"
                  >
                    Tester
                  </button>
                </div>
              </div>
              <input
                id="pet-sound-volume-slider"
                data-testid="pet-sound-volume-slider"
                type="range"
                min="0"
                max="100"
                step="5"
                value={petSoundVolume}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(100, Math.round(Number(e.target.value))));
                  void updateSettings(
                    {
                      behavior: {
                        ...settings.behavior,
                        pet_sound_volume: val,
                      },
                    },
                    120
                  );
                }}
                className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-pink-500"
              />
            </div>
          )}
        </div>
      )}

      {/* Group 3: Réinitialisation */}
      {showSystem && (
        <ResetSettingsButton
          confirmReset={confirmReset}
          resetSuccess={resetSuccess}
          setConfirmReset={setConfirmReset}
          handleConfirmReset={handleConfirmReset}
          microInteractions={microInteractions}
        />
      )}
    </div>
  );
}
