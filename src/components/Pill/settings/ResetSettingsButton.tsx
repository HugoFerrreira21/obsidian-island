import type { Dispatch, SetStateAction } from "react";
import { motion, AnimatePresence } from "motion/react";
import type { createMicroInteractions } from "../animations";

export interface ResetSettingsButtonProps {
  confirmReset: boolean;
  resetSuccess: boolean;
  setConfirmReset: Dispatch<SetStateAction<boolean>>;
  handleConfirmReset: () => Promise<void>;
  microInteractions: ReturnType<typeof createMicroInteractions>;
}

/**
 * Reset block (button / confirm / success) — purely presentational.
 * confirmReset/resetSuccess states, handleConfirmReset and the microInteractions
 * memo live in SettingsPanel so they persist across category switches and keep
 * the original dependency arrays, as in the original component.
 */
export function ResetSettingsButton({
  confirmReset,
  resetSuccess,
  setConfirmReset,
  handleConfirmReset,
  microInteractions,
}: ResetSettingsButtonProps) {
  return (
    <div className="pt-0.5">
      <AnimatePresence mode="wait">
        {resetSuccess ? (
          <motion.div
            key="success"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="py-1.5 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-center text-emerald-300 text-[11px] font-medium select-none"
          >
            ✓ Paramètres réinitialisés par défaut
          </motion.div>
        ) : confirmReset ? (
          <motion.div
            key="confirm"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="flex items-center justify-between p-2 rounded-lg bg-red-500/10 border border-red-500/25"
          >
            <span className="text-[11px] text-red-200 font-medium">Réinitialiser tous les réglages ?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="confirm-reset-btn"
                onClick={handleConfirmReset}
                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold transition-colors"
              >
                Oui
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-1 rounded text-white/60 hover:text-white text-[11px] transition-colors"
              >
                Annuler
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="btn"
            type="button"
            data-testid="reset-defaults-btn"
            onClick={() => setConfirmReset(true)}
            className="w-full py-1.5 rounded-lg text-[11px] font-medium text-white/55 hover:text-white/85 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors select-none"
            {...microInteractions.button}
          >
            Réinitialiser les paramètres par défaut
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
