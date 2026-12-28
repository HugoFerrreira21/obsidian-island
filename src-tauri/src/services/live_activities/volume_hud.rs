use super::types::VolumeHudPayload;
use std::sync::{Mutex, OnceLock};
use tauri::AppHandle;

static LAST_VOLUME_STATE: OnceLock<Mutex<Option<VolumeHudPayload>>> = OnceLock::new();

fn last_volume_lock() -> &'static Mutex<Option<VolumeHudPayload>> {
    LAST_VOLUME_STATE.get_or_init(|| Mutex::new(None))
}

pub fn scalar_to_percent(scalar: f32) -> u32 {
    if !scalar.is_finite() {
        return 0;
    }
    (scalar.clamp(0.0, 1.0) * 100.0).round() as u32
}

pub fn step_volume_percent(current: u32, delta: i32) -> u32 {
    let clamped_current = current.min(100) as i32;
    clamped_current.saturating_add(delta).clamp(0, 100) as u32
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use crate::services::com::ensure_com_initialized;
    use tauri::Emitter;
    use windows::core::implement;
    use windows::Win32::Media::Audio::Endpoints::{
        IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl,
    };
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
        AUDIO_VOLUME_NOTIFICATION_DATA,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};

    #[implement(IAudioEndpointVolumeCallback)]
    struct EndpointVolumeCallback {
        app: AppHandle,
    }

    impl IAudioEndpointVolumeCallback_Impl for EndpointVolumeCallback_Impl {
        fn OnNotify(
            &self,
            pnotify: *mut AUDIO_VOLUME_NOTIFICATION_DATA,
        ) -> windows::core::Result<()> {
            if pnotify.is_null() {
                return Ok(());
            }
            let data = unsafe { &*pnotify };
            let payload = VolumeHudPayload {
                level: scalar_to_percent(data.fMasterVolume),
                is_muted: data.bMuted.as_bool(),
            };

            let mut should_emit = false;
            if let Ok(mut guard) = last_volume_lock().lock() {
                if guard.as_ref() != Some(&payload) {
                    *guard = Some(payload.clone());
                    should_emit = true;
                }
            }

            if should_emit && crate::services::global_supervisor().is_volume_hud_enabled() {
                let _ = self.app.emit("live-volume-changed", payload);
            }
            Ok(())
        }
    }

    unsafe fn get_device_id(device: &IMMDevice) -> Option<String> {
        let Ok(pwstr) = device.GetId() else {
            return None;
        };
        let s = pwstr.to_string().ok();
        CoTaskMemFree(Some(pwstr.as_ptr() as *const _));
        s
    }

    pub fn read_current_volume() -> Result<VolumeHudPayload, String> {
        ensure_com_initialized();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Failed to create enumerator: {}", e))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("Failed to get audio render endpoint: {}", e))?;
            let vol: IAudioEndpointVolume = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("Failed to activate volume endpoint: {}", e))?;
            let scalar = vol
                .GetMasterVolumeLevelScalar()
                .map_err(|e| format!("Failed to read scalar volume: {}", e))?;
            let muted = vol
                .GetMute()
                .map_err(|e| format!("Failed to read mute state: {}", e))?
                .as_bool();
            Ok(VolumeHudPayload {
                level: scalar_to_percent(scalar),
                is_muted: muted,
            })
        }
    }

    pub fn adjust_delta(delta: i32) -> Result<VolumeHudPayload, String> {
        ensure_com_initialized();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Failed to create enumerator: {}", e))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("Failed to get audio render endpoint: {}", e))?;
            let vol: IAudioEndpointVolume = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("Failed to activate volume endpoint: {}", e))?;

            let current_scalar = vol
                .GetMasterVolumeLevelScalar()
                .map_err(|e| format!("Failed to read scalar volume: {}", e))?;
            let current_pct = scalar_to_percent(current_scalar);
            let target_pct = step_volume_percent(current_pct, delta);
            let target_scalar = (target_pct as f32) / 100.0;

            vol.SetMasterVolumeLevelScalar(target_scalar, std::ptr::null())
                .map_err(|e| format!("Failed to update volume scalar: {}", e))?;

            let mut is_muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            if is_muted && delta > 0 {
                let _ = vol.SetMute(false, std::ptr::null());
                is_muted = false;
            }

            let payload = VolumeHudPayload {
                level: target_pct,
                is_muted,
            };
            if let Ok(mut guard) = last_volume_lock().lock() {
                *guard = Some(payload.clone());
            }
            Ok(payload)
        }
    }

    pub fn start_volume_hud_listener(app: AppHandle) {
        if let Ok(initial) = read_current_volume() {
            if let Ok(mut guard) = last_volume_lock().lock() {
                *guard = Some(initial);
            }
        }

        std::thread::spawn(move || {
            ensure_com_initialized();
            let mut active_id: Option<String> = None;
            let mut active_vol: Option<IAudioEndpointVolume> = None;
            let callback: IAudioEndpointVolumeCallback =
                EndpointVolumeCallback { app: app.clone() }.into();

            loop {
                if crate::services::global_supervisor().is_shutdown_requested() {
                    if let Some(prev) = active_vol.take() {
                        unsafe {
                            let _ = prev.UnregisterControlChangeNotify(&callback);
                        }
                    }
                    break;
                }
                if !crate::services::global_supervisor().is_volume_hud_enabled() {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    continue;
                }
                unsafe {
                    if let Ok(enumerator) = CoCreateInstance::<_, IMMDeviceEnumerator>(
                        &MMDeviceEnumerator,
                        None,
                        CLSCTX_ALL,
                    ) {
                        if let Ok(device) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) {
                            let new_id = get_device_id(&device);
                            if new_id.is_some() && new_id != active_id {
                                if let Some(prev) = active_vol.take() {
                                    let _ = prev.UnregisterControlChangeNotify(&callback);
                                }
                                if let Ok(vol) =
                                    device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
                                {
                                    if vol.RegisterControlChangeNotify(&callback).is_ok() {
                                        if let (Ok(s), Ok(m)) =
                                            (vol.GetMasterVolumeLevelScalar(), vol.GetMute())
                                        {
                                            let snap = VolumeHudPayload {
                                                level: scalar_to_percent(s),
                                                is_muted: m.as_bool(),
                                            };
                                            if let Ok(mut guard) = last_volume_lock().lock() {
                                                *guard = Some(snap);
                                            }
                                        }
                                        active_vol = Some(vol);
                                        active_id = new_id;
                                    }
                                }
                            }
                        }
                    }
                }

                std::thread::sleep(std::time::Duration::from_secs(5));
            }
        });
    }
}

pub fn current_volume_snapshot() -> VolumeHudPayload {
    #[cfg(target_os = "windows")]
    {
        win::read_current_volume().unwrap_or_default()
    }
    #[cfg(not(target_os = "windows"))]
    {
        VolumeHudPayload::default()
    }
}

pub fn setup_volume_hud(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win::start_volume_hud_listener(app.clone());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[tauri::command(async)]
pub fn adjust_system_volume_delta(delta: i32) -> Result<VolumeHudPayload, String> {
    #[cfg(target_os = "windows")]
    {
        win::adjust_delta(delta)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = delta;
        Err("Volume control not supported on this platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{scalar_to_percent, step_volume_percent};

    #[test]
    fn test_scalar_to_percent_and_clamping() {
        assert_eq!(scalar_to_percent(0.0), 0);
        assert_eq!(scalar_to_percent(0.5), 50);
        assert_eq!(scalar_to_percent(1.0), 100);
        assert_eq!(scalar_to_percent(1.35), 100);
        assert_eq!(scalar_to_percent(-0.2), 0);
        assert_eq!(scalar_to_percent(f32::NAN), 0);
    }

    #[test]
    fn test_step_volume_percent_clamping() {
        assert_eq!(step_volume_percent(50, 4), 54);
        assert_eq!(step_volume_percent(98, 4), 100);
        assert_eq!(step_volume_percent(2, -4), 0);
    }
}
