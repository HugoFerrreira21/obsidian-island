// src-tauri/src/ui/tray.rs
// System tray menu creation, icon setup, and workflow event routing

#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::TrayIconBuilder;
use tauri::Manager;

/// Parse workflow action identifier string into typed WorkflowActionId.
/// Supports both short names ("toggle_expand") and workflow-prefixed names ("workflow_toggle_expand").
pub fn parse_workflow_action_id(id: &str) -> Option<crate::workflows::WorkflowActionId> {
    match id {
        "toggle_expand" | "workflow_toggle_expand" => {
            Some(crate::workflows::WorkflowActionId::ToggleExpand)
        }
        "open_media_tab" | "workflow_open_media" => {
            Some(crate::workflows::WorkflowActionId::OpenMediaTab)
        }
        "open_notifications_tab" | "workflow_open_notifs" => {
            Some(crate::workflows::WorkflowActionId::OpenNotificationsTab)
        }
        "open_settings_tab" | "workflow_open_settings" | "open_settings_window" => {
            Some(crate::workflows::WorkflowActionId::OpenSettingsTab)
        }
        "open_pet_tab" | "workflow_open_pet" => {
            Some(crate::workflows::WorkflowActionId::OpenPetTab)
        }
        "toggle_desktop_pet" | "workflow_toggle_desktop_pet" => {
            Some(crate::workflows::WorkflowActionId::ToggleDesktopPet)
        }
        _ => None,
    }
}

/// IPC command to dispatch workflow actions from UI or external triggers.
///
/// Note: application quit is intentionally NOT dispatchable from the
/// renderer; it is only available from the native tray menu.
#[tauri::command]
pub fn dispatch_workflow_action(
    app: tauri::AppHandle,
    action_id: String,
    args: Option<serde_json::Value>,
) -> Result<(), String> {
    let id = parse_workflow_action_id(&action_id)
        .ok_or_else(|| format!("Unknown workflow action: {}", action_id))?;
    if matches!(id, crate::workflows::WorkflowActionId::OpenSettingsTab) {
        crate::core::window::open_or_focus_settings_window(&app)?;
    }
    crate::workflows::emit_action(&app, id, "ui", args);
    Ok(())
}

/// Initialize and mount system tray menu, icon, and click event handlers.
pub fn setup_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(desktop)]
    {
        let expand_i = MenuItem::with_id(
            app,
            "workflow_toggle_expand",
            "Ouvrir / Fermer",
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        let open_pet_i = MenuItem::with_id(
            app,
            "workflow_open_pet",
            "Mon Compagnon",
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        let toggle_desktop_pet_i = MenuItem::with_id(
            app,
            "workflow_toggle_desktop_pet",
            "Sortir / Rentrer l'animal",
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        let open_media_i =
            MenuItem::with_id(app, "workflow_open_media", "Musique", true, None::<&str>)
                .map_err(|e| e.to_string())?;
        let open_notifs_i = MenuItem::with_id(
            app,
            "workflow_open_notifs",
            "Notifications",
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        let open_settings_i = MenuItem::with_id(
            app,
            "workflow_open_settings",
            "Paramètres",
            true,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        let quit_i = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)
            .map_err(|e| e.to_string())?;

        let menu = Menu::with_items(
            app,
            &[
                &expand_i,
                &open_pet_i,
                &toggle_desktop_pet_i,
                &open_media_i,
                &open_notifs_i,
                &open_settings_i,
                &quit_i,
            ],
        )
        .map_err(|e| e.to_string())?;

        let mut tray_builder = TrayIconBuilder::new()
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(move |app_handle, event| {
                // Ensure main window is shown and focused when opening tabs via tray
                let ensure_window_visible = || {
                    if let Some(window) = app_handle.get_webview_window("main") {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                };

                match event.id.as_ref() {
                    "workflow_toggle_expand" => {
                        ensure_window_visible();
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::ToggleExpand,
                            "tray",
                            None,
                        );
                    }
                    "workflow_open_pet" => {
                        ensure_window_visible();
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::OpenPetTab,
                            "tray",
                            None,
                        );
                    }
                    "workflow_toggle_desktop_pet" => {
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::ToggleDesktopPet,
                            "tray",
                            None,
                        );
                    }
                    "workflow_open_media" => {
                        ensure_window_visible();
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::OpenMediaTab,
                            "tray",
                            None,
                        );
                    }
                    "workflow_open_notifs" => {
                        ensure_window_visible();
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::OpenNotificationsTab,
                            "tray",
                            None,
                        );
                    }
                    "workflow_open_settings" => {
                        let _ = crate::core::window::open_or_focus_settings_window(app_handle);
                        crate::workflows::emit_action(
                            app_handle,
                            crate::workflows::WorkflowActionId::OpenSettingsTab,
                            "tray",
                            None,
                        );
                    }
                    "quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                }
            });

        if let Some(icon) = app.default_window_icon() {
            tray_builder = tray_builder.icon(icon.clone());
        }

        let _tray = tray_builder.build(app).map_err(|e| e.to_string())?;
    }
    let _ = app;
    Ok(())
}
