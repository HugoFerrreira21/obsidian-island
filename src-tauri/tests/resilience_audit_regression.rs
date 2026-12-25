//! Regression coverage for the download-watcher and Spotify-store resilience lot.
//!
//! The notification parser and temporary-path policy are platform-independent,
//! so their malformed-input and collision cases run without Win32. Actual
//! `ReadDirectoryChangesW` timing, handle reopening, and short-download
//! behavior still require a Windows runtime test.

use obsidian_island_lib::core::paths::{
    migrate_legacy_data_in_base, APP_DATA_DIR_NAME, LEGACY_APP_DATA_DIR_NAME, SPOTIFY_FILE_NAME,
};
use obsidian_island_lib::services::live_activities::downloads::{
    directory_notification_policy, DirectoryNotificationPolicy,
    DIRECTORY_NOTIFICATION_OVERFLOW_ACTION,
};
use obsidian_island_lib::services::spotify::auth::SpotifyCredentials;
use obsidian_island_lib::services::spotify::store::{
    load_from_path, save_to_path, temp_spotify_path,
};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn push_u32(buffer: &mut Vec<u8>, value: u32) {
    buffer.extend_from_slice(&value.to_le_bytes());
}

/// Build one variable-length FILE_NOTIFY_INFORMATION entry with DWORD padding.
fn notification(action: u32, file_name: &str) -> Vec<u8> {
    let wide_name: Vec<u16> = file_name.encode_utf16().collect();
    let mut bytes = Vec::new();
    push_u32(&mut bytes, 0); // NextEntryOffset: last entry by default.
    push_u32(&mut bytes, action);
    push_u32(&mut bytes, (wide_name.len() * 2) as u32);
    for code_unit in wide_name {
        bytes.extend_from_slice(&code_unit.to_le_bytes());
    }
    while bytes.len() % 4 != 0 {
        bytes.push(0);
    }
    bytes
}

fn set_next_entry_offset(entry: &mut [u8], offset: usize) {
    entry[..4].copy_from_slice(&(offset as u32).to_le_bytes());
}

#[test]
fn notification_policy_accepts_valid_chains_and_honors_bytes_returned() {
    let mut first = notification(1, "first.crdownload");
    let first_len = first.len();
    set_next_entry_offset(&mut first, first_len);
    let second = notification(3, "second.part");

    let mut batch = first;
    batch.extend_from_slice(&second);
    let reported_len = batch.len();

    assert_eq!(
        directory_notification_policy(&batch, reported_len),
        DirectoryNotificationPolicy::Refresh
    );

    // The first entry points to another entry. Reporting only the first
    // entry must therefore require recovery rather than reading beyond the
    // byte count supplied by ReadDirectoryChangesW.
    assert_eq!(
        directory_notification_policy(&batch, first_len),
        DirectoryNotificationPolicy::RescanAndReopen
    );

    // Capacity beyond bytes_returned is not part of the notification stream.
    let mut storage = batch.clone();
    storage.resize(storage.len() + 32, 0xff);
    assert_eq!(
        directory_notification_policy(&storage, reported_len),
        DirectoryNotificationPolicy::Refresh
    );
}

#[test]
fn notification_policy_recovers_from_overflow_empty_and_invalid_buffers() {
    let overflow = notification(DIRECTORY_NOTIFICATION_OVERFLOW_ACTION, "");
    assert_eq!(
        directory_notification_policy(&overflow, overflow.len()),
        DirectoryNotificationPolicy::RescanAndReopen
    );

    let mut first = notification(1, "first.part");
    let first_len = first.len();
    set_next_entry_offset(&mut first, first_len);
    let mut chain = first;
    chain.extend_from_slice(&notification(DIRECTORY_NOTIFICATION_OVERFLOW_ACTION, ""));
    assert_eq!(
        directory_notification_policy(&chain, chain.len()),
        DirectoryNotificationPolicy::RescanAndReopen,
        "overflow in any entry must invalidate the whole batch"
    );

    // A zero-byte result can indicate that the notification buffer was
    // discarded; it must not be treated as a successfully parsed batch.
    assert_eq!(
        directory_notification_policy(&[], 0),
        DirectoryNotificationPolicy::RescanAndReopen
    );

    let valid = notification(1, "file.crdownload");
    assert_eq!(
        directory_notification_policy(&valid, 0),
        DirectoryNotificationPolicy::RescanAndReopen,
        "zero bytes_returned must be honored even when capacity is nonempty"
    );
    assert_eq!(
        directory_notification_policy(&valid, valid.len() + 1),
        DirectoryNotificationPolicy::RescanAndReopen,
        "a byte count beyond the actual buffer must be rejected"
    );

    let mut truncated = valid.clone();
    truncated.truncate(11);
    assert_eq!(
        directory_notification_policy(&truncated, truncated.len()),
        DirectoryNotificationPolicy::RescanAndReopen
    );

    let mut bad_name_length = valid.clone();
    bad_name_length[8..12].copy_from_slice(&u32::MAX.to_le_bytes());
    assert_eq!(
        directory_notification_policy(&bad_name_length, bad_name_length.len()),
        DirectoryNotificationPolicy::RescanAndReopen
    );

    let mut odd_name_length = valid.clone();
    odd_name_length[8..12].copy_from_slice(&1u32.to_le_bytes());
    assert_eq!(
        directory_notification_policy(&odd_name_length, odd_name_length.len()),
        DirectoryNotificationPolicy::RescanAndReopen,
        "UTF-16 file names must contain complete code units"
    );

    let mut bad_next_offset = valid.clone();
    bad_next_offset[..4].copy_from_slice(&4u32.to_le_bytes());
    assert_eq!(
        directory_notification_policy(&bad_next_offset, bad_next_offset.len()),
        DirectoryNotificationPolicy::RescanAndReopen,
        "NextEntryOffset may not point inside the current header"
    );

    let mut beyond_buffer = valid;
    beyond_buffer[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    assert_eq!(
        directory_notification_policy(&beyond_buffer, beyond_buffer.len()),
        DirectoryNotificationPolicy::RescanAndReopen
    );
}

#[test]
fn notification_parser_handles_arbitrary_short_buffers_without_panicking() {
    for len in 0..65usize {
        let bytes = vec![0xff; len];
        let _ = directory_notification_policy(&bytes, len);
    }
}

struct TestDirectory {
    path: PathBuf,
}

impl TestDirectory {
    fn new(label: &str) -> Self {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "obsidian_resilience_{label}_{}_{unique}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("test directory must be created");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn sample_credentials(marker: &str) -> SpotifyCredentials {
    SpotifyCredentials {
        client_id: "0123456789abcdef0123456789abcdef".to_string(),
        access_token: Some(format!("access-{marker}")),
        refresh_token: Some(format!("refresh-{marker}")),
        expires_at_epoch_secs: 1_800_000_000,
        account_name: Some("Account".to_string()),
    }
}

fn directory_entries(path: &Path) -> Vec<String> {
    let mut entries: Vec<String> = fs::read_dir(path)
        .expect("directory must be readable")
        .map(|entry| {
            entry
                .expect("directory entry must be readable")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    entries.sort();
    entries
}

#[test]
fn spotify_temp_path_is_process_unique_and_stays_sibling() {
    let target = std::env::temp_dir()
        .join("ObsidianIsland")
        .join("spotify.json");
    let first = temp_spotify_path(&target);
    let second = temp_spotify_path(&target);

    assert_ne!(first, second, "each save needs a distinct temp name");
    let expected_prefix = format!("spotify.json.{}.", std::process::id());
    for path in [&first, &second] {
        let name = path.file_name().unwrap().to_str().unwrap();
        assert!(
            name.starts_with(&expected_prefix),
            "temp name must derive from spotify.json and include the pid: {name}"
        );
        assert!(name.ends_with(".tmp"), "unexpected temp name: {name}");
        assert_eq!(
            path.parent(),
            target.parent(),
            "temp file must remain beside the destination for atomic rename"
        );
    }
}

#[test]
fn spotify_successful_save_roundtrips_and_leaves_no_temp_file() {
    let dir = TestDirectory::new("spotify_save");
    let target = dir.path().join("spotify.json");
    let credentials = sample_credentials("roundtrip");

    save_to_path(&target, &credentials).expect("save must succeed");
    let loaded = load_from_path(&target).expect("saved credentials must load");
    assert_eq!(loaded, credentials);
    assert_eq!(
        directory_entries(dir.path()),
        vec!["spotify.json".to_string()],
        "successful atomic replacement must not leave a temp file"
    );

    #[cfg(target_os = "windows")]
    {
        let on_disk = fs::read_to_string(&target).unwrap();
        assert!(!on_disk.contains("access-roundtrip"));
        assert!(!on_disk.contains("refresh-roundtrip"));
        assert!(on_disk.contains("dpapi-user"));
    }
}

#[test]
fn spotify_rename_failure_cleans_up_its_temporary_file() {
    let dir = TestDirectory::new("spotify_rename_failure");
    let target = dir.path().join("spotify.json");
    // A directory at the destination reliably makes renaming the temp file
    // fail on both Windows and Unix without changing permissions globally.
    fs::create_dir(&target).expect("destination directory must be created");

    let error = save_to_path(&target, &sample_credentials("rename"))
        .expect_err("renaming onto a directory must fail");
    assert!(
        error.contains("Failed to replace credentials file"),
        "unexpected error: {error}"
    );
    assert_eq!(
        directory_entries(dir.path()),
        vec!["spotify.json".to_string()],
        "rename failure must remove the unique temp file"
    );
    assert!(
        target.is_dir(),
        "the failed replacement must not remove the target"
    );
}

#[test]
fn legacy_pillar_spotify_credentials_migrate_and_decrypt_in_obsidian_island() {
    let base = TestDirectory::new("legacy_spotify_migrate");
    let legacy_path = base
        .path()
        .join(LEGACY_APP_DATA_DIR_NAME)
        .join(SPOTIFY_FILE_NAME);
    let credentials = sample_credentials("legacy-migrated");

    save_to_path(&legacy_path, &credentials).expect("legacy save must succeed");

    let copied = migrate_legacy_data_in_base(base.path());
    assert_eq!(copied, vec![SPOTIFY_FILE_NAME]);

    let migrated_path = base.path().join(APP_DATA_DIR_NAME).join(SPOTIFY_FILE_NAME);
    let loaded = load_from_path(&migrated_path).expect("migrated credentials must decrypt cleanly");
    assert_eq!(loaded, credentials);
    assert!(
        legacy_path.is_file(),
        "migration must never delete the legacy PILLAR file"
    );
}
