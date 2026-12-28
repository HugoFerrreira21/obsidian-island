export interface ToggleSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel?: string;
  accentColor?: string;
  disabled?: boolean;
  testId?: string;
}

/**
 * Reusable accessible toggle switch shared across SettingsPanel,
 * AppearanceSection, and LiveActivitiesSection.
 */
export function ToggleSwitch({
  checked,
  onToggle,
  ariaLabel,
  accentColor = "#EB0028",
  disabled = false,
  testId,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      onClick={onToggle}
      className="relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      style={{
        backgroundColor: checked ? accentColor : "rgba(255, 255, 255, 0.14)",
        borderColor: checked ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.12)",
      }}
    >
      <span
        className={`inline-block h-[14px] w-[14px] rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-[15px]" : "translate-x-[1px]"
        }`}
      />
    </button>
  );
}
