//! Multi-monitor desktop topology, visible application window top-edge ledges
//! (DWM extended frame bounds) and per-monitor fullscreen detection for
//! Sakura Island's roaming desktop pet.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMonitorRect {
    pub index: usize,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub work_left: i32,
    pub work_top: i32,
    pub work_right: i32,
    pub work_bottom: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
    pub neighbor_left: Option<usize>,
    pub neighbor_right: Option<usize>,
    pub neighbor_top: Option<usize>,
    pub neighbor_bottom: Option<usize>,
    pub is_outer_left: bool,
    pub is_outer_right: bool,
    pub is_outer_top: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WindowLedge {
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub title: String,
}

fn spans_overlap(a0: i32, a1: i32, b0: i32, b1: i32) -> i32 {
    (a1.min(b1) - a0.max(b0)).max(0)
}

/// Computes neighbor links across connected monitors (within an 8 px seam
/// tolerance) and flags outermost virtual-desktop edges for short expeditions.
pub fn compute_monitor_neighbors(monitors: &mut [DesktopMonitorRect]) {
    const SEAM_TOLERANCE: i32 = 8;
    let count = monitors.len();
    for (i, mon) in monitors.iter_mut().enumerate() {
        mon.index = i;
        mon.neighbor_left = None;
        mon.neighbor_right = None;
        mon.neighbor_top = None;
        mon.neighbor_bottom = None;
    }

    for i in 0..count {
        let a_left = monitors[i].x;
        let a_top = monitors[i].y;
        let a_right = monitors[i].x + monitors[i].width;
        let a_bottom = monitors[i].y + monitors[i].height;

        let mut best_left: Option<(usize, i32)> = None;
        let mut best_right: Option<(usize, i32)> = None;
        let mut best_top: Option<(usize, i32)> = None;
        let mut best_bottom: Option<(usize, i32)> = None;

        for (j, other) in monitors.iter().enumerate() {
            if i == j {
                continue;
            }
            let b_left = other.x;
            let b_top = other.y;
            let b_right = other.x + other.width;
            let b_bottom = other.y + other.height;

            let v_overlap = spans_overlap(a_top, a_bottom, b_top, b_bottom);
            if v_overlap > 24 {
                if (b_right - a_left).abs() <= SEAM_TOLERANCE
                    && best_left.map(|(_, ov)| v_overlap > ov).unwrap_or(true)
                {
                    best_left = Some((j, v_overlap));
                }
                if (b_left - a_right).abs() <= SEAM_TOLERANCE
                    && best_right.map(|(_, ov)| v_overlap > ov).unwrap_or(true)
                {
                    best_right = Some((j, v_overlap));
                }
            }

            let h_overlap = spans_overlap(a_left, a_right, b_left, b_right);
            if h_overlap > 24 {
                if (b_bottom - a_top).abs() <= SEAM_TOLERANCE
                    && best_top.map(|(_, ov)| h_overlap > ov).unwrap_or(true)
                {
                    best_top = Some((j, h_overlap));
                }
                if (b_top - a_bottom).abs() <= SEAM_TOLERANCE
                    && best_bottom.map(|(_, ov)| h_overlap > ov).unwrap_or(true)
                {
                    best_bottom = Some((j, h_overlap));
                }
            }
        }

        monitors[i].neighbor_left = best_left.map(|(idx, _)| idx);
        monitors[i].neighbor_right = best_right.map(|(idx, _)| idx);
        monitors[i].neighbor_top = best_top.map(|(idx, _)| idx);
        monitors[i].neighbor_bottom = best_bottom.map(|(idx, _)| idx);
        monitors[i].is_outer_left = monitors[i].neighbor_left.is_none();
        monitors[i].is_outer_right = monitors[i].neighbor_right.is_none();
        monitors[i].is_outer_top = monitors[i].neighbor_top.is_none();
    }
}

/// Filters and clamps raw physical window top rects into clean logical ledges
/// relative to a monitor's work area.
pub fn filter_window_ledges_for_monitor(
    raw_windows: &[(i32, i32, i32, i32, String)],
    monitor: &DesktopMonitorRect,
) -> Vec<WindowLedge> {
    let sf = if monitor.scale_factor.is_finite() && monitor.scale_factor > 0.0 {
        monitor.scale_factor
    } else {
        1.0
    };
    let work_w = (monitor.work_right - monitor.work_left) as f64 / sf;
    let work_h = (monitor.work_bottom - monitor.work_top) as f64 / sf;
    let mut ledges = Vec::new();

    for (left, top, right, bottom, title) in raw_windows {
        let w = right - left;
        let h = bottom - top;
        if w < 120 || h < 80 {
            continue;
        }
        // Top bar must sit inside this monitor's vertical work area with room
        // above for a pet to stand/perch (not maximized flush against top=0).
        let rel_top = (*top - monitor.work_top) as f64 / sf;
        if rel_top < 36.0 || rel_top > work_h - 48.0 {
            continue;
        }
        let rel_left = ((*left - monitor.work_left) as f64 / sf).max(0.0);
        let rel_right = ((*right - monitor.work_left) as f64 / sf).min(work_w);
        if rel_right - rel_left < 80.0 {
            continue;
        }
        ledges.push(WindowLedge {
            left: (rel_left * 10.0).round() / 10.0,
            right: (rel_right * 10.0).round() / 10.0,
            top: (rel_top * 10.0).round() / 10.0,
            title: title.chars().take(48).collect(),
        });
        if ledges.len() >= 16 {
            break;
        }
    }
    ledges
}

#[cfg(target_os = "windows")]
pub fn enumerate_desktop_monitors(window: &tauri::Window) -> Vec<DesktopMonitorRect> {
    use windows::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFOEXW,
    };

    let tauri_monitors = window.available_monitors().unwrap_or_default();
    let mut raw_list: Vec<DesktopMonitorRect> = Vec::new();

    unsafe extern "system" fn enum_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let out = &mut *(data.0 as *mut Vec<DesktopMonitorRect>);
        let mut mi = MONITORINFOEXW::default();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut mi.monitorInfo).as_bool() {
            let rc = mi.monitorInfo.rcMonitor;
            let wk = mi.monitorInfo.rcWork;
            let len = mi
                .szDevice
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(mi.szDevice.len());
            let name = String::from_utf16_lossy(&mi.szDevice[..len]);
            out.push(DesktopMonitorRect {
                index: out.len(),
                name,
                x: rc.left,
                y: rc.top,
                width: (rc.right - rc.left).max(1),
                height: (rc.bottom - rc.top).max(1),
                work_left: wk.left,
                work_top: wk.top,
                work_right: wk.right,
                work_bottom: wk.bottom,
                scale_factor: 1.0,
                is_primary: (mi.monitorInfo.dwFlags & 1) != 0,
                neighbor_left: None,
                neighbor_right: None,
                neighbor_top: None,
                neighbor_bottom: None,
                is_outer_left: true,
                is_outer_right: true,
                is_outer_top: true,
            });
        }
        BOOL(1)
    }

    unsafe {
        let _ = EnumDisplayMonitors(
            HDC::default(),
            None,
            Some(enum_proc),
            LPARAM(&mut raw_list as *mut Vec<DesktopMonitorRect> as isize),
        );
    }

    // Match Tauri's per-monitor scale_factor by physical origin/size or name.
    for mon in &mut raw_list {
        if let Some(tm) = tauri_monitors.iter().find(|m| {
            let pos = m.position();
            let sz = m.size();
            (pos.x == mon.x && pos.y == mon.y && sz.width as i32 == mon.width)
                || m.name().map(|n| n == &mon.name).unwrap_or(false)
        }) {
            let sf = tm.scale_factor();
            if sf.is_finite() && sf > 0.0 {
                mon.scale_factor = sf;
            }
        }
    }

    // Stable deterministic ordering: left-to-right, then top-to-bottom.
    raw_list.sort_by_key(|m| (m.x, m.y));
    compute_monitor_neighbors(&mut raw_list);
    raw_list
}

#[cfg(not(target_os = "windows"))]
pub fn enumerate_desktop_monitors(_window: &tauri::Window) -> Vec<DesktopMonitorRect> {
    let mut list = vec![DesktopMonitorRect {
        index: 0,
        name: "PRIMARY".to_string(),
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        work_left: 0,
        work_top: 0,
        work_right: 1920,
        work_bottom: 1040,
        scale_factor: 1.0,
        is_primary: true,
        neighbor_left: None,
        neighbor_right: None,
        neighbor_top: None,
        neighbor_bottom: None,
        is_outer_left: true,
        is_outer_right: true,
        is_outer_top: true,
    }];
    compute_monitor_neighbors(&mut list);
    list
}

#[tauri::command]
pub fn get_desktop_topology(window: tauri::Window) -> Result<Vec<DesktopMonitorRect>, String> {
    Ok(enumerate_desktop_monitors(&window))
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn get_monitor_window_ledges(
    window: tauri::Window,
    monitor_index: usize,
) -> Result<Vec<WindowLedge>, String> {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE,
        GWL_STYLE, WS_CHILD, WS_EX_TOOLWINDOW,
    };

    let monitors = enumerate_desktop_monitors(&window);
    let Some(monitor) = monitors.get(monitor_index) else {
        return Ok(Vec::new());
    };

    struct EnumState {
        own_pid: u32,
        collected: Vec<(i32, i32, i32, i32, String)>,
    }

    let mut state = EnumState {
        own_pid: std::process::id(),
        collected: Vec::new(),
    };

    unsafe extern "system" fn enum_win_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let st = &mut *(lparam.0 as *mut EnumState);
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return BOOL(1);
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == st.own_pid {
            return BOOL(1);
        }

        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (style & WS_CHILD.0) != 0 || (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
            return BOOL(1);
        }

        // Skip cloaked UWP/virtual-desktop windows
        let mut cloaked: u32 = 0;
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        )
        .is_ok()
            && cloaked != 0
        {
            return BOOL(1);
        }

        let mut class_buf = [0u16; 128];
        let clen = GetClassNameW(hwnd, &mut class_buf);
        if clen > 0 {
            let class_name = String::from_utf16_lossy(&class_buf[..clen as usize]);
            if matches!(
                class_name.as_str(),
                "WorkerW" | "Progman" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return BOOL(1);
            }
        }

        let mut rect = RECT::default();
        let has_dwm_rect = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
        .is_ok();
        if !has_dwm_rect && GetWindowRect(hwnd, &mut rect).is_err() {
            return BOOL(1);
        }

        let title_len = GetWindowTextLengthW(hwnd);
        let mut title = String::new();
        if title_len > 0 {
            let mut buf = vec![0u16; (title_len + 1) as usize];
            let copied = GetWindowTextW(hwnd, &mut buf);
            if copied > 0 {
                title = String::from_utf16_lossy(&buf[..copied as usize]);
            }
        }
        if title.trim().is_empty() {
            return BOOL(1);
        }

        st.collected
            .push((rect.left, rect.top, rect.right, rect.bottom, title));
        BOOL(1)
    }

    unsafe {
        let _ = EnumWindows(
            Some(enum_win_proc),
            LPARAM(&mut state as *mut EnumState as isize),
        );
    }

    Ok(filter_window_ledges_for_monitor(&state.collected, monitor))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_monitor_window_ledges(
    _window: tauri::Window,
    _monitor_index: usize,
) -> Result<Vec<WindowLedge>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn get_fullscreen_monitors(window: tauri::Window) -> Result<Vec<usize>, String> {
    use windows::Win32::Foundation::{CloseHandle, RECT};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowPlacement, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindow, GWL_STYLE, SW_SHOWMAXIMIZED, WINDOWPLACEMENT,
        WS_CAPTION, WS_CHILD, WS_MAXIMIZE, WS_MINIMIZE, WS_VISIBLE,
    };

    let monitors = enumerate_desktop_monitors(&window);
    let mut fs_indices = Vec::new();

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() || !IsWindow(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return Ok(fs_indices);
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return Ok(fs_indices);
        }

        let mut class_buf = [0u16; 128];
        let clen = GetClassNameW(hwnd, &mut class_buf);
        if clen > 0 {
            let cname = String::from_utf16_lossy(&class_buf[..clen as usize]);
            if matches!(
                cname.as_str(),
                "WorkerW" | "Progman" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            ) {
                return Ok(fs_indices);
            }
        }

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

        let mut wr = RECT::default();
        if GetWindowRect(hwnd, &mut wr).is_err() {
            return Ok(fs_indices);
        }

        let mut proc_name = String::new();
        if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            if !h.is_invalid() {
                let mut buf = vec![0u16; 260];
                let mut size = buf.len() as u32;
                if QueryFullProcessImageNameW(
                    h,
                    PROCESS_NAME_WIN32,
                    windows::core::PWSTR(buf.as_mut_ptr()),
                    &mut size,
                )
                .is_ok()
                    && size > 0
                {
                    let full = String::from_utf16_lossy(&buf[..size as usize]);
                    proc_name = full.rsplit(['\\', '/']).next().unwrap_or(&full).to_string();
                }
                let _ = CloseHandle(h);
            }
        }

        let loaded = crate::core::settings::load_settings().unwrap_or_default();
        let always = &loaded.behavior.fullscreen_always_hide_apps;
        let never = &loaded.behavior.fullscreen_never_hide_apps;

        for mon in &monitors {
            let covers_mon = wr.left <= mon.x
                && wr.top <= mon.y
                && wr.right >= mon.x + mon.width
                && wr.bottom >= mon.y + mon.height;
            if crate::core::fullscreen::classify_fullscreen_decision(
                &proc_name,
                has_visible,
                is_child,
                is_minimized,
                has_caption,
                is_maximized,
                covers_mon,
                always,
                never,
            ) {
                fs_indices.push(mon.index);
            }
        }
    }

    Ok(fs_indices)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn get_fullscreen_monitors(_window: tauri::Window) -> Result<Vec<usize>, String> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_mon(x: i32, y: i32, w: i32, h: i32, sf: f64) -> DesktopMonitorRect {
        DesktopMonitorRect {
            index: 0,
            name: format!("MON_{x}_{y}"),
            x,
            y,
            width: w,
            height: h,
            work_left: x,
            work_top: y,
            work_right: x + w,
            work_bottom: y + h - 40,
            scale_factor: sf,
            is_primary: x == 0 && y == 0,
            neighbor_left: None,
            neighbor_right: None,
            neighbor_top: None,
            neighbor_bottom: None,
            is_outer_left: true,
            is_outer_right: true,
            is_outer_top: true,
        }
    }

    #[test]
    fn test_dual_monitor_neighbors_and_outer_edges() {
        let mut mons = vec![
            make_mon(-1920, 0, 1920, 1080, 1.0),
            make_mon(0, 0, 2560, 1440, 1.25),
        ];
        compute_monitor_neighbors(&mut mons);

        assert_eq!(mons[0].neighbor_left, None);
        assert_eq!(mons[0].neighbor_right, Some(1));
        assert!(mons[0].is_outer_left);
        assert!(!mons[0].is_outer_right);

        assert_eq!(mons[1].neighbor_left, Some(0));
        assert_eq!(mons[1].neighbor_right, None);
        assert!(!mons[1].is_outer_left);
        assert!(mons[1].is_outer_right);
    }

    #[test]
    fn test_filter_window_ledges_respects_work_area_and_dpi() {
        let mon = make_mon(0, 0, 2560, 1440, 2.0);
        // Logical work area is 1280 x 700
        let raw = vec![
            (200, 300, 1200, 1000, "VS Code".to_string()), // logical left=100, right=600, top=150 -> valid
            (0, 0, 2560, 1400, "Maximized".to_string()),   // top=0 < 36 -> skipped
            (100, 400, 180, 460, "Tiny".to_string()),      // width < 120 -> skipped
        ];
        let ledges = filter_window_ledges_for_monitor(&raw, &mon);
        assert_eq!(ledges.len(), 1);
        assert_eq!(ledges[0].left, 100.0);
        assert_eq!(ledges[0].right, 600.0);
        assert_eq!(ledges[0].top, 150.0);
        assert_eq!(ledges[0].title, "VS Code");
    }
}
