use super::types::DownloadActivityItem;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Instant, SystemTime};
use tauri::{AppHandle, Emitter};

const PARTIAL_SUFFIXES: [&str; 5] = [
    ".crdownload",
    ".part",
    ".opdownload",
    ".tmp",
    ".fdmdownload",
];
const COMPLETED_DISPLAY_SECS: f64 = 3.0;
const STALE_PARTIAL_MAX_AGE_SECS: u64 = 120;
const FILE_NOTIFY_INFORMATION_HEADER_BYTES: usize = 12;
/// Defensive `FILE_ACTION_OVERFLOW` value; windows 0.58 exposes no named constant.
pub const DIRECTORY_NOTIFICATION_OVERFLOW_ACTION: u32 = 0x0000_0010;

/// Recovery policy for one batch returned by `ReadDirectoryChangesW`.
///
/// This is platform-independent so buffer validation can be tested without a
/// Windows directory handle. No download event payloads are involved here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DirectoryNotificationPolicy {
    /// The batch is valid; refresh the snapshot and keep the current handle.
    Refresh,
    /// Notifications may be incomplete; refresh and reopen immediately.
    RescanAndReopen,
}

/// Validate the variable-length `FILE_NOTIFY_INFORMATION` chain using only
/// the byte count reported by `ReadDirectoryChangesW`.
///
/// The variable-length data starts with three `u32` fields (12 bytes), and
/// `FileName` begins immediately afterward; the C struct's trailing `[u16; 1]`
/// is not part of that offset. Every offset and length is checked before
/// slicing. Empty, overflowing, truncated, or otherwise malformed batches
/// require a full rescan because their notification stream is not complete.
pub fn directory_notification_policy(
    buffer: &[u8],
    bytes_returned: usize,
) -> DirectoryNotificationPolicy {
    use DirectoryNotificationPolicy::{Refresh, RescanAndReopen};

    if bytes_returned == 0 || bytes_returned > buffer.len() {
        return RescanAndReopen;
    }

    let bytes = &buffer[..bytes_returned];
    let mut offset = 0usize;
    loop {
        let Some(header_end) = offset.checked_add(FILE_NOTIFY_INFORMATION_HEADER_BYTES) else {
            return RescanAndReopen;
        };
        if header_end > bytes.len() {
            return RescanAndReopen;
        }

        let Some(next_entry_offset) = read_notification_u32(bytes, offset) else {
            return RescanAndReopen;
        };
        let Some(action) = read_notification_u32(bytes, offset + 4) else {
            return RescanAndReopen;
        };
        let Some(file_name_length) = read_notification_u32(bytes, offset + 8) else {
            return RescanAndReopen;
        };

        if action == DIRECTORY_NOTIFICATION_OVERFLOW_ACTION || !file_name_length.is_multiple_of(2) {
            return RescanAndReopen;
        }

        let Some(file_name_end) = header_end.checked_add(file_name_length as usize) else {
            return RescanAndReopen;
        };
        if file_name_end > bytes.len() {
            return RescanAndReopen;
        }

        let next_entry_offset = next_entry_offset as usize;
        if next_entry_offset == 0 {
            return Refresh;
        }

        // NextEntryOffset is relative to this entry and includes padding. It
        // must cover the complete header/name and land on another header.
        if next_entry_offset < file_name_end - offset || !next_entry_offset.is_multiple_of(4) {
            return RescanAndReopen;
        }
        let Some(next_offset) = offset.checked_add(next_entry_offset) else {
            return RescanAndReopen;
        };
        if next_offset >= bytes.len() {
            return RescanAndReopen;
        }
        offset = next_offset;
    }
}

fn read_notification_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let raw: [u8; 4] = bytes.get(offset..end)?.try_into().ok()?;
    Some(u32::from_le_bytes(raw))
}

/// Filters out orphaned/abandoned partial downloads (e.g. old unconfirmed `.crdownload` files)
/// whose last modification timestamp exceeds the active transfer freshness window.
pub fn is_partial_file_fresh(modified: Option<SystemTime>, now: SystemTime) -> bool {
    let Some(mtime) = modified else {
        return false;
    };
    match now.duration_since(mtime) {
        Ok(elapsed) => elapsed.as_secs() <= STALE_PARTIAL_MAX_AGE_SECS,
        Err(_) => true, // Modified slightly ahead of sampled `now` -> fresh
    }
}

#[derive(Default)]
struct DownloadTrackerState {
    tracked: HashMap<PathBuf, TrackedPartial>,
    completed: Vec<CompletedEntry>,
    last_emitted: Vec<DownloadActivityItem>,
}

static DOWNLOAD_TRACKER: OnceLock<Mutex<DownloadTrackerState>> = OnceLock::new();

fn tracker_lock() -> &'static Mutex<DownloadTrackerState> {
    DOWNLOAD_TRACKER.get_or_init(|| Mutex::new(DownloadTrackerState::default()))
}

/// Identifies partial browser download filenames and extracts `(clean_display_name, ext)`.
pub fn classify_partial_download(file_name: &str) -> Option<(String, &'static str)> {
    let trimmed = file_name.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('.')
        || trimmed.starts_with("~$")
        || trimmed.eq_ignore_ascii_case("desktop.ini")
        || trimmed.eq_ignore_ascii_case("thumbs.db")
    {
        return None;
    }

    let lower = trimmed.to_lowercase();
    for suffix in PARTIAL_SUFFIXES {
        if lower.ends_with(suffix) {
            let clean_len = trimmed.len().saturating_sub(suffix.len());
            let clean = trimmed[..clean_len].trim();
            let display = if clean.is_empty() {
                trimmed.to_string()
            } else {
                clean.to_string()
            };
            return Some((display, suffix));
        }
    }
    None
}

pub fn compute_throughput_bps(
    prev_bytes: u64,
    next_bytes: u64,
    dt_secs: f64,
    prev_ema: f64,
) -> f64 {
    if !dt_secs.is_finite() || dt_secs <= 0.01 {
        return prev_ema.max(0.0);
    }
    let delta = next_bytes.saturating_sub(prev_bytes) as f64;
    let instant_bps = delta / dt_secs;
    if prev_ema <= 0.0 {
        instant_bps
    } else {
        (prev_ema * 0.65) + (instant_bps * 0.35)
    }
}

pub fn resolve_downloads_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::{
            FOLDERID_Downloads, SHGetKnownFolderPath, KF_FLAG_DEFAULT,
        };
        unsafe {
            if let Ok(pwstr) = SHGetKnownFolderPath(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None) {
                let path_str = pwstr.to_string().ok();
                CoTaskMemFree(Some(pwstr.as_ptr() as *const _));
                if let Some(p) = path_str {
                    let pb = PathBuf::from(p);
                    if pb.is_dir() {
                        return Some(pb);
                    }
                }
            }
        }
    }

    if let Ok(profile) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let pb = PathBuf::from(profile).join("Downloads");
        if pb.is_dir() {
            return Some(pb);
        }
    }
    None
}

struct TrackedPartial {
    clean_name: String,
    target_path: PathBuf,
    bytes: u64,
    ema_bps: f64,
    last_sample: Instant,
}

struct CompletedEntry {
    file_name: String,
    full_path: PathBuf,
    bytes: u64,
    expires_at: Instant,
}

fn refresh_and_emit(dir: &Path, app: Option<&AppHandle>) -> Vec<DownloadActivityItem> {
    let now = Instant::now();
    let sys_now = SystemTime::now();
    let mut seen_partials: HashMap<PathBuf, (String, PathBuf, u64)> = HashMap::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Some((clean_name, _)) = classify_partial_download(fname) else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if !is_partial_file_fresh(meta.modified().ok(), sys_now) {
                continue;
            }
            let bytes = meta.len();
            let target_path = dir.join(&clean_name);
            seen_partials.insert(path, (clean_name, target_path, bytes));
        }
    }

    let mut emitted_items: Option<Vec<DownloadActivityItem>> = None;
    let snapshot: Vec<DownloadActivityItem>;

    {
        let mut guard = tracker_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.completed.retain(|c| c.expires_at > now);

        let vanished: Vec<PathBuf> = guard
            .tracked
            .keys()
            .filter(|p| !seen_partials.contains_key(*p))
            .cloned()
            .collect();

        for partial_path in vanished {
            if let Some(old) = guard.tracked.remove(&partial_path) {
                if old.target_path.is_file() {
                    let final_bytes = std::fs::metadata(&old.target_path)
                        .map(|m| m.len())
                        .unwrap_or(old.bytes);
                    if final_bytes > 0 {
                        guard.completed.push(CompletedEntry {
                            file_name: old.clean_name,
                            full_path: old.target_path,
                            bytes: final_bytes,
                            expires_at: now
                                + std::time::Duration::from_secs_f64(COMPLETED_DISPLAY_SECS),
                        });
                    }
                }
            }
        }

        let mut items: Vec<DownloadActivityItem> = Vec::new();
        for (partial_path, (clean_name, target_path, bytes)) in seen_partials {
            let entry = guard
                .tracked
                .entry(partial_path.clone())
                .or_insert_with(|| TrackedPartial {
                    clean_name,
                    target_path,
                    bytes,
                    ema_bps: 0.0,
                    last_sample: now,
                });
            let dt = now.duration_since(entry.last_sample).as_secs_f64();
            if dt >= 0.25 {
                entry.ema_bps = compute_throughput_bps(entry.bytes, bytes, dt, entry.ema_bps);
                entry.bytes = bytes;
                entry.last_sample = now;
            }
            items.push(DownloadActivityItem {
                file_name: entry.clean_name.clone(),
                full_path: partial_path.to_string_lossy().into_owned(),
                bytes_written: bytes,
                bytes_per_sec: entry.ema_bps.round(),
                state: "downloading".to_string(),
            });
        }

        for comp in guard.completed.iter() {
            items.push(DownloadActivityItem {
                file_name: comp.file_name.clone(),
                full_path: comp.full_path.to_string_lossy().into_owned(),
                bytes_written: comp.bytes,
                bytes_per_sec: 0.0,
                state: "completed".to_string(),
            });
        }

        items.sort_by(|a, b| a.file_name.cmp(&b.file_name));
        snapshot = items.clone();

        if app.is_some() && guard.last_emitted != items {
            guard.last_emitted = items;
            emitted_items = Some(snapshot.clone());
        }
    }

    if let (Some(app_handle), Some(payload)) = (app, emitted_items) {
        let _ = app_handle.emit("live-downloads-changed", payload);
    }

    snapshot
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use windows::core::{HRESULT, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_NOTIFY_ENUM_DIR};
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, ReadDirectoryChangesW, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY,
        FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };

    pub fn start_downloads_watcher(app: AppHandle) {
        std::thread::spawn(move || {
            let Some(downloads_dir) = resolve_downloads_dir() else {
                log::warn!("Downloads directory not found; download watcher inactive");
                return;
            };

            let _ = refresh_and_emit(&downloads_dir, Some(&app));

            // Active throughput/expiry sampler (only polls quickly when active transfers exist)
            let sampler_dir = downloads_dir.clone();
            let sampler_app = app.clone();
            std::thread::spawn(move || loop {
                if crate::services::global_supervisor().is_shutdown_requested() {
                    break;
                }
                if !crate::services::global_supervisor().is_downloads_enabled() {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    continue;
                }
                let has_pending = tracker_lock()
                    .lock()
                    .map(|g| !g.last_emitted.is_empty())
                    .unwrap_or(false);
                if has_pending {
                    let _ = refresh_and_emit(&sampler_dir, Some(&sampler_app));
                }
                std::thread::sleep(if has_pending {
                    std::time::Duration::from_millis(750)
                } else {
                    std::time::Duration::from_secs(5)
                });
            });

            // OS directory notification watcher (0% CPU while idle)
            let wide_dir: Vec<u16> = downloads_dir
                .to_string_lossy()
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();

            let mut retry_delay = std::time::Duration::from_millis(250);
            loop {
                std::thread::sleep(retry_delay);
                unsafe {
                    let handle = match CreateFileW(
                        PCWSTR(wide_dir.as_ptr()),
                        FILE_LIST_DIRECTORY.0,
                        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                        None,
                        OPEN_EXISTING,
                        FILE_FLAG_BACKUP_SEMANTICS,
                        None,
                    ) {
                        Ok(h) => {
                            retry_delay = std::time::Duration::from_millis(250);
                            h
                        }
                        Err(error) => {
                            let _ = refresh_and_emit(&downloads_dir, Some(&app));
                            log::warn!(
                                "Downloads watcher open failed: {error}; retrying in {:?}",
                                retry_delay
                            );
                            retry_delay = (retry_delay * 2).min(std::time::Duration::from_secs(30));
                            continue;
                        }
                    };

                    let mut buffer = [0u8; 4096];

                    loop {
                        let mut bytes_returned = 0u32;
                        let result = ReadDirectoryChangesW(
                            handle,
                            buffer.as_mut_ptr() as *mut _,
                            buffer.len() as u32,
                            false,
                            FILE_NOTIFY_CHANGE_FILE_NAME
                                | FILE_NOTIFY_CHANGE_SIZE
                                | FILE_NOTIFY_CHANGE_LAST_WRITE,
                            Some(&mut bytes_returned),
                            None,
                            None,
                        );
                        match result {
                            Ok(()) => {
                                let policy =
                                    directory_notification_policy(&buffer, bytes_returned as usize);
                                let _ = refresh_and_emit(&downloads_dir, Some(&app));
                                if policy == DirectoryNotificationPolicy::RescanAndReopen {
                                    break;
                                }
                            }
                            Err(error) => {
                                let _ = refresh_and_emit(&downloads_dir, Some(&app));
                                if error.code() == HRESULT::from_win32(ERROR_NOTIFY_ENUM_DIR.0) {
                                    log::warn!(
                                        "Downloads watcher notification overflow; rescanned and reopening"
                                    );
                                } else {
                                    log::warn!(
                                        "Downloads watcher read failed: {error}; rescanned and reopening"
                                    );
                                }
                                break;
                            }
                        }
                    }

                    let _ = CloseHandle(handle);
                }
            }
        });
    }
}

pub fn current_downloads_snapshot() -> Vec<DownloadActivityItem> {
    if let Some(dir) = resolve_downloads_dir() {
        return refresh_and_emit(&dir, None);
    }
    tracker_lock()
        .lock()
        .map(|g| g.last_emitted.clone())
        .unwrap_or_default()
}

pub fn setup_downloads_watcher(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win::start_downloads_watcher(app.clone());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

fn strip_windows_verbatim_prefix(path: &std::path::Path) -> String {
    let raw = path.to_string_lossy();
    raw.strip_prefix(r"\\?\")
        .map(|s| s.to_string())
        .unwrap_or_else(|| raw.into_owned())
}

#[tauri::command(async)]
pub fn open_downloads_target(path: Option<String>) -> Result<(), String> {
    let Some(downloads_dir) = resolve_downloads_dir() else {
        return Err("Downloads directory unavailable".to_string());
    };
    let canonical_dir = downloads_dir
        .canonicalize()
        .unwrap_or_else(|_| downloads_dir.clone());

    #[cfg(target_os = "windows")]
    {
        if let Some(target_str) = path {
            let candidate = PathBuf::from(target_str);
            if let Ok(canon_file) = candidate.canonicalize() {
                if canon_file.starts_with(&canonical_dir) && canon_file.is_file() {
                    let clean_file = strip_windows_verbatim_prefix(&canon_file);
                    let select_arg = format!("/select,{clean_file}");
                    std::process::Command::new("explorer.exe")
                        .arg(select_arg)
                        .spawn()
                        .map_err(|e| format!("Failed to open Explorer: {}", e))?;
                    return Ok(());
                }
            }
        }
        std::process::Command::new("explorer.exe")
            .arg(strip_windows_verbatim_prefix(&canonical_dir))
            .spawn()
            .map_err(|e| format!("Failed to open Downloads folder: {}", e))?;
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (path, canonical_dir);
        Err("Open downloads target is only supported on Windows".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{classify_partial_download, compute_throughput_bps, is_partial_file_fresh};
    use std::time::{Duration, SystemTime};

    #[test]
    fn test_classify_partial_download_variants() {
        assert_eq!(
            classify_partial_download("installer.exe.crdownload"),
            Some(("installer.exe".to_string(), ".crdownload"))
        );
        assert_eq!(
            classify_partial_download("ubuntu.iso.part"),
            Some(("ubuntu.iso".to_string(), ".part"))
        );
        assert_eq!(
            classify_partial_download("bundle.zip.opdownload"),
            Some(("bundle.zip".to_string(), ".opdownload"))
        );
        assert_eq!(classify_partial_download("desktop.ini"), None);
        assert_eq!(classify_partial_download("~$report.docx.tmp"), None);
        assert_eq!(classify_partial_download("regular_file.pdf"), None);
    }

    #[test]
    fn test_compute_throughput_bps_ema() {
        let initial = compute_throughput_bps(0, 1_000_000, 1.0, 0.0);
        assert!((initial - 1_000_000.0).abs() < 0.01);

        let smoothed = compute_throughput_bps(1_000_000, 3_000_000, 1.0, initial);
        assert!((smoothed - 1_350_000.0).abs() < 0.01);
        assert_eq!(compute_throughput_bps(100, 200, 0.0, 500.0), 500.0);
    }

    #[test]
    fn test_is_partial_file_fresh_filters_stale_crdownload() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
        let fresh = Some(now - Duration::from_secs(10));
        let stale = Some(now - Duration::from_secs(3600));
        let future = Some(now + Duration::from_secs(2));

        assert!(is_partial_file_fresh(fresh, now));
        assert!(is_partial_file_fresh(future, now));
        assert!(!is_partial_file_fresh(stale, now));
        assert!(!is_partial_file_fresh(None, now));
    }
}
