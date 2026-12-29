//! Common application data path resolution.
//!
//! All persistent application files (settings.json, position.json,
//! spotify.json) live under a single per-user application data directory:
//!
//! - Windows: `%APPDATA%/ObsidianIsland`. The `APPDATA` environment variable is
//!   honored first so tests can isolate storage by pointing `APPDATA` at a
//!   temporary directory (IsolatedAppData pattern).
//! - macOS: `$HOME/Library/Application Support/ObsidianIsland` (via `dirs`).
//! - Linux: `$XDG_DATA_HOME/ObsidianIsland` or
//!   `$HOME/.local/share/ObsidianIsland` (via `dirs`).
//!
//! Legacy user data from the former `PILLAR` directory is migrated
//! non-destructively by copy on startup without overwriting existing files.
//!
//! The current directory (`.`) is never used as a fallback: if no platform
//! data directory can be determined, a per-user temporary directory is used
//! as a last resort and a warning is logged.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// Name of the application folder inside the platform data directory.
pub const APP_DATA_DIR_NAME: &str = "ObsidianIsland";
/// Legacy application folder name from the PILLAR lineage (migrated non-destructively).
pub const LEGACY_APP_DATA_DIR_NAME: &str = "PILLAR";

/// File name of the main settings store.
pub const SETTINGS_FILE_NAME: &str = "settings.json";
/// File name of the legacy position store (migrated into settings.json).
pub const POSITION_FILE_NAME: &str = "position.json";
/// File name of the Spotify credentials store.
pub const SPOTIFY_FILE_NAME: &str = "spotify.json";

const MIGRATABLE_FILES: &[&str] = &[SETTINGS_FILE_NAME, POSITION_FILE_NAME, SPOTIFY_FILE_NAME];

static LAST_RESORT_WARNING_EMITTED: OnceLock<()> = OnceLock::new();

/// Returns the platform-appropriate base data directory (without the
/// application folder appended).
fn platform_data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        // Honor APPDATA first: tests isolate storage by overriding it, and it
        // is the canonical roaming app data location on Windows.
        if let Some(app_data) = std::env::var_os("APPDATA") {
            if !app_data.is_empty() {
                return Some(PathBuf::from(app_data));
            }
        }
    }
    dirs::data_dir()
}

/// Non-destructively copies legacy PILLAR user data files (`settings.json`,
/// `position.json`, `spotify.json`) from `<base>/PILLAR` into
/// `<base>/ObsidianIsland` if they do not already exist in the target folder.
///
/// Never deletes or modifies files in `<base>/PILLAR` and never overwrites
/// files already present in `<base>/ObsidianIsland`. Returns the list of file
/// names copied during this call.
pub fn migrate_legacy_data_in_base(base: &Path) -> Vec<&'static str> {
    let legacy_dir = base.join(LEGACY_APP_DATA_DIR_NAME);
    if !legacy_dir.is_dir() {
        return Vec::new();
    }

    let target_dir = base.join(APP_DATA_DIR_NAME);
    let mut copied = Vec::new();

    for &file_name in MIGRATABLE_FILES {
        let src = legacy_dir.join(file_name);
        if !src.is_file() {
            continue;
        }
        let dst = target_dir.join(file_name);
        if dst.exists() {
            continue;
        }
        if let Err(e) = std::fs::create_dir_all(&target_dir) {
            log::warn!(
                "Failed to create application data directory {} during legacy migration: {e}",
                target_dir.display()
            );
            return copied;
        }
        let tmp = target_dir.join(format!("{file_name}.{}.migrate.tmp", std::process::id()));
        match std::fs::copy(&src, &tmp) {
            Ok(_) => {
                if let Err(e) = std::fs::rename(&tmp, &dst) {
                    let _ = std::fs::remove_file(&tmp);
                    log::warn!(
                        "Failed to finalize migrated legacy file {}: {e}",
                        dst.display()
                    );
                } else {
                    copied.push(file_name);
                }
            }
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                log::warn!(
                    "Failed to copy legacy file {} to {}: {e}",
                    src.display(),
                    dst.display()
                );
            }
        }
    }

    if !copied.is_empty() {
        log::info!(
            "Migrated legacy PILLAR data files ({}) to {}",
            copied.join(", "),
            target_dir.display()
        );
    }

    copied
}

/// Runs non-destructive migration from the legacy `%APPDATA%/PILLAR` folder
/// into `%APPDATA%/ObsidianIsland` (or platform equivalent) once at startup.
pub fn migrate_legacy_data_if_needed() -> Vec<&'static str> {
    match platform_data_dir() {
        Some(base) => migrate_legacy_data_in_base(&base),
        None => Vec::new(),
    }
}

/// Returns the per-user application data directory for Obsidian Island.
///
/// Never returns the current directory. Falls back to a per-user temporary
/// directory only as a last resort (and logs a warning once per process).
pub fn app_data_dir() -> PathBuf {
    if let Some(base) = platform_data_dir() {
        return base.join(APP_DATA_DIR_NAME);
    }

    let fallback = std::env::temp_dir().join(APP_DATA_DIR_NAME);
    if LAST_RESORT_WARNING_EMITTED.set(()).is_ok() {
        log::warn!(
            "No platform user data directory available; falling back to temporary directory {}",
            fallback.display()
        );
    }
    fallback
}

/// Full path of a file inside the application data directory.
pub fn app_data_file(file_name: &str) -> PathBuf {
    app_data_dir().join(file_name)
}

/// Path of `settings.json`.
pub fn settings_file_path() -> PathBuf {
    app_data_file(SETTINGS_FILE_NAME)
}

/// Path of the legacy `position.json`.
pub fn position_file_path() -> PathBuf {
    app_data_file(POSITION_FILE_NAME)
}

/// Path of `spotify.json` (Spotify credentials store).
pub fn spotify_file_path() -> PathBuf {
    app_data_file(SPOTIFY_FILE_NAME)
}

static ATOMIC_WRITE_COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[derive(Debug)]
pub enum AtomicWriteError {
    CreateDir(std::io::Error),
    Write(std::io::Error),
    Replace(std::io::Error),
}

impl std::fmt::Display for AtomicWriteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::CreateDir(e) => write!(f, "Failed to create directory: {e}"),
            Self::Write(e) => write!(f, "Failed to write temporary file: {e}"),
            Self::Replace(e) => write!(f, "Failed to replace target file: {e}"),
        }
    }
}

/// Atomically writes `bytes` to `target` via caller-provided sibling `tmp`
/// flushed with `sync_all()` before renaming, removing `tmp` on any failure.
pub fn write_atomic_to_temp_and_replace(
    target: &Path,
    tmp: &Path,
    bytes: &[u8],
) -> Result<(), AtomicWriteError> {
    use std::io::Write;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(AtomicWriteError::CreateDir)?;
    }
    let write_res = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(tmp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if let Err(e) = write_res {
        let _ = std::fs::remove_file(tmp);
        return Err(AtomicWriteError::Write(e));
    }
    if let Err(e) = std::fs::rename(tmp, target) {
        let _ = std::fs::remove_file(tmp);
        return Err(AtomicWriteError::Replace(e));
    }
    Ok(())
}

/// Atomically writes `bytes` to `target` via a unique sibling `.tmp` file
/// flushed with `sync_all()` before renaming.
pub fn write_atomic_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let counter = ATOMIC_WRITE_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp = target.with_file_name(format!("{file_name}.{}.{counter}.tmp", std::process::id()));
    write_atomic_to_temp_and_replace(target, &tmp, bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_app_data_dir_never_current_dir() {
        let dir = app_data_dir();
        assert!(!dir.as_os_str().is_empty());
        assert_ne!(dir, PathBuf::from("."));
        assert!(dir.is_absolute() || dir.starts_with(std::env::temp_dir()));
        assert_eq!(dir.file_name().unwrap(), APP_DATA_DIR_NAME);
    }

    #[test]
    fn test_app_data_files_share_parent() {
        let settings = settings_file_path();
        let position = position_file_path();
        let spotify = spotify_file_path();
        assert_eq!(settings.parent(), position.parent());
        assert_eq!(settings.parent(), spotify.parent());
        assert_eq!(settings.file_name().unwrap(), SETTINGS_FILE_NAME);
        assert_eq!(position.file_name().unwrap(), POSITION_FILE_NAME);
        assert_eq!(spotify.file_name().unwrap(), SPOTIFY_FILE_NAME);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_windows_honors_appdata_env() {
        // Read-only check (no env mutation, to avoid racing with the settings
        // tests that isolate APPDATA under their own mutex): when APPDATA is
        // set, resolution must be rooted under it so IsolatedAppData-style
        // tests stay isolated.
        if let Some(app_data) = std::env::var_os("APPDATA") {
            if !app_data.is_empty() {
                assert_eq!(
                    app_data_dir(),
                    PathBuf::from(app_data).join(APP_DATA_DIR_NAME)
                );
            }
        }
    }

    #[test]
    fn test_migrate_legacy_data_copies_non_destructively_and_is_idempotent() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!(
            "obsidian_paths_migrate_{}_{}",
            std::process::id(),
            unique
        ));
        let _ = std::fs::remove_dir_all(&base);

        let legacy_dir = base.join(LEGACY_APP_DATA_DIR_NAME);
        let target_dir = base.join(APP_DATA_DIR_NAME);
        std::fs::create_dir_all(&legacy_dir).unwrap();
        std::fs::write(legacy_dir.join(SETTINGS_FILE_NAME), r#"{"legacy":true}"#).unwrap();
        std::fs::write(legacy_dir.join(SPOTIFY_FILE_NAME), r#"{"token":"abc"}"#).unwrap();
        std::fs::write(legacy_dir.join("unrelated.txt"), "ignore me").unwrap();

        // First run copies settings.json and spotify.json, leaving legacy intact.
        let copied = migrate_legacy_data_in_base(&base);
        assert_eq!(copied, vec![SETTINGS_FILE_NAME, SPOTIFY_FILE_NAME]);
        assert_eq!(
            std::fs::read_to_string(target_dir.join(SETTINGS_FILE_NAME)).unwrap(),
            r#"{"legacy":true}"#
        );
        assert_eq!(
            std::fs::read_to_string(target_dir.join(SPOTIFY_FILE_NAME)).unwrap(),
            r#"{"token":"abc"}"#
        );
        assert!(!target_dir.join("unrelated.txt").exists());
        assert!(legacy_dir.join(SETTINGS_FILE_NAME).exists());
        assert!(legacy_dir.join(SPOTIFY_FILE_NAME).exists());

        // Overwrite target settings.json and verify a second migration never clobbers it.
        std::fs::write(target_dir.join(SETTINGS_FILE_NAME), r#"{"updated":true}"#).unwrap();
        let copied_again = migrate_legacy_data_in_base(&base);
        assert!(copied_again.is_empty());
        assert_eq!(
            std::fs::read_to_string(target_dir.join(SETTINGS_FILE_NAME)).unwrap(),
            r#"{"updated":true}"#
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
