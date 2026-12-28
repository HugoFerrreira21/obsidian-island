//! Native application icons for notifications.
//!
//! Extraction runs on dedicated threads with a timeout. The UI only reads the
//! bounded cache, so a broken shell/package provider cannot freeze notifications.

#[cfg(target_os = "windows")]
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
#[cfg(target_os = "windows")]
use std::collections::{HashMap, HashSet, VecDeque};
#[cfg(target_os = "windows")]
use std::path::{Path, PathBuf};
#[cfg(target_os = "windows")]
use std::sync::{Mutex, MutexGuard, OnceLock};
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
const ICON_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(target_os = "windows")]
const RETRY_DELAY: Duration = Duration::from_secs(60);
#[cfg(target_os = "windows")]
const MAX_CACHE_ENTRIES: usize = 128;
#[cfg(target_os = "windows")]
const MAX_ICON_DATA_URI_CHARS: usize = 256 * 1024;
#[cfg(target_os = "windows")]
const MIN_MATCH_SCORE: u32 = 80;

fn normalize(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .filter(|character| character.is_alphanumeric())
        .collect()
}

fn is_generic_name(value: &str) -> bool {
    matches!(
        value,
        "application"
            | "app"
            | "windows"
            | "windowsapp"
            | "system"
            | "systeme"
            | "microsoft"
            | "google"
            | "games"
            | "store"
            | "music"
            | "media"
            | "messages"
    )
}

/// Scores a possible shortcut/process/package name against the toast identity.
/// Only exact display names and exact AUMID tokens are accepted; a wrong icon
/// is worse than the generic glyph fallback.
fn relevance(candidate: &str, app_name: &str, aumid: Option<&str>) -> u32 {
    let candidate = normalize(candidate);
    let app_name = normalize(app_name);
    if candidate.is_empty() {
        return 0;
    }
    let generic_app_name = is_generic_name(&app_name);
    if !generic_app_name && candidate == app_name {
        return 100;
    }

    // AUMID matching remains available when Windows did not provide a display
    // name and the listener had to use its generic "Windows App" fallback.
    if let Some(aumid) = aumid {
        let normalized_aumid = normalize(aumid);
        if !normalized_aumid.is_empty() && candidate == normalized_aumid {
            return 95;
        }
        for token in aumid.split(|character: char| !character.is_alphanumeric()) {
            let token = normalize(token);
            if token.len() >= 8 && !is_generic_name(&token) && candidate == token {
                return 86;
            }
        }
    }

    0
}

fn best_relevance<'a>(
    candidates: impl IntoIterator<Item = &'a str>,
    app_name: &str,
    aumid: Option<&str>,
) -> u32 {
    candidates
        .into_iter()
        .map(|candidate| relevance(candidate, app_name, aumid))
        .max()
        .unwrap_or(0)
}

#[cfg(target_os = "windows")]
#[derive(Debug)]
enum CacheEntry {
    Loading,
    Ready(String),
    Retry(Instant),
    Failed,
}

#[cfg(target_os = "windows")]
#[derive(Default)]
struct IconCache {
    entries: HashMap<String, CacheEntry>,
    order: VecDeque<String>,
}

#[cfg(target_os = "windows")]
fn icon_cache() -> &'static Mutex<IconCache> {
    static CACHE: OnceLock<Mutex<IconCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(IconCache::default()))
}

#[cfg(target_os = "windows")]
fn lock_cache() -> MutexGuard<'static, IconCache> {
    icon_cache()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(target_os = "windows")]
fn cache_key(aumid: Option<&str>, app_name: &str) -> String {
    match aumid.map(str::trim).filter(|value| !value.is_empty()) {
        Some(aumid) => format!("aumid:{aumid}"),
        None => format!("name:{}", normalize(app_name)),
    }
}

#[cfg(target_os = "windows")]
fn set_cache_entry(cache: &mut IconCache, key: String, entry: CacheEntry) {
    let is_new = !cache.entries.contains_key(&key);
    if is_new {
        cache.order.push_back(key.clone());
    }
    cache.entries.insert(key, entry);

    while cache.entries.len() > MAX_CACHE_ENTRIES {
        let mut evicted = false;
        for _ in 0..cache.order.len() {
            let Some(oldest) = cache.order.pop_front() else {
                break;
            };
            if matches!(cache.entries.get(&oldest), Some(CacheEntry::Loading)) {
                cache.order.push_back(oldest);
                continue;
            }
            cache.entries.remove(&oldest);
            evicted = true;
            break;
        }
        if !evicted {
            break;
        }
    }
}

/// Returns an already extracted icon without doing any native work.
#[cfg(target_os = "windows")]
pub fn cached_icon(aumid: Option<&str>, app_name: &str) -> Option<String> {
    let key = cache_key(aumid, app_name);
    let cache = lock_cache();
    match cache.entries.get(&key) {
        Some(CacheEntry::Ready(icon)) => Some(icon.clone()),
        _ => None,
    }
}

/// Whether an asynchronous resolution can still produce a new icon.
#[cfg(target_os = "windows")]
pub fn should_resolve(aumid: Option<&str>, app_name: &str) -> bool {
    let key = cache_key(aumid, app_name);
    let cache = lock_cache();
    match cache.entries.get(&key) {
        None => true,
        Some(CacheEntry::Loading) | Some(CacheEntry::Ready(_)) | Some(CacheEntry::Failed) => false,
        Some(CacheEntry::Retry(instant)) => *instant <= Instant::now(),
    }
}

/// Resolves an icon off the UI thread. Only one caller extracts for a given
/// app; concurrent callers return None and read the ready cache on a later
/// poll. A timeout is cached permanently for this process so a hung provider
/// cannot create an unbounded number of stuck threads.
#[cfg(target_os = "windows")]
pub fn resolve_icon(aumid: Option<String>, app_name: String) -> Option<String> {
    let key = cache_key(aumid.as_deref(), &app_name);
    {
        let mut cache = lock_cache();
        match cache.entries.get(&key) {
            Some(CacheEntry::Ready(icon)) => return Some(icon.clone()),
            Some(CacheEntry::Failed) => return None,
            Some(CacheEntry::Retry(instant)) if *instant > Instant::now() => return None,
            Some(CacheEntry::Loading) => return None,
            _ => {}
        }
        set_cache_entry(&mut cache, key.clone(), CacheEntry::Loading);
    }

    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let extraction_aumid = aumid.clone();
    let extraction_app_name = app_name.clone();
    std::thread::spawn(move || {
        let _ = sender.send(extract_icon(extraction_aumid, extraction_app_name));
    });

    let (entry, icon) = match receiver.recv_timeout(ICON_TIMEOUT) {
        Ok(Ok(icon)) => (CacheEntry::Ready(icon.clone()), Some(icon)),
        Ok(Err(error)) => {
            log::debug!("Notification icon unavailable for {app_name:?}: {error}");
            (CacheEntry::Retry(Instant::now() + RETRY_DELAY), None)
        }
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            log::warn!("Notification icon extraction timed out for {app_name:?}");
            (CacheEntry::Failed, None)
        }
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            (CacheEntry::Retry(Instant::now() + RETRY_DELAY), None)
        }
    };

    let mut cache = lock_cache();
    set_cache_entry(&mut cache, key, entry);
    icon
}

#[cfg(target_os = "windows")]
struct ComApartment;

#[cfg(target_os = "windows")]
impl ComApartment {
    fn new() -> Result<Self, String> {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                .ok()
                .map_err(|error| error.to_string())?;
        }
        Ok(Self)
    }
}

#[cfg(target_os = "windows")]
impl Drop for ComApartment {
    fn drop(&mut self) {
        unsafe {
            windows::Win32::System::Com::CoUninitialize();
        }
    }
}

#[cfg(target_os = "windows")]
struct HandleGuard(windows::Win32::Foundation::HANDLE);

#[cfg(target_os = "windows")]
impl Drop for HandleGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

#[cfg(target_os = "windows")]
struct BitmapGuard(windows::Win32::Graphics::Gdi::HBITMAP);

#[cfg(target_os = "windows")]
impl Drop for BitmapGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = windows::Win32::Graphics::Gdi::DeleteObject(self.0);
        }
    }
}

#[cfg(target_os = "windows")]
fn extract_icon(aumid: Option<String>, app_name: String) -> Result<String, String> {
    let _com = ComApartment::new()?;
    let mut last_error = None;

    if let Some(aumid) = aumid.as_deref() {
        if let Ok(aumid) = super::validate_aumid(aumid) {
            let path = format!("shell:AppsFolder\\{aumid}");
            match shell_icon(&path) {
                Ok(icon) => return Ok(icon),
                Err(error) => last_error = Some(error),
            }
        }
    }

    for (_, path) in shortcut_candidates(aumid.as_deref(), &app_name)
        .into_iter()
        .take(4)
    {
        let path = path.to_string_lossy().to_string();
        match shell_icon(&path) {
            Ok(icon) => return Ok(icon),
            Err(error) => last_error = Some(error),
        }
    }

    for (_, path) in running_executable_candidates(aumid.as_deref(), &app_name)
        .into_iter()
        .take(3)
    {
        let path = path.to_string_lossy().to_string();
        match shell_icon(&path) {
            Ok(icon) => return Ok(icon),
            Err(error) => last_error = Some(error),
        }
    }

    match package_icon(aumid.as_deref(), &app_name) {
        Ok(Some(icon)) => return Ok(icon),
        Ok(None) => {}
        Err(error) => last_error = Some(error),
    }

    Err(last_error.unwrap_or_else(|| "no matching native icon source".to_string()))
}

#[cfg(target_os = "windows")]
fn shell_icon(parsing_name: &str) -> Result<String, String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_ICONONLY, SIIGBF_RESIZETOFIT,
    };

    if parsing_name.is_empty() || parsing_name.len() > 2048 || parsing_name.contains('\0') {
        return Err("invalid shell parsing name".to_string());
    }
    unsafe {
        let parsing_name = HSTRING::from(parsing_name);
        let factory: IShellItemImageFactory =
            SHCreateItemFromParsingName(PCWSTR(parsing_name.as_ptr()), None)
                .map_err(|error| error.to_string())?;
        let bitmap = factory
            .GetImage(
                SIZE { cx: 64, cy: 64 },
                SIIGBF_ICONONLY | SIIGBF_RESIZETOFIT,
            )
            .map_err(|error| error.to_string())?;
        let _bitmap = BitmapGuard(bitmap);
        bitmap_to_png_data_uri(bitmap)
    }
}

#[cfg(target_os = "windows")]
fn bitmap_to_png_data_uri(
    bitmap: windows::Win32::Graphics::Gdi::HBITMAP,
) -> Result<String, String> {
    use std::mem::{size_of, zeroed};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{
        GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS,
    };

    unsafe {
        let mut native_bitmap: BITMAP = zeroed();
        if GetObjectW(
            bitmap,
            size_of::<BITMAP>() as i32,
            Some((&mut native_bitmap as *mut BITMAP).cast()),
        ) == 0
        {
            return Err("GetObjectW failed".to_string());
        }
        let width = native_bitmap.bmWidth;
        let height = native_bitmap
            .bmHeight
            .checked_abs()
            .ok_or_else(|| "invalid bitmap height".to_string())?;
        if width <= 0 || height <= 0 || width > 256 || height > 256 {
            return Err(format!("invalid bitmap dimensions {width}x{height}"));
        }

        struct DcGuard(windows::Win32::Graphics::Gdi::HDC);
        impl Drop for DcGuard {
            fn drop(&mut self) {
                unsafe {
                    ReleaseDC(HWND::default(), self.0);
                }
            }
        }
        let dc = GetDC(HWND::default());
        if dc.is_invalid() {
            return Err("GetDC failed".to_string());
        }
        let _dc_guard = DcGuard(dc);
        let mut info: BITMAPINFO = zeroed();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = width;
        info.bmiHeader.biHeight = -height;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB.0;

        let mut bgra = vec![0_u8; width as usize * height as usize * 4];
        let copied = GetDIBits(
            dc,
            bitmap,
            0,
            height as u32,
            Some(bgra.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        if copied != height {
            return Err(format!("GetDIBits copied {copied}/{height} rows"));
        }

        let mut rgba = vec![0_u8; bgra.len()];
        let mut has_visible_pixel = false;
        for (source, target) in bgra
            .as_chunks::<4>()
            .0
            .iter()
            .zip(rgba.as_chunks_mut::<4>().0.iter_mut())
        {
            let alpha = source[3] as u16;
            has_visible_pixel |= alpha != 0;
            target[3] = source[3];
            for channel in 0..3 {
                let value = source[2 - channel] as u16;
                target[channel] = if alpha > 0 && alpha < 255 {
                    ((value * 255 + alpha / 2) / alpha).min(255) as u8
                } else {
                    value as u8
                };
            }
        }
        if !has_visible_pixel {
            return Err("bitmap is fully transparent".to_string());
        }

        super::icon_processing::process_icon_pixels(&mut rgba, width as usize, height as usize);

        let mut png = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png, width as u32, height as u32);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
            writer
                .write_image_data(&rgba)
                .map_err(|error| error.to_string())?;
            writer.finish().map_err(|error| error.to_string())?;
        }
        let data_uri = format!("data:image/png;base64,{}", BASE64.encode(&png));
        if data_uri.len() > MAX_ICON_DATA_URI_CHARS {
            return Err("encoded icon is too large".to_string());
        }
        Ok(data_uri)
    }
}

#[cfg(target_os = "windows")]
fn shortcut_candidates(aumid: Option<&str>, app_name: &str) -> Vec<(u32, PathBuf)> {
    let mut roots = Vec::new();
    if let Some(program_data) = std::env::var_os("PROGRAMDATA") {
        roots.push(PathBuf::from(program_data).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    if let Some(app_data) = std::env::var_os("APPDATA") {
        roots.push(PathBuf::from(app_data).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }

    let mut paths = Vec::new();
    for root in roots {
        collect_shortcuts(&root, 0, &mut paths);
    }
    score_paths(paths, aumid, app_name, true)
}

#[cfg(target_os = "windows")]
fn collect_shortcuts(root: &Path, depth: usize, output: &mut Vec<PathBuf>) {
    if depth > 4 || output.len() >= 1024 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        if output.len() >= 1024 {
            break;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if file_type.is_dir() {
            collect_shortcuts(&path, depth + 1, output);
        } else if file_type.is_file()
            && path
                .extension()
                .map(|extension| extension.eq_ignore_ascii_case("lnk"))
                .unwrap_or(false)
        {
            output.push(path);
        }
    }
}

#[cfg(target_os = "windows")]
fn score_paths(
    paths: Vec<PathBuf>,
    aumid: Option<&str>,
    app_name: &str,
    include_parent: bool,
) -> Vec<(u32, PathBuf)> {
    let mut seen = HashSet::new();
    let mut scored = Vec::new();
    for path in paths {
        if !seen.insert(path.clone()) {
            continue;
        }
        let stem = path
            .file_stem()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default();
        let parent = if include_parent {
            path.parent()
                .and_then(Path::file_name)
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_default()
        } else {
            String::new()
        };
        let score = best_relevance([stem.as_str(), parent.as_str()], app_name, aumid);
        if score >= MIN_MATCH_SCORE {
            scored.push((score, path));
        }
    }
    scored.sort_by_key(|candidate| std::cmp::Reverse(candidate.0));
    scored
}

#[cfg(target_os = "windows")]
fn running_executable_candidates(aumid: Option<&str>, app_name: &str) -> Vec<(u32, PathBuf)> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return Vec::new();
        };
        if snapshot.is_invalid() {
            return Vec::new();
        }
        let _snapshot = HandleGuard(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut paths = Vec::new();
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let length = entry
                    .szExeFile
                    .iter()
                    .position(|character| *character == 0)
                    .unwrap_or(entry.szExeFile.len());
                let executable = String::from_utf16_lossy(&entry.szExeFile[..length]);
                let stem = Path::new(executable.as_ref() as &str)
                    .file_stem()
                    .map(|value| value.to_string_lossy().to_string())
                    .unwrap_or_default();
                if relevance(&stem, app_name, aumid) >= MIN_MATCH_SCORE {
                    if let Some(path) = query_process_path(entry.th32ProcessID) {
                        paths.push(path);
                    }
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        score_paths(paths, aumid, app_name, false)
    }
}

#[cfg(target_os = "windows")]
fn query_process_path(process_id: u32) -> Option<PathBuf> {
    use windows::core::PWSTR;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process_id).ok()?;
        if handle.is_invalid() {
            return None;
        }
        let _handle = HandleGuard(handle);
        let mut buffer = vec![0_u16; 1024];
        let mut size = buffer.len() as u32;
        QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut size,
        )
        .ok()?;
        if size == 0 || size as usize > buffer.len() {
            return None;
        }
        Some(PathBuf::from(String::from_utf16_lossy(
            &buffer[..size as usize],
        )))
    }
}

#[cfg(target_os = "windows")]
fn package_icon(aumid: Option<&str>, app_name: &str) -> Result<Option<String>, String> {
    use windows::ApplicationModel::Package;
    use windows::Management::Deployment::PackageManager;

    let sid = current_user_sid()?;
    let manager = PackageManager::new().map_err(|error| error.to_string())?;
    let packages = manager
        .FindPackagesByUserSecurityId(&windows::core::HSTRING::from(sid))
        .map_err(|error| error.to_string())?;
    let iterator = packages.First().map_err(|error| error.to_string())?;
    let mut best_package: Option<(u32, Package)> = None;

    for _ in 0..1024 {
        match iterator.MoveNext() {
            Ok(true) => {}
            Ok(false) => break,
            Err(error) => {
                if best_package.is_none() {
                    return Err(error.to_string());
                }
                break;
            }
        }
        let Ok(package) = iterator.Current() else {
            continue;
        };
        let id = package
            .Id()
            .ok()
            .and_then(|id| id.Name().ok())
            .map(|value| value.to_string())
            .unwrap_or_default();
        let display_name = package
            .DisplayName()
            .ok()
            .map(|value| value.to_string())
            .unwrap_or_default();
        let score = best_relevance([id.as_str(), display_name.as_str()], app_name, aumid);
        if score >= MIN_MATCH_SCORE && best_package.as_ref().map(|best| best.0).unwrap_or(0) < score
        {
            best_package = Some((score, package));
        }
    }

    let Some((_, package)) = best_package else {
        return Ok(None);
    };
    let entries = package
        .GetAppListEntriesAsync()
        .and_then(|operation| operation.get())
        .map_err(|error| error.to_string())?;
    let count = entries.Size().unwrap_or(0).min(16);
    let mut candidates = Vec::new();
    for index in 0..count {
        let Ok(entry) = entries.GetAt(index) else {
            continue;
        };
        let Ok(entry_aumid) = entry.AppUserModelId() else {
            continue;
        };
        let entry_aumid = entry_aumid.to_string();
        let entry_name = entry
            .DisplayInfo()
            .ok()
            .and_then(|info| info.DisplayName().ok())
            .map(|value| value.to_string())
            .unwrap_or_default();
        let exact_aumid_bonus = if aumid == Some(entry_aumid.as_str()) {
            120
        } else {
            0
        };
        let score = exact_aumid_bonus
            + best_relevance([entry_name.as_str(), entry_aumid.as_str()], app_name, aumid);
        candidates.push((score, entry_aumid));
    }
    candidates.sort_by_key(|candidate| std::cmp::Reverse(candidate.0));

    let mut last_error = None;
    for (_, entry_aumid) in candidates.into_iter().take(4) {
        let path = format!("shell:AppsFolder\\{entry_aumid}");
        match shell_icon(&path) {
            Ok(icon) => return Ok(Some(icon)),
            Err(error) => last_error = Some(error),
        }
    }
    if let Some(error) = last_error {
        return Err(error);
    }
    Ok(None)
}

#[cfg(target_os = "windows")]
fn current_user_sid() -> Result<String, String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{LocalFree, HANDLE, HLOCAL};
    use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
    use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)
            .map_err(|error| error.to_string())?;
        let _token = HandleGuard(token);

        let mut length = 0_u32;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut length);
        if length == 0 {
            return Err("TokenUser size unavailable".to_string());
        }
        let mut buffer = vec![0_u64; (length as usize).div_ceil(8)];
        GetTokenInformation(
            token,
            TokenUser,
            Some(buffer.as_mut_ptr().cast()),
            length,
            &mut length,
        )
        .map_err(|error| error.to_string())?;
        let token_user = &*(buffer.as_ptr().cast::<TOKEN_USER>());
        let mut sid = PWSTR::null();
        ConvertSidToStringSidW(token_user.User.Sid, &mut sid).map_err(|error| error.to_string())?;
        if sid.is_null() {
            return Err("ConvertSidToStringSidW returned null".to_string());
        }
        let value = String::from_utf16_lossy(sid.as_wide());
        let _ = LocalFree(HLOCAL(sid.0.cast()));
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::{best_relevance, normalize, relevance};

    #[test]
    fn notification_icon_name_matching_prefers_exact_display_names() {
        assert_eq!(relevance("NVIDIA App", "NVIDIA App", None), 100);
        assert_eq!(
            best_relevance(
                ["Google Play Jeux bêta", "Google Play Games"],
                "Google Play Games",
                Some("Google.Play.Games"),
            ),
            100
        );
        assert_eq!(
            relevance(
                "Antigravity",
                "Windows App",
                Some("electron.app.Antigravity")
            ),
            86
        );
        assert_eq!(
            relevance(
                "electron.app.Antigravity",
                "Windows App",
                Some("electron.app.Antigravity")
            ),
            95
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn notification_icon_loading_entry_does_not_spawn_a_waiter() {
        use super::{
            cache_key, lock_cache, resolve_icon, set_cache_entry, should_resolve, CacheEntry,
        };

        let aumid = Some("obsidian.test.loading".to_string());
        let app_name = "Loading test".to_string();
        let key = cache_key(aumid.as_deref(), &app_name);
        set_cache_entry(&mut lock_cache(), key.clone(), CacheEntry::Loading);

        assert!(!should_resolve(aumid.as_deref(), &app_name));
        assert!(resolve_icon(aumid.clone(), app_name.clone()).is_none());

        let mut cache = lock_cache();
        cache.entries.remove(&key);
        cache.order.retain(|candidate| candidate != &key);
    }

    #[test]
    fn notification_icon_name_matching_rejects_generic_and_short_names() {
        assert_eq!(relevance("Windows Media Player", "Windows App", None), 0);
        assert_eq!(relevance("App", "Google Play Games", None), 0);
        assert_eq!(relevance("Play", "Google Play Games", None), 0);
        assert_eq!(relevance("Games", "Google Play Games", None), 0);
        assert_eq!(
            relevance("Games", "Windows App", Some("Google.Play.Games")),
            0
        );
        assert_eq!(
            relevance("Store", "Windows App", Some("Microsoft.Store")),
            0
        );
        assert_eq!(relevance("Chrome Remote Desktop", "Chrome", None), 0);
        assert_eq!(normalize("Sécurité Windows"), "sécuritéwindows");
    }
}
