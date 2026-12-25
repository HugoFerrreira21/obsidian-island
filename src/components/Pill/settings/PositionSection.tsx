import type { ChangeEvent, SyntheticEvent } from "react";
import type { MonitorInfo } from "../../../lib/platform/types";

export interface PositionSectionProps {
  selectedMonitorName: string;
  monitors: MonitorInfo[];
  maxOffset: number;
  clampedHorizontalOffset: number;
  yOffset: number;
  savedProfileCount: number;
  handleMonitorChange: (e: ChangeEvent<HTMLSelectElement>) => Promise<void>;
  handleOffsetSliderChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handleOffsetSliderCommit: (e: SyntheticEvent<HTMLInputElement>) => void;
  handleYOffsetChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onHorizontalOffsetChange?: (offset: number, persist?: boolean) => void;
}

/**
 * Group 2 "Position & Écran" card — purely presentational.
 * monitors/maxOffset/clampedHorizontalOffset come from useMonitorMetrics
 * invoked in SettingsPanel (fetch at panel mount, persisted across switches).
 */
export function PositionSection({
  selectedMonitorName,
  monitors,
  maxOffset,
  clampedHorizontalOffset,
  yOffset,
  savedProfileCount,
  handleMonitorChange,
  handleOffsetSliderChange,
  handleOffsetSliderCommit,
  handleYOffsetChange,
  onHorizontalOffsetChange,
}: PositionSectionProps) {
  return (
    <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-2.5 flex flex-col gap-2.5">
      <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase select-none">
        Position &amp; Écran
      </span>

      {/* Monitor Selector */}
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="settings-monitor-select" className="text-[12px] font-medium text-white/85">
          Écran cible
        </label>
        <select
          id="settings-monitor-select"
          data-testid="monitor-select"
          value={selectedMonitorName}
          onChange={handleMonitorChange}
          className="max-w-[185px] px-2 py-1 rounded-lg bg-white/[0.08] border border-white/[0.12] text-[11px] text-white focus:outline-none focus:border-white/35 cursor-pointer"
        >
          <option value="" className="bg-[#0a0a10] text-white">
            Écran principal (auto)
          </option>
          {monitors.map((m) => (
            <option key={m.name} value={m.name} className="bg-[#0a0a10] text-white">
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {/* Horizontal Position Slider + Quick Buttons */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="settings-x-offset-slider" className="text-[12px] font-medium text-white/85">
            Position horizontale
          </label>
          <span className="text-[11px] font-mono text-white/60 tabular-nums">
            {clampedHorizontalOffset > 0 ? `+${clampedHorizontalOffset}` : clampedHorizontalOffset} px
          </span>
        </div>
        <input
          id="settings-x-offset-slider"
          data-testid="settings-x-offset-slider"
          type="range"
          min={-maxOffset}
          max={maxOffset}
          step={4}
          value={clampedHorizontalOffset}
          onChange={handleOffsetSliderChange}
          onPointerUp={handleOffsetSliderCommit}
          onKeyUp={handleOffsetSliderCommit}
          aria-label="Position horizontale"
          className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-white/80"
        />
        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            data-testid="pos-left-btn"
            onClick={() => onHorizontalOffsetChange?.(-maxOffset, true)}
            className="py-1 rounded-md text-[10.5px] font-medium bg-white/[0.06] hover:bg-white/[0.13] text-white/75 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
          >
            ◀ Gauche
          </button>
          <button
            type="button"
            data-testid="pos-center-btn"
            onClick={() => onHorizontalOffsetChange?.(0, true)}
            className="py-1 rounded-md text-[10.5px] font-medium bg-white/[0.06] hover:bg-white/[0.13] text-white/75 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
          >
            • Centrer
          </button>
          <button
            type="button"
            data-testid="pos-right-btn"
            onClick={() => onHorizontalOffsetChange?.(maxOffset, true)}
            className="py-1 rounded-md text-[10.5px] font-medium bg-white/[0.06] hover:bg-white/[0.13] text-white/75 hover:text-white border border-white/[0.08] transition-colors cursor-pointer"
          >
            Droite ▶
          </button>
        </div>
      </div>

      {/* Top Margin (y_offset) Slider */}
      <div className="flex flex-col gap-1 pt-0.5">
        <div className="flex items-center justify-between">
          <label htmlFor="settings-y-offset-slider" className="text-[12px] font-medium text-white/85">
            Marge haute (Y)
          </label>
          <div className="flex items-center gap-1.5">
            {savedProfileCount > 0 && (
              <span
                data-testid="monitor-profile-count"
                className="text-[9.5px] font-medium px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-white/55"
                title="Position horizontale mémorisée par écran"
              >
                {savedProfileCount} profil{savedProfileCount > 1 ? "s" : ""}
              </span>
            )}
            <span className="text-[11px] font-mono text-white/60 tabular-nums">
              {yOffset} px
            </span>
          </div>
        </div>
        <input
          id="settings-y-offset-slider"
          data-testid="settings-y-offset-slider"
          type="range"
          min={0}
          max={40}
          step={2}
          value={yOffset}
          onChange={handleYOffsetChange}
          aria-label="Marge haute verticale"
          className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-white/80"
        />
      </div>
    </div>
  );
}
