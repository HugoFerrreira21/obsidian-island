use super::types::PrivacyActivityState;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

static LAST_PRIVACY_STATE: OnceLock<Mutex<PrivacyActivityState>> = OnceLock::new();

fn last_privacy_lock() -> &'static Mutex<PrivacyActivityState> {
    LAST_PRIVACY_STATE.get_or_init(|| Mutex::new(PrivacyActivityState::default()))
}

/// Converts a Windows ConsentStore registry subkey name into a clean human-readable app name.
///
/// Examples:
/// - `C:#Program Files#Discord#app-1.0.9163#Discord.exe` -> `Discord`
/// - `Microsoft.WindowsCamera_8wekyb3d8bbwe` -> `WindowsCamera`
pub fn extract_friendly_app_name(subkey_name: &str) -> String {
    let trimmed = subkey_name.trim();
    if trimmed.is_empty() {
        return "Application".to_string();
    }

    // Win32 NonPackaged path keys use `#` as separator
    if trimmed.contains('#') || trimmed.contains('\\') {
        let leaf = trimmed
            .rsplit(['#', '\\', '/'])
            .next()
            .unwrap_or(trimmed)
            .trim();
        let no_ext = leaf
            .strip_suffix(".exe")
            .or_else(|| leaf.strip_suffix(".EXE"))
            .unwrap_or(leaf)
            .trim();
        return if no_ext.is_empty() {
            "Application".to_string()
        } else {
            no_ext.to_string()
        };
    }

    // UWP Package Family Names: `<Publisher>.<Name>_<PublisherId>`
    let without_hash = trimmed.split('_').next().unwrap_or(trimmed);
    let clean = without_hash
        .strip_prefix("Microsoft.")
        .unwrap_or(without_hash)
        .trim();
    if clean.is_empty() {
        trimmed.to_string()
    } else {
        clean.to_string()
    }
}

/// Extracts the lowercase `.exe` leaf filename from a `NonPackaged` Win32 ConsentStore subkey.
/// Returns `None` for packaged UWP family keys or entries without an executable path/extension.
pub fn extract_executable_leaf(subkey_name: &str) -> Option<String> {
    let trimmed = subkey_name.trim();
    if !(trimmed.contains('#') || trimmed.contains('\\') || trimmed.contains('/')) {
        return None;
    }
    let leaf = trimmed
        .rsplit(['#', '\\', '/'])
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if leaf.ends_with(".exe") {
        Some(leaf)
    } else {
        None
    }
}

pub fn should_report_non_packaged_entry(
    subkey_name: &str,
    last_used_start: u64,
    last_used_stop: u64,
    running_processes: &std::collections::HashSet<String>,
) -> bool {
    if last_used_start == 0 || last_used_stop != 0 {
        return false;
    }
    match extract_executable_leaf(subkey_name) {
        Some(exe) => running_processes.contains(&exe),
        None => false,
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use crate::services::com::ensure_com_initialized;
    use std::collections::{BTreeSet, HashSet};
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_MORE_DATA, ERROR_NO_MORE_ITEMS, HANDLE};
    use windows::Win32::Media::Audio::{
        eCapture, eConsole, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator,
        MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegNotifyChangeKeyValue, RegOpenKeyExW, RegQueryValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_NOTIFY, KEY_READ, REG_NOTIFY_CHANGE_LAST_SET,
        REG_NOTIFY_CHANGE_NAME, REG_QWORD, REG_VALUE_TYPE,
    };

    struct SnapshotGuard(HANDLE);
    impl Drop for SnapshotGuard {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.0);
                }
            }
        }
    }

    const MIC_STORE: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
    const CAM_STORE: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam";

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn enumerate_running_process_names() -> HashSet<String> {
        let mut names = HashSet::new();
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return names;
        };
        if snapshot.is_invalid() {
            return names;
        }
        let _guard = SnapshotGuard(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                if len > 0 {
                    let proc_name = String::from_utf16_lossy(&entry.szExeFile[..len])
                        .trim()
                        .to_ascii_lowercase();
                    if !proc_name.is_empty() {
                        names.insert(proc_name);
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        names
    }

    unsafe fn read_qword_value(hkey: HKEY, name: &str) -> Option<u64> {
        let wname = to_wide_null(name);
        let mut val: u64 = 0;
        let mut size = std::mem::size_of::<u64>() as u32;
        let mut reg_type = REG_VALUE_TYPE::default();
        let status = RegQueryValueExW(
            hkey,
            PCWSTR(wname.as_ptr()),
            None,
            Some(&mut reg_type),
            Some(&mut val as *mut u64 as *mut u8),
            Some(&mut size),
        );
        if status.is_ok() && reg_type == REG_QWORD && size == 8 {
            Some(val)
        } else {
            None
        }
    }

    unsafe fn is_entry_active(
        hkey: HKEY,
        sub_name: &str,
        is_non_packaged: bool,
        running_processes: &HashSet<String>,
    ) -> bool {
        let start = read_qword_value(hkey, "LastUsedTimeStart").unwrap_or(0);
        let stop = read_qword_value(hkey, "LastUsedTimeStop").unwrap_or(1);
        if start == 0 || stop != 0 {
            return false;
        }
        if is_non_packaged {
            should_report_non_packaged_entry(sub_name, start, stop, running_processes)
        } else {
            true
        }
    }

    unsafe fn scan_consent_key(
        parent: HKEY,
        apps: &mut BTreeSet<String>,
        is_non_packaged: bool,
        running_processes: &HashSet<String>,
    ) {
        let mut idx = 0u32;
        let mut buf: Vec<u16> = vec![0u16; 512];
        loop {
            let mut len = buf.len() as u32;
            let status = RegEnumKeyExW(
                parent,
                idx,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
                None,
                PWSTR::null(),
                None,
                None,
            );
            if status == ERROR_MORE_DATA {
                if buf.len() >= 16_384 {
                    idx += 1;
                    continue;
                }
                buf.resize(buf.len() * 2, 0);
                continue;
            }
            if status == ERROR_NO_MORE_ITEMS || status.is_err() {
                break;
            }
            idx += 1;
            let sub_name = String::from_utf16_lossy(&buf[..len as usize]);
            let wsub = to_wide_null(&sub_name);
            let mut sub_key = HKEY::default();
            if RegOpenKeyExW(parent, PCWSTR(wsub.as_ptr()), 0, KEY_READ, &mut sub_key).is_ok() {
                if sub_name.eq_ignore_ascii_case("NonPackaged") {
                    scan_consent_key(sub_key, apps, true, running_processes);
                } else if is_entry_active(sub_key, &sub_name, is_non_packaged, running_processes) {
                    apps.insert(extract_friendly_app_name(&sub_name));
                }
                let _ = RegCloseKey(sub_key);
            }
        }
    }

    fn scan_capability_store(path: &str, running_processes: &HashSet<String>) -> Vec<String> {
        let mut apps = BTreeSet::new();
        let wpath = to_wide_null(path);
        unsafe {
            let mut root = HKEY::default();
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(wpath.as_ptr()),
                0,
                KEY_READ,
                &mut root,
            )
            .is_ok()
            {
                scan_consent_key(root, &mut apps, false, running_processes);
                let _ = RegCloseKey(root);
            }
        }
        apps.into_iter().collect()
    }

    pub fn query_mic_muted() -> bool {
        ensure_com_initialized();
        unsafe {
            let Ok(enumerator): Result<IMMDeviceEnumerator, _> =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            else {
                return false;
            };
            let Ok(device) = enumerator.GetDefaultAudioEndpoint(eCapture, eConsole) else {
                return false;
            };
            let Ok(vol): Result<IAudioEndpointVolume, _> = device.Activate(CLSCTX_ALL, None) else {
                return false;
            };
            vol.GetMute().map(|b| b.as_bool()).unwrap_or(false)
        }
    }

    pub fn toggle_capture_mic_mute() -> Result<bool, String> {
        ensure_com_initialized();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Failed to create enumerator: {}", e))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eCapture, eConsole)
                .map_err(|e| format!("No active capture microphone found: {}", e))?;
            let vol: IAudioEndpointVolume = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("Failed to activate capture volume: {}", e))?;
            let current = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            let next = !current;
            vol.SetMute(next, std::ptr::null())
                .map_err(|e| format!("Failed to toggle microphone mute: {}", e))?;
            Ok(next)
        }
    }

    pub fn collect_privacy_state() -> PrivacyActivityState {
        let running_processes = unsafe { enumerate_running_process_names() };
        let mic_apps = scan_capability_store(MIC_STORE, &running_processes);
        let cam_apps = scan_capability_store(CAM_STORE, &running_processes);
        PrivacyActivityState {
            mic_active: !mic_apps.is_empty(),
            mic_muted: query_mic_muted(),
            mic_apps,
            cam_active: !cam_apps.is_empty(),
            cam_apps,
        }
    }

    pub fn emit_if_changed(app: &AppHandle) {
        if !crate::services::global_supervisor().is_privacy_enabled() {
            return;
        }
        let state = collect_privacy_state();
        let mut changed = false;
        if let Ok(mut guard) = last_privacy_lock().lock() {
            if *guard != state {
                *guard = state.clone();
                changed = true;
            }
        }
        if changed {
            let _ = app.emit("live-privacy-changed", state);
        }
    }

    fn watch_store(store_path: &'static str, app: AppHandle) {
        std::thread::spawn(move || {
            let wpath = to_wide_null(store_path);
            let sup = crate::services::global_supervisor();
            while !sup.is_shutdown_requested() {
                if !sup.is_privacy_enabled() {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    continue;
                }
                unsafe {
                    let mut hkey = HKEY::default();
                    let status = RegOpenKeyExW(
                        HKEY_CURRENT_USER,
                        PCWSTR(wpath.as_ptr()),
                        0,
                        KEY_NOTIFY | KEY_READ,
                        &mut hkey,
                    );
                    if status.is_err() {
                        std::thread::sleep(std::time::Duration::from_secs(5));
                        continue;
                    }

                    while !sup.is_shutdown_requested() && sup.is_privacy_enabled() {
                        let notify = RegNotifyChangeKeyValue(
                            hkey,
                            true,
                            REG_NOTIFY_CHANGE_LAST_SET | REG_NOTIFY_CHANGE_NAME,
                            None,
                            false,
                        );
                        if notify.is_err() {
                            break;
                        }
                        if sup.is_shutdown_requested() || !sup.is_privacy_enabled() {
                            break;
                        }
                        emit_if_changed(&app);
                    }

                    let _ = RegCloseKey(hkey);
                }
                std::thread::sleep(std::time::Duration::from_secs(2));
            }
        });
    }

    pub fn start_privacy_watcher(app: AppHandle) {
        let initial = collect_privacy_state();
        if let Ok(mut guard) = last_privacy_lock().lock() {
            *guard = initial;
        }
        watch_store(MIC_STORE, app.clone());
        watch_store(CAM_STORE, app.clone());

        // Reaper loop: while an app is actively shown on mic/cam, re-verify process liveness every 3s
        // so forced kills or crashes clear the indicator promptly even if Windows didn't flush LastUsedTimeStop.
        std::thread::spawn(move || {
            let sup = crate::services::global_supervisor();
            while !sup.is_shutdown_requested() {
                if !sup.is_privacy_enabled() {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    continue;
                }
                let active = last_privacy_lock()
                    .lock()
                    .map(|g| g.mic_active || g.cam_active)
                    .unwrap_or(false);
                if active {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    if !sup.is_shutdown_requested() && sup.is_privacy_enabled() {
                        emit_if_changed(&app);
                    }
                } else {
                    std::thread::sleep(std::time::Duration::from_secs(10));
                }
            }
        });
    }
}

pub fn current_privacy_state() -> PrivacyActivityState {
    #[cfg(target_os = "windows")]
    {
        let state = win::collect_privacy_state();
        if let Ok(mut guard) = last_privacy_lock().lock() {
            *guard = state.clone();
        }
        state
    }
    #[cfg(not(target_os = "windows"))]
    {
        PrivacyActivityState::default()
    }
}

pub fn setup_privacy_watcher(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win::start_privacy_watcher(app.clone());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[tauri::command(async)]
pub fn toggle_mic_mute(app: AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let muted = win::toggle_capture_mic_mute()?;
        win::emit_if_changed(&app);
        Ok(muted)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("Mic mute not supported on this platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::extract_friendly_app_name;

    #[test]
    fn test_extract_friendly_app_name_uwp_and_non_packaged() {
        assert_eq!(
            extract_friendly_app_name("Microsoft.WindowsCamera_8wekyb3d8bbwe"),
            "WindowsCamera"
        );
        assert_eq!(
            extract_friendly_app_name("C:#Program Files#Discord#app-1.0.9163#Discord.exe"),
            "Discord"
        );
        assert_eq!(
            extract_friendly_app_name("C:#Program Files#obs-studio#bin#64bit#obs64.exe"),
            "obs64"
        );
        assert_eq!(extract_friendly_app_name(""), "Application");
    }

    #[test]
    fn test_non_packaged_ghost_entry_requires_running_process() {
        use super::{extract_executable_leaf, should_report_non_packaged_entry};
        use std::collections::HashSet;

        let fortnite_key =
            "D:#Epic Games#Fortnite#FortniteGame#Binaries#Win64#FortniteClient-Win64-Shipping.exe";
        assert_eq!(
            extract_executable_leaf(fortnite_key).as_deref(),
            Some("fortniteclient-win64-shipping.exe")
        );
        assert_eq!(
            extract_executable_leaf("Microsoft.WindowsCamera_8wekyb3d8bbwe"),
            None
        );

        let mut running = HashSet::new();
        running.insert("discord.exe".to_string());

        // Stale registry entry (LastUsedTimeStop == 0) for Fortnite when process is NOT running -> filtered out!
        assert!(!should_report_non_packaged_entry(
            fortnite_key,
            134294685716250838,
            0,
            &running
        ));

        // Running Win32 app with Stop == 0 -> reported active
        running.insert("fortniteclient-win64-shipping.exe".to_string());
        assert!(should_report_non_packaged_entry(
            fortnite_key,
            134294685716250838,
            0,
            &running
        ));

        // Stop != 0 -> inactive even if process still running
        assert!(!should_report_non_packaged_entry(
            fortnite_key,
            134294685716250838,
            134294690000000000,
            &running
        ));
    }
}
