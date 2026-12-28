import type { AppSettings } from "../../../types/settings";
import { ToggleSwitch } from "../../ui/ToggleSwitch";
import type { UpdateSettingsFn } from "./settingsFormat";

export interface LiveActivitiesSectionProps {
  settings: AppSettings;
  updateSettings: UpdateSettingsFn;
}

const LIVE_ACTIVITY_ITEMS = [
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
] as const;

export function LiveActivitiesSection({ settings, updateSettings }: LiveActivitiesSectionProps) {
  const accentColor = settings.appearance?.accent_color || "#EB0028";
  return (
    <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5">
      <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
        Live Activities
      </span>

      {LIVE_ACTIVITY_ITEMS.map((item) => {
        const checked = settings.live_activities?.[item.key] !== false;
        return (
          <div key={item.key} className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-white/85">{item.label}</div>
              <div className="text-[10px] text-white/45">{item.desc}</div>
            </div>
            <ToggleSwitch
              checked={checked}
              testId={item.testId}
              ariaLabel={item.label}
              accentColor={accentColor}
              onToggle={() => {
                void updateSettings({
                  live_activities: { [item.key]: !checked },
                });
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
