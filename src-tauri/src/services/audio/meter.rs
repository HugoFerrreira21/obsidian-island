use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevelPayload {
    pub peak: f32,
}

/// Normalizes a raw WASAPI peak meter value into `[0.0, 1.0]` with dead-zone clamping.
pub fn sanitize_audio_peak(raw: f32) -> f32 {
    if !raw.is_finite() || raw <= 0.004 {
        0.0
    } else if raw >= 1.0 {
        1.0
    } else {
        raw
    }
}

/// Determines whether an updated peak warrants emitting a frontend IPC event.
pub fn should_emit_peak(prev: f32, next: f32) -> bool {
    if (next == 0.0 && prev != 0.0) || (prev == 0.0 && next > 0.0) {
        return true;
    }
    (next - prev).abs() >= 0.035
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::*;
    use crate::services::com::ensure_com_initialized;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};
    use tauri::Emitter;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, Endpoints::IAudioMeterInformation, IMMDeviceEnumerator,
        MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

    static STARTED: AtomicBool = AtomicBool::new(false);

    unsafe fn acquire_meter() -> Option<IAudioMeterInformation> {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        device.Activate(CLSCTX_ALL, None).ok()
    }

    pub fn start(app_handle: &tauri::AppHandle) {
        if STARTED.swap(true, Ordering::SeqCst) {
            return;
        }
        let handle = app_handle.clone();
        let _ = std::thread::Builder::new()
            .name("obsidian-audio-meter".to_string())
            .spawn(move || {
                ensure_com_initialized();
                let mut meter: Option<IAudioMeterInformation> = unsafe { acquire_meter() };
                let mut last_emitted: f32 = 0.0;
                let mut last_active = Instant::now();
                let mut retry_cooldown = Instant::now();

                loop {
                    let peak_res = unsafe {
                        match meter.as_ref() {
                            Some(m) => m.GetPeakValue().map_err(|_| ()),
                            None => Err(()),
                        }
                    };

                    let raw_peak = match peak_res {
                        Ok(val) => val,
                        Err(_) => {
                            meter = None;
                            if retry_cooldown.elapsed() >= Duration::from_secs(2) {
                                meter = unsafe { acquire_meter() };
                                retry_cooldown = Instant::now();
                            }
                            0.0
                        }
                    };

                    let clean = sanitize_audio_peak(raw_peak);
                    if clean > 0.0 {
                        last_active = Instant::now();
                    }

                    if should_emit_peak(last_emitted, clean) {
                        last_emitted = clean;
                        let _ = handle.emit("audio-level", AudioLevelPayload { peak: clean });
                    }

                    // Adaptive cadence: ~12.5 Hz while audio is active, ~4 Hz when silent
                    let sleep_ms = if last_active.elapsed() < Duration::from_millis(1500) {
                        80
                    } else {
                        250
                    };
                    std::thread::sleep(Duration::from_millis(sleep_ms));
                }
            });
    }
}

pub fn start_audio_level_monitor(app_handle: &tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    win_impl::start(app_handle);
    #[cfg(not(target_os = "windows"))]
    let _ = app_handle;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_audio_peak_clamping_and_deadzone() {
        assert_eq!(sanitize_audio_peak(f32::NAN), 0.0);
        assert_eq!(sanitize_audio_peak(-0.2), 0.0);
        assert_eq!(sanitize_audio_peak(0.002), 0.0);
        assert!((sanitize_audio_peak(0.45) - 0.45).abs() < 1e-6);
        assert_eq!(sanitize_audio_peak(1.4), 1.0);
    }

    #[test]
    fn test_should_emit_peak_hysteresis() {
        assert!(should_emit_peak(0.0, 0.05));
        assert!(should_emit_peak(0.12, 0.0));
        assert!(!should_emit_peak(0.50, 0.51));
        assert!(should_emit_peak(0.50, 0.56));
    }
}
