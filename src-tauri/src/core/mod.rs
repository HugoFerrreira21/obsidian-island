pub mod error;
pub mod fullscreen;
pub mod paths;
pub mod settings;
pub mod window;

pub use error::AppError;
pub use fullscreen::*;
pub use paths::*;
pub use settings::*;
pub use window::*;

use tauri::Manager;

pub fn setup_window(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(desktop)]
    {
        window::register_window_app_handle(app.handle().clone());
        let loaded_settings = settings::load_settings().unwrap_or_default();
        window::store_target_monitor_name(loaded_settings.window.monitor_name.clone());
        let initial_offset = loaded_settings.window.x_offset;
        window::set_current_x_offset_live(initial_offset, false);

        let main_window = app
            .get_webview_window("main")
            .or_else(|| app.webview_windows().values().next().cloned());

        if let Some(window) = main_window {
            let monitor = loaded_settings
                .window
                .monitor_name
                .as_ref()
                .and_then(|target_name| {
                    window.available_monitors().ok().and_then(|mons| {
                        mons.into_iter()
                            .find(|m| m.name().map(|n| n == target_name).unwrap_or(false))
                    })
                })
                .or_else(|| window.primary_monitor().ok().flatten())
                .or_else(|| window.current_monitor().ok().flatten());

            if let Some(monitor) = monitor {
                window::sync_monitor_rect(&monitor);
                let profile_key = window::monitor_profile_key_from_monitor(&monitor);
                let resolved_offset =
                    settings::resolve_offset_for_profile(&loaded_settings, Some(&profile_key));
                window::set_current_x_offset_live(resolved_offset, true);

                let monitor_size = monitor.size();
                let monitor_pos = monitor.position();
                let sf = monitor.scale_factor();
                let scale_factor = if sf <= 0.0 { 1.0 } else { sf };
                window::set_current_scale_factor(scale_factor);
                let window_width = 140.0;
                // Position in physical pixels from the physical monitor rect:
                // Position::Logical would be rescaled by Tauri using the
                // WINDOW's current scale factor, skewing the startup position
                // when the target monitor's DPI differs from the monitor the
                // window was created on. See
                // window::compute_physical_pill_position.
                let (x, y) = window::compute_physical_pill_position(
                    (
                        monitor_pos.x,
                        monitor_pos.y,
                        monitor_pos.x + monitor_size.width as i32,
                        monitor_pos.y + monitor_size.height as i32,
                    ),
                    window_width,
                    resolved_offset,
                    scale_factor,
                );
                let _ = window
                    .set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
            }

            let _ = window.show();
            let _ = window.set_always_on_top(true);

            #[cfg(target_os = "windows")]
            {
                if let Ok(raw_hwnd) = window.hwnd() {
                    let hwnd = windows::Win32::Foundation::HWND(raw_hwnd.0 as _);
                    window::setup_window_subclass(hwnd);
                }
            }
        } else {
            log::warn!("No webview window found in setup_window");
        }

        #[cfg(target_os = "windows")]
        {
            fullscreen::setup_fullscreen_listener(app.handle().clone());
        }
    }
    let _ = app;
    Ok(())
}
