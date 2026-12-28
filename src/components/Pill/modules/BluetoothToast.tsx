import { motion } from "motion/react";
import type { BluetoothActivityPayload } from "../../../hooks/useLiveActivities";

export interface BluetoothToastProps {
  device: BluetoothActivityPayload;
  onDismiss?: () => void;
}

function BluetoothKindIcon({ kind, connected }: { kind: string; connected: boolean }) {
  const tone = connected ? "text-sky-300" : "text-white/50";
  if (kind === "audio") {
    return (
      <svg viewBox="0 0 24 24" className={`w-5 h-5 ${tone}`} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 13a8 8 0 0116 0" />
        <rect x="3" y="13" width="4" height="6" rx="1.8" fill="currentColor" fillOpacity="0.22" />
        <rect x="17" y="13" width="4" height="6" rx="1.8" fill="currentColor" fillOpacity="0.22" />
      </svg>
    );
  }
  if (kind === "controller") {
    return (
      <svg viewBox="0 0 24 24" className={`w-5 h-5 ${tone}`} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="8" width="18" height="9" rx="4.5" />
        <path d="M8 11v3m-1.5-1.5h3M15.5 11.5h.01M17.5 13.5h.01" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`w-5 h-5 ${tone}`} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 7l10 10-5 4V3l5 4L7 17" />
    </svg>
  );
}

export function BluetoothToast({ device, onDismiss }: BluetoothToastProps) {
  const batt = typeof device.battery_percent === "number" ? Math.max(0, Math.min(100, device.battery_percent)) : null;

  return (
    <motion.div
      data-testid="live-bluetooth-toast"
      className="w-full h-full flex items-center justify-between gap-3 px-4 select-none cursor-pointer"
      initial={{ opacity: 0, y: -6, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.94 }}
      transition={{ type: "spring", stiffness: 280, damping: 24 }}
      onClick={(e) => {
        e.stopPropagation();
        onDismiss?.();
      }}
      onKeyDown={(e) => {
        if (!onDismiss) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
      role={onDismiss ? "button" : "status"}
      tabIndex={onDismiss ? 0 : undefined}
      aria-live="polite"
      aria-label={
        onDismiss
          ? `${device.name} ${device.connected ? "Bluetooth connecté" : "Bluetooth déconnecté"}, fermer`
          : undefined
      }
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 border ${
            device.connected
              ? "bg-sky-500/15 border-sky-400/30"
              : "bg-white/[0.06] border-white/10"
          }`}
        >
          <BluetoothKindIcon kind={device.device_kind} connected={device.connected} />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[12px] font-semibold text-white/95 truncate">{device.name}</span>
          <span className="text-[10.5px] text-white/55">
            {device.connected ? "Bluetooth connecté" : "Bluetooth déconnecté"}
          </span>
        </div>
      </div>

      {device.connected && batt !== null && (
        <div
          data-testid="bluetooth-battery-pill"
          className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex-shrink-0"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span className="text-[11px] font-semibold text-emerald-300 tabular-nums">{batt}%</span>
        </div>
      )}
    </motion.div>
  );
}
