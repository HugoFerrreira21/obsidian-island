export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  accentColor?: string;
  mode?: "group" | "radiogroup";
  fullWidth?: boolean;
  className?: string;
}

/**
 * Reusable accessible segmented button bar for mutually exclusive settings.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  accentColor = "#EB0028",
  mode = "group",
  fullWidth = false,
  className = "",
}: SegmentedControlProps<T>) {
  const isRadio = mode === "radiogroup";
  return (
    <div
      role={mode}
      aria-label={ariaLabel}
      className={`${fullWidth ? "grid" : "inline-flex items-center"} rounded-lg bg-white/[0.06] border border-white/[0.08] p-0.5 gap-0.5 ${className}`}
      style={fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {options.map((option) => {
        const isActive = option.value === value;
        const a11yProps = isRadio
          ? { role: "radio" as const, "aria-checked": isActive }
          : { "aria-pressed": isActive };
        return (
          <button
            key={option.value}
            type="button"
            data-testid={option.testId}
            {...a11yProps}
            onClick={() => onChange(option.value)}
            className="px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer"
            style={
              isActive
                ? { backgroundColor: accentColor, color: "#FFFFFF" }
                : { color: "rgba(255, 255, 255, 0.60)" }
            }
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
