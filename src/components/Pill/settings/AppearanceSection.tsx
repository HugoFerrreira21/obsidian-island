import type { ChangeEvent } from "react";
import type { AppSettings } from "../../../types/settings";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import { ACCENT_SWATCHES, type UpdateSettingsFn } from "./settingsFormat";

export interface AppearanceSectionProps {
  settings: AppSettings;
  updateSettings: UpdateSettingsFn;
  customHex: string;
  mode: "island" | "notch";
  opacityPercent: number;
  opacityFloat: number;
  useAlbumAccent: boolean;
  vinylCover: boolean;
  idleMediaIndicator: boolean;
  idleNotificationsIndicator: boolean;
  handleModeChange: (newMode: "island" | "notch") => void;
  handleOpacityChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handleAccentChange: (color: string) => void;
  handleHexInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
}

/**
 * Group 1 "Apparence" card — purely presentational.
 * State (customHex) and handlers live in SettingsPanel so their lifetime
 * matches the original component (persisted across category switches).
 */
export function AppearanceSection({
  settings,
  updateSettings,
  customHex,
  mode,
  opacityPercent,
  opacityFloat,
  useAlbumAccent,
  vinylCover,
  idleMediaIndicator,
  idleNotificationsIndicator,
  handleModeChange,
  handleOpacityChange,
  handleAccentChange,
  handleHexInputChange,
}: AppearanceSectionProps) {
  const idleClock = settings.layout.idle_indicators;
  const clockEnabled = idleClock.clock !== false;
  const clockFormat = idleClock.clock_format === "12h" ? "12h" : "24h";
  const clockDate = idleClock.clock_date === true;
  const accentColor = settings.appearance.accent_color || "#EB0028";
  const updateIdleClock = (patch: Partial<AppSettings["layout"]["idle_indicators"]>) => {
    void updateSettings({
      layout: {
        idle_indicators: patch,
      },
    });
  };

  return (
    <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5">
      <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
        Apparence
      </span>

      {/* Display Mode */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[12px] font-medium text-white/85">Mode d'affichage</div>
          <div className="text-[10px] text-white/45">Îlot flottant ou encoche bordée</div>
        </div>
        <SegmentedControl
          mode="radiogroup"
          ariaLabel="Mode d'affichage"
          value={mode}
          onChange={handleModeChange}
          accentColor={accentColor}
          options={[
            { value: "island", label: "Îlot", testId: "mode-island" },
            { value: "notch", label: "Encoche", testId: "mode-notch" },
          ]}
        />
      </div>

      {/* Opacity Slider */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <label htmlFor="settings-opacity-slider" className="text-[12px] font-medium text-white/85">
            Transparence
          </label>
          <span className="text-[11px] font-mono text-white/60 tabular-nums">
            {opacityPercent}%
          </span>
        </div>
        <input
          id="settings-opacity-slider"
          data-testid="settings-opacity-slider"
          type="range"
          min="0.2"
          max="1.0"
          step="0.05"
          value={opacityFloat}
          onChange={handleOpacityChange}
          aria-valuemin={0.2}
          aria-valuemax={1.0}
          aria-valuenow={opacityFloat}
          aria-valuetext={`${opacityPercent}%`}
          className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-white/80"
        />
      </div>

      {/* Accent Color Swatches & Hex */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium text-white/85">Couleur d'accent</span>
          <div className="flex items-center gap-1.5">
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/20"
              style={{ backgroundColor: accentColor }}
              aria-hidden="true"
            />
            <input
              data-testid="accent-hex-input"
              type="text"
              maxLength={7}
              value={customHex}
              onChange={handleHexInputChange}
              placeholder="#EB0028"
              aria-label="Code hexadécimal couleur d'accent"
              className="w-16 px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/[0.12] text-[10.5px] text-white font-mono text-center uppercase focus:outline-none focus:border-white/35"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-1 pt-0.5" role="group" aria-label="Nuances prédéfinies">
          {ACCENT_SWATCHES.map((swatch) => {
            const isSelected = accentColor.toUpperCase() === swatch.value.toUpperCase();
            return (
              <button
                key={swatch.value}
                type="button"
                data-testid={`accent-swatch-${swatch.label.toLowerCase()}`}
                onClick={() => handleAccentChange(swatch.value)}
                aria-label={swatch.label}
                aria-pressed={isSelected}
                className={`w-6 h-6 rounded-full transition-transform flex items-center justify-center ${
                  isSelected
                    ? "ring-2 ring-white ring-offset-2 ring-offset-black/50 scale-105"
                    : "opacity-80 hover:opacity-100 hover:scale-105"
                }`}
                style={{ backgroundColor: swatch.value }}
              >
                {isSelected && (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dynamic Album Accent + Vinyl Toggle */}
      {(
        [
          {
            key: "use_album_accent" as const,
            testId: "album-accent-toggle",
            label: "Halo Ambilight pochette",
            desc: "Extraire la teinte dominante du morceau",
            checked: useAlbumAccent,
          },
          {
            key: "vinyl_cover" as const,
            testId: "vinyl-toggle",
            label: "Pochette Vinyle rotative",
            desc: "Disque animé au lieu de la carte carrée",
            checked: vinylCover,
          },
        ] as const
      ).map((item) => (
        <div key={item.key} className="flex items-center justify-between gap-2 pt-0.5">
          <div>
            <div className="text-[12px] font-medium text-white/85">{item.label}</div>
            <div className="text-[10px] text-white/45">{item.desc}</div>
          </div>
          <ToggleSwitch
            checked={item.checked}
            ariaLabel={item.label}
            testId={item.testId}
            accentColor={accentColor}
            onToggle={() => {
              void updateSettings({
                appearance: { [item.key]: !item.checked },
              });
            }}
          />
        </div>
      ))}

      {/* Collapsed Idle Indicators (Media Equalizer & Unread Notifications Badge) */}
      {(
        [
          {
            key: "media" as const,
            testId: "idle-media-indicator-toggle",
            label: "Égaliseur en mode replié",
            desc: "Afficher les barres audio quand l'encoche est fermée",
            checked: idleMediaIndicator,
          },
          {
            key: "notifications" as const,
            testId: "idle-notifications-indicator-toggle",
            label: "Badge notifs en mode replié",
            desc: "Afficher le compteur de notifications non lues",
            checked: idleNotificationsIndicator,
          },
        ] as const
      ).map((item) => (
        <div key={item.key} className="flex items-center justify-between gap-2 pt-0.5">
          <div>
            <div className="text-[12px] font-medium text-white/85">{item.label}</div>
            <div className="text-[10px] text-white/45">{item.desc}</div>
          </div>
          <ToggleSwitch
            checked={item.checked}
            ariaLabel={item.label}
            testId={item.testId}
            accentColor={accentColor}
            onToggle={() => {
              void updateSettings({
                layout: {
                  idle_indicators: { [item.key]: !item.checked },
                },
              });
            }}
          />
        </div>
      ))}

      {/* Collapsed clock preferences */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
        <div>
          <div className="text-[12px] font-medium text-white/85">Horloge en mode replié</div>
          <div className="text-[10px] text-white/45">Afficher l'heure dans la capsule au repos</div>
        </div>
        <ToggleSwitch
          checked={clockEnabled}
          ariaLabel="Horloge en mode replié"
          testId="idle-clock-toggle"
          accentColor={accentColor}
          onToggle={() => updateIdleClock({ clock: !clockEnabled })}
        />
      </div>

      {clockEnabled && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-white/85">Format de l'horloge</span>
            <SegmentedControl
              mode="radiogroup"
              ariaLabel="Format de l'horloge"
              value={clockFormat}
              onChange={(format) => updateIdleClock({ clock_format: format })}
              accentColor={accentColor}
              options={[
                { value: "24h", label: "24 h", testId: "clock-format-24h" },
                { value: "12h", label: "12 h", testId: "clock-format-12h" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">Date sous l'horloge</div>
              <div className="text-[10px] text-white/45">Ajouter le jour et le mois en petit</div>
            </div>
            <ToggleSwitch
              checked={clockDate}
              ariaLabel="Date sous l'horloge"
              testId="idle-clock-date-toggle"
              accentColor={accentColor}
              onToggle={() => updateIdleClock({ clock_date: !clockDate })}
            />
          </div>
        </>
      )}
    </div>
  );
}
