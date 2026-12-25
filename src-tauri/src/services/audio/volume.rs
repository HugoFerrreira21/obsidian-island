use super::types::VolumeInfo;
use crate::services::com::ensure_com_initialized;

#[cfg(target_os = "windows")]
use windows::Win32::Media::Audio::{
    eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator,
};
#[cfg(target_os = "windows")]
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_system_volume() -> Result<VolumeInfo, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        let volume: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        let level = volume
            .GetMasterVolumeLevelScalar()
            .map_err(|e| format!("Failed to get volume level: {}", e))?;
        let is_muted = volume
            .GetMute()
            .map_err(|e| format!("Failed to get mute state: {}", e))?
            .as_bool();
        Ok(VolumeInfo {
            level: (level * 100.0).round() as u32,
            is_muted,
        })
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_system_volume() -> Result<VolumeInfo, String> {
    Ok(VolumeInfo {
        level: 0,
        is_muted: false,
    })
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn set_system_volume(level: u32) -> Result<(), String> {
    if level > 100 {
        return Err("Volume level must be 0-100".to_string());
    }
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        let volume: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        volume
            .SetMasterVolumeLevelScalar(level as f32 / 100.0, std::ptr::null())
            .map_err(|e| format!("Failed to set volume: {}", e))?;
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn set_system_volume(_level: u32) -> Result<(), String> {
    Err("Volume control not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn toggle_mute() -> Result<bool, String> {
    ensure_com_initialized();
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("Failed to create device enumerator: {}", e))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Failed to get audio endpoint: {}", e))?;
        let volume: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("Failed to get volume interface: {}", e))?;
        let is_muted = volume
            .GetMute()
            .map_err(|e| format!("Failed to get mute state: {}", e))?
            .as_bool();
        volume
            .SetMute(!is_muted, std::ptr::null())
            .map_err(|e| format!("Failed to toggle mute: {}", e))?;
        Ok(!is_muted)
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn toggle_mute() -> Result<bool, String> {
    Err("Volume control not supported on this platform".to_string())
}
