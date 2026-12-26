use serde_json::Value;
use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

fn manifest_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read_project_file(relative: &str) -> String {
    let path = manifest_dir().join(relative);
    fs::read_to_string(&path).unwrap_or_else(|error| panic!("failed to read {:?}: {error}", path))
}

fn string_set(items: &[&str]) -> BTreeSet<String> {
    items.iter().map(|item| (*item).to_string()).collect()
}

fn string_literals(input: &str) -> BTreeSet<String> {
    input
        .split('"')
        .skip(1)
        .step_by(2)
        .map(str::to_string)
        .collect()
}

fn registered_commands() -> BTreeSet<String> {
    let lib_rs = read_project_file("src/lib.rs");
    let handler = lib_rs
        .split("tauri::generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split("])").next())
        .expect("tauri::generate_handler! block must exist");

    handler
        .lines()
        .filter_map(|line| {
            let candidate = line.trim().trim_end_matches(',');
            if candidate.is_empty() || candidate.starts_with("//") {
                return None;
            }
            candidate.rsplit("::").next().map(str::to_string)
        })
        .collect()
}

fn declared_app_commands() -> BTreeSet<String> {
    let build_rs = read_project_file("build.rs");
    let declaration = build_rs
        .split("const APP_COMMANDS")
        .nth(1)
        .and_then(|rest| rest.split("];").next())
        .expect("build.rs must declare const APP_COMMANDS");
    string_literals(declaration)
}

struct Capability {
    windows: BTreeSet<String>,
    permissions: BTreeSet<String>,
}

impl Capability {
    fn load(relative: &str) -> Self {
        let value: Value = serde_json::from_str(&read_project_file(relative))
            .unwrap_or_else(|error| panic!("invalid capability {relative}: {error}"));
        let windows = value["windows"]
            .as_array()
            .expect("capability windows must be an array")
            .iter()
            .map(|window| {
                window
                    .as_str()
                    .expect("window label must be a string")
                    .to_string()
            })
            .collect();
        let permissions = value["permissions"]
            .as_array()
            .expect("capability permissions must be an array")
            .iter()
            .map(|permission| {
                permission
                    .as_str()
                    .expect("capability permission must be a string")
                    .to_string()
            })
            .collect();
        Self {
            windows,
            permissions,
        }
    }

    fn core_permissions(&self) -> BTreeSet<String> {
        self.permissions
            .iter()
            .filter(|permission| permission.starts_with("core:"))
            .cloned()
            .collect()
    }

    fn custom_commands(&self) -> BTreeSet<String> {
        self.permissions
            .iter()
            .filter_map(|permission| permission.strip_prefix("allow-"))
            .map(|command| command.replace('-', "_"))
            .collect()
    }
}

#[test]
fn app_manifest_covers_every_registered_command() {
    let registered = registered_commands();
    assert_eq!(
        registered.len(),
        69,
        "registered IPC command inventory changed"
    );
    assert_eq!(
        registered,
        declared_app_commands(),
        "build.rs APP_COMMANDS must exactly match generate_handler!"
    );
}

#[test]
fn capabilities_enforce_per_window_least_privilege() {
    let main = Capability::load("capabilities/main.json");
    let settings = Capability::load("capabilities/settings.json");
    let pet_overlay = Capability::load("capabilities/pet_overlay.json");

    assert_eq!(main.windows, string_set(&["main"]));
    assert_eq!(settings.windows, string_set(&["settings"]));
    assert_eq!(pet_overlay.windows, string_set(&["pet_overlay"]));

    assert_eq!(
        main.core_permissions(),
        string_set(&[
            "core:event:allow-listen",
            "core:event:allow-unlisten",
            "core:event:allow-emit",
        ])
    );
    assert_eq!(
        pet_overlay.core_permissions(),
        string_set(&[
            "core:event:allow-listen",
            "core:event:allow-unlisten",
            "core:event:allow-emit",
        ])
    );
    assert_eq!(
        settings.core_permissions(),
        string_set(&[
            "core:event:allow-listen",
            "core:event:allow-unlisten",
            "core:window:allow-start-dragging",
            "core:window:allow-minimize",
            "core:window:allow-hide",
            "core:window:allow-close",
        ])
    );

    let main_commands = main.custom_commands();
    let settings_commands = settings.custom_commands();
    let pet_overlay_commands = pet_overlay.custom_commands();
    let expected_pet_overlay = string_set(&[
        "load_pet_store",
        "save_pet_store",
        "load_settings",
        "close_pet_overlay",
        "move_pet_overlay_to_monitor",
        "set_pet_overlay_hit_rects",
        "get_desktop_topology",
        "get_monitor_window_ledges",
        "get_fullscreen_monitors",
        "log_frontend_error",
    ]);
    assert_eq!(
        pet_overlay_commands, expected_pet_overlay,
        "pet_overlay window received an unexpected command permission"
    );
    let expected_settings = string_set(&[
        "set_x_offset",
        "list_monitors",
        "set_target_monitor",
        "get_foreground_app",
        "load_settings",
        "save_settings",
        "patch_settings",
        "spotify_get_state",
        "spotify_start_auth",
        "spotify_disconnect",
        "spotify_open_uri",
        "check_autostart_enabled",
        "set_autostart_enabled",
        "log_frontend_error",
    ]);
    assert_eq!(
        settings_commands, expected_settings,
        "settings window received an unexpected command permission"
    );

    let settings_only = string_set(&[
        "list_monitors",
        "set_target_monitor",
        "get_foreground_app",
        "spotify_start_auth",
        "spotify_disconnect",
        "check_autostart_enabled",
        "set_autostart_enabled",
    ]);
    for command in settings_only {
        assert!(
            !main_commands.contains(&command),
            "main window must not receive settings-only command {command}"
        );
    }

    let shared_with_main = string_set(&[
        "set_x_offset",
        "load_settings",
        "save_settings",
        "patch_settings",
        "spotify_get_state",
        "spotify_open_uri",
        "log_frontend_error",
    ]);
    for command in shared_with_main {
        assert!(
            main_commands.contains(&command),
            "main window is missing shared command {command}"
        );
    }

    assert!(
        main_commands.contains("get_current_media_update"),
        "main window must allow the unified media snapshot used by polling"
    );
    assert!(
        !settings_commands.contains("get_current_media_update"),
        "settings window does not need the main overlay media snapshot"
    );
    assert!(
        main_commands.contains("media_pause"),
        "main window must allow the dedicated pause used by the sleep timer"
    );
    assert!(
        !settings_commands.contains("media_pause"),
        "settings window does not need media transport control"
    );

    // Registered for native/backward compatibility, but not exposed to either
    // webview because the current frontend never calls them.
    let denied_everywhere = string_set(&[
        "resize_window",
        "set_window_blur_mode",
        "get_window_blur_mode",
        "get_scale_factor",
        "spotify_save_client_id",
    ]);
    let union: BTreeSet<String> = main_commands
        .union(&settings_commands)
        .cloned()
        .collect::<BTreeSet<String>>()
        .union(&pet_overlay_commands)
        .cloned()
        .collect();
    for command in &denied_everywhere {
        assert!(
            !union.contains(command),
            "command {command} must stay denied"
        );
    }

    let expected_union: BTreeSet<String> = registered_commands()
        .difference(&denied_everywhere)
        .cloned()
        .collect();
    assert_eq!(
        union, expected_union,
        "every used command must be allowed exactly where required"
    );
}
