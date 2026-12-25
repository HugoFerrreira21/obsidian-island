import type { Dispatch, SetStateAction } from "react";

export interface FullscreenRulesEditorProps {
  alwaysHideApps: string[];
  neverHideApps: string[];
  ruleInput: string;
  captureCountdown: number | null;
  setRuleInput: Dispatch<SetStateAction<string>>;
  handleAddFullscreenRule: (target: "always" | "never") => void;
  handleRemoveFullscreenRule: (target: "always" | "never", procName: string) => void;
  handleCaptureForegroundApp: () => void;
}

/**
 * Borderless fullscreen app rules editor — purely presentational.
 * ruleInput/captureCountdown states, the capture timer and its cleanup live in
 * SettingsPanel (via useForegroundAppCapture invoked there), so a capture in
 * progress survives category switches exactly as in the original component.
 */
export function FullscreenRulesEditor({
  alwaysHideApps,
  neverHideApps,
  ruleInput,
  captureCountdown,
  setRuleInput,
  handleAddFullscreenRule,
  handleRemoveFullscreenRule,
  handleCaptureForegroundApp,
}: FullscreenRulesEditorProps) {
  return (
    <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.06]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-white/80">
          Règles apps plein écran
        </span>
        <button
          type="button"
          data-testid="fullscreen-capture-app-btn"
          onClick={handleCaptureForegroundApp}
          className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-[10px] font-medium text-white/75 hover:text-white transition-colors cursor-pointer"
        >
          {captureCountdown !== null
            ? `Focus app (${captureCountdown}s)…`
            : "Capturer l'app"}
        </button>
      </div>
      <div className="flex items-center gap-1">
        <input
          type="text"
          data-testid="fullscreen-rule-input"
          value={ruleInput}
          onChange={(e) => setRuleInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAddFullscreenRule("always");
            }
          }}
          placeholder="ex: eldenring.exe"
          aria-label="Nom du processus"
          className="flex-1 min-w-0 px-2 py-1 rounded bg-white/[0.06] border border-white/[0.1] text-[10.5px] text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
        />
        <button
          type="button"
          data-testid="fullscreen-add-always-btn"
          onClick={() => handleAddFullscreenRule("always")}
          className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-[10px] font-medium text-rose-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          + Réduire
        </button>
        <button
          type="button"
          data-testid="fullscreen-add-never-btn"
          onClick={() => handleAddFullscreenRule("never")}
          className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/30 text-[10px] font-medium text-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          + Exception
        </button>
      </div>
      {(alwaysHideApps.length > 0 || neverHideApps.length > 0) && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {alwaysHideApps.map((appName) => (
            <button
              key={`always-${appName}`}
              type="button"
              data-testid={`fullscreen-always-chip-${appName}`}
              onClick={() => handleRemoveFullscreenRule("always", appName)}
              title="Réduire en ligne lumineuse — cliquer pour retirer"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/30 text-[9.5px] text-rose-200 hover:bg-rose-500/25 cursor-pointer"
            >
              <span>Réduire: {appName}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
          {neverHideApps.map((appName) => (
            <button
              key={`never-${appName}`}
              type="button"
              data-testid={`fullscreen-never-chip-${appName}`}
              onClick={() => handleRemoveFullscreenRule("never", appName)}
              title="Exception (ne jamais réduire) — cliquer pour retirer"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[9.5px] text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
            >
              <span>Exclure: {appName}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
