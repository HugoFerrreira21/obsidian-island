mod icon_processing;
pub mod icons;
pub mod listener;
pub mod types;

pub use listener::*;
pub use types::*;

use crate::services::com::ensure_com_initialized;
use std::sync::atomic::Ordering;

#[cfg(target_os = "windows")]
use windows::core::HSTRING;
#[cfg(target_os = "windows")]
use windows::Win32::UI::Shell::ShellExecuteW;
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY, SW_SHOWNORMAL};
#[cfg(target_os = "windows")]
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn check_notification_access() -> Result<bool, String> {
    ensure_com_initialized();
    let status = poll_notification_access()?;
    let allowed = status == UserNotificationListenerAccessStatus::Allowed;
    NOTIFICATION_ACCESS_GRANTED.store(allowed, Ordering::Relaxed);
    Ok(allowed)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn check_notification_access() -> Result<bool, String> {
    Ok(false)
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_notifications(app_handle: tauri::AppHandle) -> Result<Vec<SystemNotification>, String> {
    ensure_com_initialized();
    if !NOTIFICATION_ACCESS_GRANTED.load(Ordering::Relaxed) {
        return Ok(Vec::new());
    }
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;
    let notifications = poll_notifications_list(&listener)?;

    // Reconcile the cache against the active snapshot BEFORE hydrating, so
    // toasts that left Action Center (external dismissal or expiration)
    // disappear instead of lingering as stale entries. Entries we removed
    // ourselves while keeping them in the pill (auto-remove opt-in) are
    // preserved. Running this before hydration keeps the window in which a
    // concurrently arriving toast could be purged down to a few instructions.
    let active_ids: std::collections::HashSet<u32> = notifications
        .iter()
        .map(|n| n.Id().unwrap_or(0))
        .filter(|id| *id > 0)
        .collect();
    listener::reconcile_cache_with_snapshot(&active_ids);

    for (idx, notif) in notifications.iter().rev().take(15).enumerate() {
        let id = notif.Id().unwrap_or(0);
        if id > 0 && !is_notification_dismissed(id) {
            if let Some(sn) = extract_notification(notif, idx) {
                listener::schedule_icon_enrichment(&app_handle, sn.clone());
                record_intercepted_notification(sn);
            }
        }
    }

    let mut result = get_cached_notifications();
    result.sort_by_key(|n| std::cmp::Reverse(n.id));
    result.truncate(15);
    // Cached toasts may have left Action Center while another notification
    // from the same app was extracting. Hydration above supplies ready icons;
    // this also retries eligible failures without spawning Loading waiters.
    for notification in &result {
        listener::schedule_icon_enrichment(&app_handle, notification.clone());
    }
    Ok(result)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_notifications(_app_handle: tauri::AppHandle) -> Result<Vec<SystemNotification>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn activate_notification(id: u32) -> Result<(), String> {
    ensure_com_initialized();

    // First check cached notifications (works even after Discord expires the Windows toast)
    if let Some(cached) = get_cached_notifications().into_iter().find(|n| n.id == id) {
        if let Some(aumid) = cached.aumid {
            if !aumid.is_empty() {
                return activate_app_by_aumid(aumid);
            }
        }
    }

    // The active cache entry may have been reconciled away when the toast
    // left Action Center; the separate bounded activation history still lets
    // the UI activate the app from a notification it has not refreshed yet.
    if let Some(aumid) = listener::get_activation_aumid(id) {
        if !aumid.is_empty() {
            return activate_app_by_aumid(aumid);
        }
    }

    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;
    let access = poll_notification_access()?;
    if access != UserNotificationListenerAccessStatus::Allowed {
        return Err("Notification access not granted".to_string());
    }
    let notifications = poll_notifications_list(&listener)?;
    let notif = notifications
        .iter()
        .find(|n| n.Id().unwrap_or(0) == id)
        .ok_or_else(|| format!("Notification {} not found", id))?;

    let app_info = notif
        .AppInfo()
        .map_err(|e| format!("Failed to get app info: {}", e))?;
    let aumid = app_info
        .AppUserModelId()
        .map_err(|e| format!("AppUserModelId not available: {}", e))?
        .to_string();
    activate_app_by_aumid(aumid)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn activate_notification(_id: u32) -> Result<(), String> {
    Err("Notification activation not supported on this platform".to_string())
}

/// Maximum accepted length (in characters) for an AUMID. Legitimate Windows
/// AUMIDs are far shorter (the documented AppUserModelID limit is 128);
/// this bound only rejects abusive inputs.
const MAX_AUMID_CHARS: usize = 256;

/// Validates an AppUserModelID before it is used in a `shell:AppsFolder`
/// activation path.
///
/// Rejects path separators, control characters, `..` sequences and abusive
/// lengths, while preserving legitimate AUMIDs — including legacy desktop
/// AUMIDs of the form `{GUID}\App.Name` which contain a single valid
/// backslash after a braced GUID prefix.
pub fn validate_aumid(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("AUMID is empty".to_string());
    }
    if trimmed.chars().count() > MAX_AUMID_CHARS {
        return Err("AUMID is too long".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("AUMID contains control characters".to_string());
    }
    if trimmed.contains("..") {
        return Err("AUMID must not contain '..'".to_string());
    }
    if trimmed.contains('/') {
        return Err("AUMID must not contain path separators".to_string());
    }
    if trimmed.contains('\\') && !is_legacy_guid_prefixed_aumid(trimmed) {
        return Err("AUMID contains an invalid path separator".to_string());
    }
    Ok(trimmed.to_string())
}

/// Returns true for legacy desktop AUMIDs shaped like
/// `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}\App.Name` (exactly one backslash,
/// directly after a braced GUID, with a non-empty remainder).
fn is_legacy_guid_prefixed_aumid(aumid: &str) -> bool {
    let Some(rest) = aumid.strip_prefix('{') else {
        return false;
    };
    let Some((guid, after)) = rest.split_once("}\\") else {
        return false;
    };
    if after.is_empty() || after.contains(['\\', '/']) {
        return false;
    }
    let parts: Vec<&str> = guid.split('-').collect();
    let expected_lengths = [8usize, 4, 4, 4, 12];
    if parts.len() != expected_lengths.len() {
        return false;
    }
    parts
        .iter()
        .zip(expected_lengths)
        .all(|(part, len)| part.len() == len && part.chars().all(|c| c.is_ascii_hexdigit()))
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn activate_app_by_aumid(aumid: String) -> Result<(), String> {
    ensure_com_initialized();
    let aumid = validate_aumid(&aumid)?;
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
    let shell_path = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &shell_path,
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize > 32 {
        return Ok(());
    }
    let explorer = HSTRING::from("explorer.exe");
    let params = HSTRING::from(format!("shell:AppsFolder\\{}", aumid));
    let result2 = unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &explorer,
            &params,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result2.0 as isize <= 32 {
        return Err(format!(
            "Failed to activate app (ShellExecute returned {})",
            result2.0 as isize
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn activate_app_by_aumid(_aumid: String) -> Result<(), String> {
    Err("Not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn dismiss_notification(id: u32) -> Result<(), String> {
    ensure_com_initialized();
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;

    // Only a toast still present in Action Center needs a Windows removal. A
    // toast that already left (expired, auto-removed on interception, or
    // dismissed directly in Action Center) is dismissed locally below so the
    // cached entry cannot resurrect on the next poll.
    let is_present = || -> Result<bool, String> {
        Ok(poll_notifications_list(&listener)?
            .iter()
            .any(|n| n.Id().unwrap_or(0) == id))
    };

    if is_present()? {
        if let Err(error) = listener.RemoveNotification(id) {
            // The toast may have expired between the snapshot and the
            // removal; only propagate the failure when it is still present.
            if is_present()? {
                return Err(format!("Failed to remove notification {}: {}", id, error));
            }
        }
    }

    // Mark dismissed only after a successful removal (or confirmed absence)
    // so a failed removal never hides a notification that is still live.
    mark_notification_dismissed(id);
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn dismiss_notification(_id: u32) -> Result<(), String> {
    Err("Notifications not supported on this platform".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_aumid_accepts_legitimate_ids() {
        // Packaged (MSIX) AUMIDs
        assert_eq!(
            validate_aumid("SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify").unwrap(),
            "SpotifyAB.SpotifyMusic_q1v7m8p6s4t2r!Spotify"
        );
        assert!(validate_aumid("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App").is_ok());
        // Classic desktop AUMIDs
        assert!(validate_aumid("Discord").is_ok());
        assert!(validate_aumid("Microsoft.Office.OUTLOOK.EXE").is_ok());
        // Legacy GUID-prefixed desktop AUMID (single valid backslash)
        assert!(validate_aumid(
            "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\Microsoft.Windows.Explorer"
        )
        .is_ok());
        // Surrounding whitespace is trimmed
        assert_eq!(validate_aumid("  Discord  ").unwrap(), "Discord");
    }

    #[test]
    fn test_validate_aumid_rejects_malicious_inputs() {
        assert!(validate_aumid("").is_err());
        assert!(validate_aumid("   ").is_err());
        // Path traversal
        assert!(validate_aumid("..").is_err());
        assert!(validate_aumid("..\\..\\evil").is_err());
        assert!(validate_aumid("foo/../bar").is_err());
        assert!(validate_aumid("a/../../b").is_err());
        // Path separators
        assert!(validate_aumid("C:\\Windows\\system32").is_err());
        assert!(validate_aumid("foo\\bar").is_err());
        assert!(validate_aumid("some/app").is_err());
        assert!(validate_aumid("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\a\\b").is_err());
        assert!(validate_aumid("{not-a-guid}\\app").is_err());
        // Control characters
        assert!(validate_aumid("abc\u{0000}def").is_err());
        assert!(validate_aumid("abc\ndef").is_err());
        // Abusive length
        let long = "a".repeat(MAX_AUMID_CHARS + 1);
        assert!(validate_aumid(&long).is_err());
    }
}
