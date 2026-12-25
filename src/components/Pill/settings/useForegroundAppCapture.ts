import { useCallback, useEffect, useRef, useState } from "react";
import { tauriInvoke } from "../../../lib/tauri";

export interface ForegroundAppCapture {
  captureCountdown: number | null;
  handleCaptureForegroundApp: () => void;
}

/**
 * 3-second countdown then captures the foreground app process name.
 * The captured name is forwarded through `onCaptured` (SettingsPanel passes its
 * panel-level setRuleInput, as the original component did directly).
 * Invoked from SettingsPanel at panel level so captureCountdown, the interval
 * timer and the unmount cleanup ([] deps) keep the original panel-level
 * lifetime: a capture in progress survives activeCategory switches.
 */
export function useForegroundAppCapture(
  onCaptured: (processName: string) => void
): ForegroundAppCapture {
  const [captureCountdown, setCaptureCountdown] = useState<number | null>(null);
  const captureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onCapturedRef = useRef(onCaptured);

  useEffect(() => {
    onCapturedRef.current = onCaptured;
  }, [onCaptured]);

  useEffect(() => {
    return () => {
      if (captureTimerRef.current) clearInterval(captureTimerRef.current);
    };
  }, []);

  const handleCaptureForegroundApp = useCallback(() => {
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
      setCaptureCountdown(null);
      return;
    }
    let remaining = 3;
    setCaptureCountdown(remaining);
    captureTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCaptureCountdown(remaining);
        return;
      }
      if (captureTimerRef.current) {
        clearInterval(captureTimerRef.current);
        captureTimerRef.current = null;
      }
      setCaptureCountdown(null);
      void tauriInvoke<{ title: string; processName: string; available: boolean }>("get_foreground_app")
        .then((res) => {
          if (res?.processName) {
            onCapturedRef.current(res.processName);
          }
        })
        .catch(() => {});
    }, 1000);
  }, []);

  return { captureCountdown, handleCaptureForegroundApp };
}
