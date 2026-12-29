//! At-rest persistence for Spotify credentials.
//!
//! - **Windows**: the JSON payload is encrypted with DPAPI
//!   (`CryptProtectData`, per-user scope, UI forbidden) and stored as a
//!   versioned JSON envelope. Legacy plaintext JSON files are migrated to the
//!   encrypted envelope on first load; no new plaintext write ever happens on
//!   Windows.
//! - **Other platforms**: no encryption is claimed. Credentials are written
//!   as plain JSON inside the per-user application data directory, with
//!   owner-only file permissions where the platform supports them, and a
//!   warning is logged once per process. Reading a DPAPI-protected envelope
//!   on a non-Windows platform fails with an explicit error instead of
//!   pretending the data is readable.

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(not(target_os = "windows"))]
use std::sync::OnceLock;

use super::auth::SpotifyCredentials;

const ENVELOPE_VERSION: u32 = 1;
const PROTECTION_DPAPI_USER: &str = "dpapi-user";

#[cfg(not(target_os = "windows"))]
static PLAINTEXT_WARNING_EMITTED: OnceLock<()> = OnceLock::new();

/// On-disk envelope used when the payload is protected at rest.
#[derive(Debug, Serialize, Deserialize)]
struct CredentialEnvelope {
    version: u32,
    protection: String,
    /// Base64-encoded protected payload (DPAPI blob on Windows).
    payload: String,
}

/// Loads credentials from `path`, migrating legacy plaintext files.
///
/// Returns `SpotifyCredentials::default()` when the file does not exist.
/// Returns an explicit error when the file uses a protection scheme that is
/// not supported on this platform (e.g. a DPAPI envelope read off Windows).
pub fn load_from_path(path: &Path) -> Result<SpotifyCredentials, String> {
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(SpotifyCredentials::default());
        }
        Err(e) => return Err(format!("Failed to read credentials file: {e}")),
    };
    let content = raw.trim_start_matches('\u{feff}');
    let value: serde_json::Value = serde_json::from_str(content)
        .map_err(|e| format!("Credentials file is not valid JSON: {e}"))?;

    let is_envelope = value.get("protection").and_then(|p| p.as_str()).is_some()
        && value.get("payload").and_then(|p| p.as_str()).is_some();

    if is_envelope {
        let envelope: CredentialEnvelope = serde_json::from_value(value)
            .map_err(|e| format!("Invalid credentials envelope: {e}"))?;
        if envelope.version != ENVELOPE_VERSION {
            return Err(format!(
                "Unsupported credentials envelope version {}",
                envelope.version
            ));
        }
        if envelope.protection != PROTECTION_DPAPI_USER {
            return Err(format!(
                "Unsupported credentials protection scheme '{}'",
                envelope.protection
            ));
        }
        let protected = BASE64_STANDARD
            .decode(envelope.payload.as_bytes())
            .map_err(|e| format!("Invalid credentials payload encoding: {e}"))?;
        let plain = dpapi_unprotect(&protected)?;
        return serde_json::from_slice::<SpotifyCredentials>(&plain)
            .map_err(|e| format!("Decrypted credentials are invalid: {e}"));
    }

    // Legacy plaintext JSON: parse, then migrate to the protected format.
    let creds: SpotifyCredentials = serde_json::from_value(value)
        .map_err(|e| format!("Unrecognized credentials file format: {e}"))?;
    log::info!(
        "Migrating legacy Spotify credentials at {} to the current storage format",
        path.display()
    );
    if let Err(e) = save_to_path(path, &creds) {
        // The credentials remain usable for this session; the failure to
        // rewrite them in protected form is surfaced in the log file.
        log::error!("Failed to migrate plaintext Spotify credentials to protected storage: {e}");
    }
    Ok(creds)
}

/// Counter keeping temp file names unique within a process; combined with
/// the process id it keeps them unique across processes as well.
static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Unique sibling temp file for an atomic Spotify credential write.
///
/// The previous fixed `spotify.json.tmp` name allowed two processes or
/// concurrent saves to write or rename each other's partial file. Including
/// the process id and a counter prevents that collision while staying in the
/// same directory so the final rename remains atomic.
pub fn temp_spotify_path(path: &Path) -> PathBuf {
    let counter = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("spotify.json");
    path.with_file_name(format!(
        "{}.{}.{}.tmp",
        file_name,
        std::process::id(),
        counter
    ))
}

/// Saves credentials to `path` atomically, protecting them at rest when the
/// platform supports it. Never writes plaintext on Windows.
pub fn save_to_path(path: &Path, creds: &SpotifyCredentials) -> Result<(), String> {
    let bytes = encode_for_storage(creds)?;
    let tmp = temp_spotify_path(path);
    crate::core::paths::write_atomic_to_temp_and_replace(path, &tmp, &bytes).map_err(
        |e| match e {
            crate::core::paths::AtomicWriteError::CreateDir(err) => {
                format!("Failed to create credentials directory: {err}")
            }
            crate::core::paths::AtomicWriteError::Write(err) => {
                format!("Failed to write credentials: {err}")
            }
            crate::core::paths::AtomicWriteError::Replace(err) => {
                format!("Failed to replace credentials file: {err}")
            }
        },
    )?;
    restrict_file_permissions(path);
    Ok(())
}

/// Serializes credentials into their on-disk byte representation.
#[cfg(target_os = "windows")]
fn encode_for_storage(creds: &SpotifyCredentials) -> Result<Vec<u8>, String> {
    let plain =
        serde_json::to_vec(creds).map_err(|e| format!("Failed to serialize credentials: {e}"))?;
    let protected = dpapi_protect(&plain)?;
    let envelope = CredentialEnvelope {
        version: ENVELOPE_VERSION,
        protection: PROTECTION_DPAPI_USER.to_string(),
        payload: BASE64_STANDARD.encode(protected),
    };
    serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Failed to serialize credentials envelope: {e}"))
}

/// Serializes credentials into their on-disk byte representation.
///
/// Non-Windows platforms do not have DPAPI: the file is plain JSON (with
/// restricted permissions applied by `restrict_file_permissions`) and this is
/// logged explicitly rather than claimed as encryption.
#[cfg(not(target_os = "windows"))]
fn encode_for_storage(creds: &SpotifyCredentials) -> Result<Vec<u8>, String> {
    if PLAINTEXT_WARNING_EMITTED.set(()).is_ok() {
        log::warn!(
            "Spotify credentials are stored WITHOUT at-rest encryption on this platform \
             (DPAPI is Windows-only); file permissions are restricted to the current user \
             where the platform supports it"
        );
    }
    serde_json::to_vec_pretty(creds).map_err(|e| format!("Failed to serialize credentials: {e}"))
}

/// Best-effort owner-only permissions on the stored credentials file.
#[cfg(unix)]
fn restrict_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Err(e) = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)) {
        log::warn!("Failed to restrict permissions on {}: {e}", path.display());
    }
}

#[cfg(not(unix))]
fn restrict_file_permissions(_path: &Path) {}

/// DPAPI decryption of a protected payload.
///
/// On non-Windows platforms this always fails with an explicit error: DPAPI
/// data cannot be read off Windows and we do not pretend otherwise.
#[cfg(not(target_os = "windows"))]
fn dpapi_unprotect(_protected: &[u8]) -> Result<Vec<u8>, String> {
    Err(
        "These Spotify credentials were protected with Windows DPAPI and cannot be read \
         on this platform; please reconnect Spotify from this device"
            .to_string(),
    )
}

#[cfg(target_os = "windows")]
fn dpapi_protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    use windows::core::HSTRING;
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(plain.len())
            .map_err(|_| "Credential payload too large for DPAPI".to_string())?,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let description = HSTRING::from("Obsidian Island Spotify credentials");
    // SAFETY: `input` points to `plain` which outlives the call; `output` is
    // a valid out-pointer. The returned blob is copied then freed with
    // `LocalFree` as required by the DPAPI contract.
    unsafe {
        CryptProtectData(
            &input,
            &description,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|e| format!("DPAPI CryptProtectData failed: {e}"))?;
    }
    take_dpapi_output(&mut output)
}

#[cfg(target_os = "windows")]
fn dpapi_unprotect(protected: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(protected.len())
            .map_err(|_| "Credential payload too large for DPAPI".to_string())?,
        pbData: protected.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: same contract as `dpapi_protect`; see above.
    unsafe {
        CryptUnprotectData(
            &input,
            None,
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
        .map_err(|e| format!("DPAPI CryptUnprotectData failed: {e}"))?;
    }
    take_dpapi_output(&mut output)
}

/// Copies a DPAPI output blob into an owned vector and frees the local
/// allocation returned by the API.
#[cfg(target_os = "windows")]
fn take_dpapi_output(
    output: &mut windows::Win32::Security::Cryptography::CRYPT_INTEGER_BLOB,
) -> Result<Vec<u8>, String> {
    if output.pbData.is_null() {
        return Err("DPAPI returned an empty output blob".to_string());
    }
    // SAFETY: DPAPI guarantees `pbData`/`cbData` describe a valid buffer of
    // `cbData` bytes until it is freed with `LocalFree`.
    let bytes =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    // SAFETY: `pbData` was allocated by DPAPI via `LocalAlloc`; freeing it
    // with `LocalFree` is the documented release path.
    unsafe {
        let _ = windows::Win32::Foundation::LocalFree(windows::Win32::Foundation::HLOCAL(
            output.pbData as *mut core::ffi::c_void,
        ));
    }
    output.pbData = std::ptr::null_mut();
    output.cbData = 0;
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_file(suffix: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "obsidian_store_unit_{}_{}_{}.json",
            suffix,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    fn sample_creds() -> SpotifyCredentials {
        SpotifyCredentials {
            client_id: "0123456789abcdef0123456789abcdef".to_string(),
            access_token: Some("access-token-value".to_string()),
            refresh_token: Some("refresh-token-value".to_string()),
            expires_at_epoch_secs: 1_800_000_000,
            account_name: Some("Account".to_string()),
        }
    }

    #[test]
    fn test_roundtrip_preserves_credentials() {
        let path = temp_file("roundtrip");
        let creds = sample_creds();
        save_to_path(&path, &creds).expect("save must succeed");
        let loaded = load_from_path(&path).expect("load must succeed");
        let _ = std::fs::remove_file(&path);
        assert_eq!(loaded.client_id, creds.client_id);
        assert_eq!(loaded.access_token, creds.access_token);
        assert_eq!(loaded.refresh_token, creds.refresh_token);
        assert_eq!(loaded.expires_at_epoch_secs, creds.expires_at_epoch_secs);
        assert_eq!(loaded.account_name, creds.account_name);
    }

    #[test]
    fn test_missing_file_returns_default() {
        let path = temp_file("missing");
        let loaded = load_from_path(&path).expect("missing file must load defaults");
        assert_eq!(loaded, SpotifyCredentials::default());
    }

    #[test]
    fn test_legacy_plaintext_is_migrated() {
        let path = temp_file("legacy");
        let creds = sample_creds();
        let legacy_json = serde_json::to_string_pretty(&creds).unwrap();
        std::fs::write(&path, &legacy_json).unwrap();

        let loaded = load_from_path(&path).expect("legacy load must succeed");
        assert_eq!(loaded.refresh_token, creds.refresh_token);

        // After migration the on-disk representation must no longer contain
        // the plaintext secrets (Windows/DPAPI). Off Windows, storage is
        // explicitly plaintext, so only round-trip correctness is asserted.
        let on_disk = std::fs::read_to_string(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        #[cfg(target_os = "windows")]
        {
            assert!(
                !on_disk.contains("refresh-token-value"),
                "plaintext refresh token must not remain on disk after migration"
            );
            assert!(
                !on_disk.contains("access-token-value"),
                "plaintext access token must not remain on disk after migration"
            );
            assert!(on_disk.contains(PROTECTION_DPAPI_USER));
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = on_disk;
        }
    }

    #[test]
    fn test_saved_file_never_contains_plaintext_secrets() {
        let path = temp_file("noplain");
        let creds = sample_creds();
        save_to_path(&path, &creds).expect("save must succeed");
        let on_disk = std::fs::read_to_string(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        #[cfg(target_os = "windows")]
        {
            assert!(!on_disk.contains("refresh-token-value"));
            assert!(!on_disk.contains("access-token-value"));
            assert!(on_disk.contains(PROTECTION_DPAPI_USER));
        }
        #[cfg(not(target_os = "windows"))]
        {
            // Non-Windows: storage is explicitly plaintext (logged as such).
            assert!(on_disk.contains("refresh-token-value"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn test_dpapi_envelope_rejected_off_windows() {
        let path = temp_file("dpapi-offwindows");
        let envelope =
            format!(r#"{{"version":1,"protection":"{PROTECTION_DPAPI_USER}","payload":"AAAA"}}"#);
        std::fs::write(&path, envelope).unwrap();
        let result = load_from_path(&path);
        let _ = std::fs::remove_file(&path);
        let err = result.expect_err("DPAPI envelope must be rejected off Windows");
        assert!(err.contains("DPAPI"));
    }

    #[test]
    fn test_debug_impl_redacts_secrets() {
        let creds = sample_creds();
        let debug = format!("{creds:?}");
        assert!(!debug.contains("refresh-token-value"));
        assert!(!debug.contains("access-token-value"));
        assert!(debug.contains("0123456789abcdef0123456789abcdef"));
    }
}
