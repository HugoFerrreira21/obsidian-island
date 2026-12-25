import type { AppSettings } from "../../../types/settings";
import type { UpdateSettingsFn } from "./settingsFormat";

export interface LiveActivitiesSectionProps {
  settings: AppSettings;
  updateSettings: UpdateSettingsFn;
}

/** Group 2b "Live Activities" card, extracted from SettingsPanel unchanged. */
export function LiveActivitiesSection({ settings, updateSettings }: LiveActivitiesSectionProps) {
  return (
    <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5">
      <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
        Live Activities
      </span>

      {(
        [
          {
            key: "volume_hud" as const,
            testId: "live-volume-toggle",
            label: "HUD Volume OLED",
            desc: "Barre volume fluide (touches & molette)",
          },
          {
            key: "bluetooth_toast" as const,
            testId: "live-bluetooth-toggle",
            label: "Toast Bluetooth",
            desc: "Carte connexion & batterie périphérique",
          },
          {
            key: "mic_cam_indicator" as const,
            testId: "live-privacy-toggle",
            label: "Voyants Micro / Caméra",
            desc: "Indicateurs actifs + mute micro en 1 clic",
          },
          {
            key: "downloads_progress" as const,
            testId: "live-downloads-toggle",
            label: "Suivi Téléchargements",
            desc: "Progression & ouverture rapide du dossier",
          },
        ] as const
      ).map((item) => {
        const checked = settings.live_activities?.[item.key] !== false;
        return (
          <div key={item.key} className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">{item.label}</div>
              <div className="text-[10px] text-white/45">{item.desc}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={checked}
              data-testid={item.testId}
              onClick={() => {
                void updateSettings({
                  live_activities: {
                    volume_hud: settings.live_activities?.volume_hud !== false,
                    bluetooth_toast: settings.live_activities?.bluetooth_toast !== false,
                    mic_cam_indicator: settings.live_activities?.mic_cam_indicator !== false,
                    downloads_progress: settings.live_activities?.downloads_progress !== false,
                    [item.key]: !checked,
                  },
                });
              }}
              className={`relative w-8 h-[18px] rounded-full transition-colors cursor-pointer ${
                checked ? "bg-indigo-500" : "bg-white/15"
              }`}
            >
              <span
                className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform ${
                  checked ? "translate-x-[14px]" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        );
      })}
    </div>
  );
}
