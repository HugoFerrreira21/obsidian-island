use once_cell::sync::Lazy;
use serde::Serialize;
use std::sync::RwLock;

#[derive(Serialize, Default, Debug, Clone)]
pub struct ForegroundApp {
    pub title: String,
    #[serde(rename = "processName")]
    pub process_name: String,
    pub available: bool,
}

static FULLSCREEN_RULES_CACHE: Lazy<RwLock<(Vec<String>, Vec<String>)>> =
    Lazy::new(|| RwLock::new((Vec::new(), Vec::new())));

pub fn sync_fullscreen_rules(always_hide: &[String], never_hide: &[String]) {
    let clean_always: Vec<String> = always_hide
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let clean_never: Vec<String> = never_hide
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if let Ok(mut guard) = FULLSCREEN_RULES_CACHE.write() {
        *guard = (clean_always, clean_never);
    }
}

pub fn matches_app_rule(process_name: &str, rules: &[String]) -> bool {
    let proc_lower = process_name.trim().to_ascii_lowercase();
    if proc_lower.is_empty() {
        return false;
    }
    let proc_stem = proc_lower.strip_suffix(".exe").unwrap_or(&proc_lower);
    rules.iter().any(|rule| {
        let r = rule.trim().to_ascii_lowercase();
        if r.is_empty() {
            return false;
        }
        let r_stem = r.strip_suffix(".exe").unwrap_or(&r);
        r == proc_lower || r_stem == proc_stem
    })
}

/// Evaluates whether a foreground window on the target monitor should trigger fullscreen auto-hide,
/// combining Borderless Fullscreen heuristics with user-defined always/never app rules.
#[allow(clippy::too_many_arguments)]
pub fn classify_fullscreen_decision(
    process_name: &str,
    has_visible: bool,
    is_child: bool,
    is_minimized: bool,
    has_caption: bool,
    is_maximized: bool,
    matches_monitor: bool,
    always_hide: &[String],
    never_hide: &[String],
) -> bool {
    if !has_visible || is_child || is_minimized {
        return false;
    }
    if matches_app_rule(process_name, never_hide) {
        return false;
    }
    if matches_app_rule(process_name, always_hide) {
        return true;
    }
    if has_caption || is_maximized {
        return false;
    }
    matches_monitor
}

/// Decision taken after one `SetWinEventHook` installation attempt in the
/// fullscreen listener thread. Platform-independent so the retry/health
/// policy is unit-testable on any OS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HookInstallDecision {
    /// Every hook handle is valid: enter the message loop.
    Run,
    /// At least one handle is invalid but attempts remain: unhook the valid
    /// ones, back off, and retry.
    Retry,
    /// Attempts exhausted: unhook everything, mark the listener unhealthy and
    /// re-arm the started flag so a later setup call can try again.
    GiveUp,
}

/// Evaluates one hook-installation attempt (`attempt` is 1-based).
///
/// Installation is all-or-nothing: partial hook coverage is treated as a
/// failure because a missing `EVENT_SYSTEM_FOREGROUND` hook silently defeats
/// fullscreen detection while still looking "started".
pub fn evaluate_hook_install(
    all_handles_valid: bool,
    attempt: u32,
    max_attempts: u32,
) -> HookInstallDecision {
    if all_handles_valid {
        return HookInstallDecision::Run;
    }
    if attempt < max_attempts {
        HookInstallDecision::Retry
    } else {
        HookInstallDecision::GiveUp
    }
}

#[cfg(target_os = "windows")]
use once_cell::sync::OnceCell;
#[cfg(target_os = "windows")]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(target_os = "windows")]
use tauri::Emitter;
#[cfg(target_os = "windows")]
use windows::core::PWSTR;
#[cfg(target_os = "windows")]
use windows::Win32::Foundation::{CloseHandle, HWND, RECT};
#[cfg(target_os = "windows")]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
#[cfg(target_os = "windows")]
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, GetClassNameW, GetForegroundWindow, GetMessageW, GetWindowLongW,
    GetWindowPlacement, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
    GetWindowThreadProcessId, IsIconic, IsWindow, TranslateMessage, EVENT_OBJECT_LOCATIONCHANGE,
    EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART, GWL_STYLE, MSG,
    OBJID_WINDOW, SW_SHOWMAXIMIZED, WINDOWPLACEMENT, WINEVENT_OUTOFCONTEXT,
    WINEVENT_SKIPOWNPROCESS, WS_CAPTION, WS_CHILD, WS_MAXIMIZE, WS_MINIMIZE, WS_VISIBLE,
};

#[cfg(target_os = "windows")]
static FULLSCREEN_APP_HANDLE: OnceCell<tauri::AppHandle> = OnceCell::new();
#[cfg(target_os = "windows")]
static LAST_FULLSCREEN_STATE: AtomicBool = AtomicBool::new(false);
#[cfg(target_os = "windows")]
static HOOK_STARTED: AtomicBool = AtomicBool::new(false);
#[cfg(target_os = "windows")]
static HOOKS_HEALTHY: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
unsafe fn query_process_name_by_pid(pid: u32) -> String {
    if pid == 0 {
        return String::new();
    }
    if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
        if !handle.is_invalid() {
            let mut buf = vec![0u16; 512];
            let mut result = String::new();
            loop {
                let mut size = buf.len() as u32;
                match QueryFullProcessImageNameW(
                    handle,
                    PROCESS_NAME_WIN32,
                    PWSTR(buf.as_mut_ptr()),
                    &mut size,
                ) {
                    Ok(()) if size > 0 => {
                        let full = String::from_utf16_lossy(&buf[..size as usize]);
                        result = full.rsplit(['\\', '/']).next().unwrap_or(&full).to_string();
                        break;
                    }
                    Err(e)
                        if e.code()
                            == windows::core::HRESULT::from_win32(
                                windows::Win32::Foundation::ERROR_INSUFFICIENT_BUFFER.0,
                            )
                            && buf.len() < 4096 =>
                    {
                        buf.resize(buf.len() * 2, 0);
                    }
                    _ => break,
                }
            }
            let _ = CloseHandle(handle);
            return result;
        }
    }
    String::new()
}

#[cfg(target_os = "windows")]
fn evaluate_foreground_fullscreen() -> bool {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return false;
        }

        // 1. Exclude windows belonging to Obsidian Island itself
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return false;
        }

        // 2. Exclude Windows Shell windows (Desktop & Taskbars)
        let mut class_buf = [0u16; 256];
        let len = GetClassNameW(hwnd, &mut class_buf);
        if len > 0 {
            let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
            if class_name == "WorkerW"
                || class_name == "Progman"
                || class_name == "Shell_TrayWnd"
                || class_name == "Shell_SecondaryTrayWnd"
            {
                return false;
            }
        }

        // 3. Compare target monitor hosting Obsidian Island before evaluating window bounds/rules
        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(monitor, &mut mi).as_bool() {
            return false;
        }

        let is_target_monitor = if let Some((left, top, right, bottom)) =
            crate::core::window::get_target_monitor_rect()
        {
            mi.rcMonitor.left == left
                && mi.rcMonitor.top == top
                && mi.rcMonitor.right == right
                && mi.rcMonitor.bottom == bottom
        } else {
            (mi.dwFlags & 1) != 0
        };

        if !is_target_monitor {
            return false;
        }

        // 4. Inspect styles, bounds, and process rules
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let has_visible = (style & WS_VISIBLE.0) != 0;
        let is_child = (style & WS_CHILD.0) != 0;
        let is_minimized = (style & WS_MINIMIZE.0) != 0;
        let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;

        let mut wp = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        let placement_max =
            GetWindowPlacement(hwnd, &mut wp).is_ok() && wp.showCmd == SW_SHOWMAXIMIZED.0 as u32;
        let is_maximized = (style & WS_MAXIMIZE.0) != 0 || placement_max;

        let mut window_rect = RECT::default();
        let matches_monitor = if GetWindowRect(hwnd, &mut window_rect).is_ok() {
            window_rect.left <= mi.rcMonitor.left
                && window_rect.top <= mi.rcMonitor.top
                && window_rect.right >= mi.rcMonitor.right
                && window_rect.bottom >= mi.rcMonitor.bottom
        } else {
            false
        };

        let process_name = query_process_name_by_pid(pid);
        let (always_hide, never_hide) = FULLSCREEN_RULES_CACHE
            .read()
            .map(|g| (g.0.clone(), g.1.clone()))
            .unwrap_or_default();

        classify_fullscreen_decision(
            &process_name,
            has_visible,
            is_child,
            is_minimized,
            has_caption,
            is_maximized,
            matches_monitor,
            &always_hide,
            &never_hide,
        )
    }
}

#[cfg(target_os = "windows")]
fn check_and_emit_fullscreen() {
    let next_state = evaluate_foreground_fullscreen();
    let prev_state = LAST_FULLSCREEN_STATE.swap(next_state, Ordering::Relaxed);
    if next_state != prev_state {
        if let Some(app) = FULLSCREEN_APP_HANDLE.get() {
            let _ = app.emit("fullscreen-changed", next_state);
        }
    }
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn win_event_proc(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    id_object: i32,
    id_child: i32,
    _event_thread: u32,
    _event_time: u32,
) {
    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if event == EVENT_OBJECT_LOCATIONCHANGE {
            if id_object != OBJID_WINDOW.0 || id_child != 0 {
                return;
            }
            if hwnd != GetForegroundWindow() {
                return;
            }
        }
        check_and_emit_fullscreen();
    }));
}

/// Reports whether the WinEvent hook thread currently holds valid hooks.
/// `false` on non-Windows targets, before the listener starts, or after a
/// total installation failure / message-loop exit.
pub fn fullscreen_listener_healthy() -> bool {
    #[cfg(target_os = "windows")]
    {
        HOOKS_HEALTHY.load(Ordering::SeqCst)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[cfg(target_os = "windows")]
const FULLSCREEN_HOOK_MAX_ATTEMPTS: u32 = 3;

#[cfg(target_os = "windows")]
pub fn setup_fullscreen_listener(app_handle: tauri::AppHandle) {
    let _ = FULLSCREEN_APP_HANDLE.set(app_handle);
    if HOOK_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    let initial = evaluate_foreground_fullscreen();
    LAST_FULLSCREEN_STATE.store(initial, Ordering::Relaxed);

    // HOOK_STARTED is re-armed (reset) if the thread cannot spawn or if every
    // hook installation attempt fails, so a transient failure never latches
    // the listener permanently off.
    if let Err(e) = std::thread::Builder::new()
        .name("obsidian-fullscreen-hook".to_string())
        .spawn(|| unsafe { run_fullscreen_hook_loop() })
    {
        log::error!("Failed to spawn fullscreen hook thread: {e}");
        HOOKS_HEALTHY.store(false, Ordering::SeqCst);
        HOOK_STARTED.store(false, Ordering::SeqCst);
    }
}

#[cfg(target_os = "windows")]
unsafe fn run_fullscreen_hook_loop() {
    let flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
    let mut attempt: u32 = 0;

    // All-or-nothing installation with bounded retries: every SetWinEventHook
    // return value is checked and logged; partial coverage is unhooked and
    // retried rather than silently degrading detection.
    let hooks: [HWINEVENTHOOK; 3] = loop {
        attempt += 1;
        let installed = [
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_SYSTEM_MINIMIZESTART,
                EVENT_SYSTEM_MINIMIZEEND,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
            SetWinEventHook(
                EVENT_OBJECT_LOCATIONCHANGE,
                EVENT_OBJECT_LOCATIONCHANGE,
                None,
                Some(win_event_proc),
                0,
                0,
                flags,
            ),
        ];
        let validity = installed.map(|h| !h.is_invalid());
        let all_valid = validity.iter().all(|v| *v);
        for (idx, valid) in validity.iter().enumerate() {
            if !valid {
                log::warn!(
                    "SetWinEventHook failed for fullscreen hook #{idx} (attempt {attempt}/{FULLSCREEN_HOOK_MAX_ATTEMPTS})"
                );
            }
        }

        match evaluate_hook_install(all_valid, attempt, FULLSCREEN_HOOK_MAX_ATTEMPTS) {
            HookInstallDecision::Run => {
                log::info!("Fullscreen WinEvent hooks installed (attempt {attempt})");
                break installed;
            }
            HookInstallDecision::Retry => {
                for h in installed.iter().filter(|h| !h.is_invalid()) {
                    let _ = UnhookWinEvent(*h);
                }
                std::thread::sleep(std::time::Duration::from_millis(250 * u64::from(attempt)));
            }
            HookInstallDecision::GiveUp => {
                for h in installed.iter().filter(|h| !h.is_invalid()) {
                    let _ = UnhookWinEvent(*h);
                }
                log::error!(
                    "Fullscreen WinEvent hooks unavailable after {attempt} attempts; listener disabled until the next setup call"
                );
                HOOKS_HEALTHY.store(false, Ordering::SeqCst);
                HOOK_STARTED.store(false, Ordering::SeqCst);
                return;
            }
        }
    };

    HOOKS_HEALTHY.store(true, Ordering::SeqCst);

    // Pump messages so WINEVENT_OUTOFCONTEXT hooks are delivered on this
    // thread. GetMessageW returns -1 on error (which `.as_bool()` would treat
    // as true), so the status is inspected explicitly.
    let mut msg = MSG::default();
    loop {
        let status = GetMessageW(&mut msg, HWND(std::ptr::null_mut()), 0, 0);
        if status.0 == -1 {
            log::warn!(
                "GetMessageW failed in fullscreen hook thread: {}",
                std::io::Error::last_os_error()
            );
            break;
        }
        if status.0 == 0 {
            break; // WM_QUIT
        }
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    for h in hooks.iter().filter(|h| !h.is_invalid()) {
        if !UnhookWinEvent(*h).as_bool() {
            log::warn!("UnhookWinEvent failed during fullscreen listener shutdown");
        }
    }

    // The message loop exited: the hooks are gone, so reflect that in the
    // health flag and re-arm HOOK_STARTED for a possible restart.
    HOOKS_HEALTHY.store(false, Ordering::SeqCst);
    HOOK_STARTED.store(false, Ordering::SeqCst);
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn is_foreground_fullscreen() -> Result<bool, String> {
    let state = evaluate_foreground_fullscreen();
    LAST_FULLSCREEN_STATE.store(state, Ordering::Relaxed);
    Ok(state)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command(async)]
pub fn is_foreground_fullscreen() -> Result<bool, String> {
    Ok(false)
}

#[cfg(target_os = "windows")]
#[tauri::command(async)]
pub fn get_foreground_app() -> ForegroundApp {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return ForegroundApp::default();
        }

        let len = GetWindowTextLengthW(hwnd);
        let mut title = String::new();
        if len > 0 {
            let mut buf = vec![0u16; (len + 1) as usize];
            let copied = GetWindowTextW(hwnd, &mut buf);
            if copied > 0 {
                title = String::from_utf16_lossy(&buf[..copied as usize]);
            }
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let process_name = query_process_name_by_pid(pid);

        let title: String = title.chars().take(140).collect();
        ForegroundApp {
            title,
            process_name,
            available: true,
        }
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_foreground_app() -> ForegroundApp {
    ForegroundApp::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_borderless_fullscreen_detection_without_caption_triggers_hide() {
        // Simulates a Unity/Unreal/Chromium borderless fullscreen window spanning the monitor
        // (WS_VISIBLE set, no WS_CAPTION, no WS_MAXIMIZE, covers target monitor)
        assert!(classify_fullscreen_decision(
            "eldenring.exe",
            true,
            false,
            false,
            false,
            false,
            true,
            &[],
            &[]
        ));
    }

    #[test]
    fn test_standard_maximized_window_does_not_false_trigger() {
        assert!(!classify_fullscreen_decision(
            "chrome.exe",
            true,
            false,
            false,
            true,
            true,
            false,
            &[],
            &[]
        ));
    }

    #[test]
    fn test_always_hide_and_never_hide_rules_override_heuristics() {
        let always = vec!["valorant.exe".to_string(), "vlc".to_string()];
        let never = vec!["code.exe".to_string()];

        // never_hide wins even on full monitor borderless window
        assert!(!classify_fullscreen_decision(
            "Code.exe", true, false, false, false, false, true, &always, &never
        ));

        // always_hide hides even if window has caption/maximized or stem without .exe
        assert!(classify_fullscreen_decision(
            "vlc.exe", true, false, false, true, true, false, &always, &never
        ));
        assert!(classify_fullscreen_decision(
            "VALORANT.EXE",
            true,
            false,
            false,
            true,
            false,
            false,
            &always,
            &never
        ));
    }
}
