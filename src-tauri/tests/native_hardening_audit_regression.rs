//! Regression coverage for the native hardening audit lot:
//! - fullscreen WinEvent hook installation retry/health policy,
//! - mixed-DPI monitor profile sync (rect + profile key + name together),
//! - Spotify OAuth callback head reassembly and reject-vs-abort classification.
//!
//! Pure policy/parsing tests run on any OS; tests that mutate the
//! process-global monitor state serialize on `MONITOR_STATE_LOCK`.

use std::io::Read;
use std::sync::{Mutex, MutexGuard};

use obsidian_island_lib::core::fullscreen::{
    evaluate_hook_install, fullscreen_listener_healthy, HookInstallDecision,
};
use obsidian_island_lib::core::window::{
    build_monitor_profile_key, get_current_monitor_profile_key, get_target_monitor_name,
    get_target_monitor_rect, sync_monitor_profile_from_raw,
};
use obsidian_island_lib::services::spotify::auth::{
    classify_oauth_callback_request, find_request_head_end, parse_oauth_callback_request,
    read_request_head_from, CallbackHeadRead, OAuthCallbackAction,
};

/// Serializes tests that mutate the process-global monitor state
/// (profile key / target rect / target name).
static MONITOR_STATE_LOCK: Mutex<()> = Mutex::new(());

fn lock_monitor_state() -> MutexGuard<'static, ()> {
    MONITOR_STATE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ---------------------------------------------------------------------------
// Fullscreen hook health
// ---------------------------------------------------------------------------

#[test]
fn fullscreen_hook_install_policy_retries_then_gives_up() {
    // All handles valid -> run the message loop immediately, even on the
    // last allowed attempt.
    assert_eq!(evaluate_hook_install(true, 1, 3), HookInstallDecision::Run);
    assert_eq!(evaluate_hook_install(true, 3, 3), HookInstallDecision::Run);

    // Failures retry while attempts remain...
    assert_eq!(
        evaluate_hook_install(false, 1, 3),
        HookInstallDecision::Retry
    );
    assert_eq!(
        evaluate_hook_install(false, 2, 3),
        HookInstallDecision::Retry
    );
    // ...and give up (re-arming the started flag) once attempts are exhausted.
    assert_eq!(
        evaluate_hook_install(false, 3, 3),
        HookInstallDecision::GiveUp
    );

    // A single-attempt configuration gives up on the first failure.
    assert_eq!(
        evaluate_hook_install(false, 1, 1),
        HookInstallDecision::GiveUp
    );
}

#[test]
fn fullscreen_listener_reports_unhealthy_before_setup() {
    // The listener thread is never spawned in the test process, so the health
    // flag must read false rather than latching true.
    assert!(!fullscreen_listener_healthy());
}

// ---------------------------------------------------------------------------
// Mixed-DPI monitor profile sync
// ---------------------------------------------------------------------------

#[test]
fn monitor_profile_key_differs_across_mixed_dpi() {
    // The same physical monitor at 100% vs 200% scale must produce different
    // profile buckets: this is why WM_DPICHANGED must re-sync the profile key
    // before any offset persistence.
    let at_100 = build_monitor_profile_key("\\\\.\\DISPLAY1", 3840, 2160, 1.0);
    let at_200 = build_monitor_profile_key("\\\\.\\DISPLAY1", 3840, 2160, 2.0);
    assert_eq!(at_100, "DISPLAY1|3840x2160");
    assert_eq!(at_200, "DISPLAY1|1920x1080");
    assert_ne!(at_100, at_200);

    // Two monitors with identical logical sizes still get distinct buckets.
    let other = build_monitor_profile_key("\\\\.\\DISPLAY2", 3840, 2160, 2.0);
    assert_ne!(at_200, other);
}

#[test]
fn sync_monitor_profile_from_raw_updates_rect_key_and_name() {
    let _guard = lock_monitor_state();

    // Simulate the pill landing on a secondary 3840x1080 monitor at 100%.
    let key = sync_monitor_profile_from_raw("\\\\.\\DISPLAY2", 1920, 0, 5760, 1080, 1.0);
    assert_eq!(key, "DISPLAY2|3840x1080");
    assert_eq!(get_target_monitor_rect(), Some((1920, 0, 5760, 1080)));
    assert_eq!(
        get_current_monitor_profile_key().as_deref(),
        Some("DISPLAY2|3840x1080")
    );
    // The raw device name is stored (same form tauri::Monitor::name()
    // returns) so `get_target_monitor` keeps matching it.
    assert_eq!(
        get_target_monitor_name().as_deref(),
        Some("\\\\.\\DISPLAY2")
    );

    // Mixed-DPI move: the pill is now on a 3840x2160 panel at 200%. Rect,
    // profile key AND name must all move together — previously WM_DPICHANGED
    // updated only the rect, leaving the stale key underneath any later
    // offset persistence.
    let key2 = sync_monitor_profile_from_raw("\\\\.\\DISPLAY1", 0, 0, 3840, 2160, 2.0);
    assert_eq!(key2, "DISPLAY1|1920x1080");
    assert_eq!(get_target_monitor_rect(), Some((0, 0, 3840, 2160)));
    assert_eq!(
        get_current_monitor_profile_key().as_deref(),
        Some("DISPLAY1|1920x1080")
    );
    assert_eq!(
        get_target_monitor_name().as_deref(),
        Some("\\\\.\\DISPLAY1")
    );
}

// ---------------------------------------------------------------------------
// Spotify OAuth callback classification
// ---------------------------------------------------------------------------

#[test]
fn oauth_callback_classification_separates_probes_from_genuine_denials() {
    let valid =
        "GET /callback?code=aq_code_123&state=state_xyz HTTP/1.1\r\nHost: 127.0.0.1:43821\r\n\r\n";
    assert_eq!(
        classify_oauth_callback_request(valid, "state_xyz"),
        OAuthCallbackAction::Proceed("aq_code_123".to_string())
    );

    // Wrong state: a CSRF probe must be rejected WITHOUT aborting the flow.
    let wrong_state = "GET /callback?code=aq_code_123&state=forged HTTP/1.1\r\n\r\n";
    assert!(matches!(
        classify_oauth_callback_request(wrong_state, "state_xyz"),
        OAuthCallbackAction::Reject(_)
    ));

    // State-verified error callback: genuine user denial -> abort.
    let denied = "GET /callback?error=access_denied&state=state_xyz HTTP/1.1\r\n\r\n";
    assert!(matches!(
        classify_oauth_callback_request(denied, "state_xyz"),
        OAuthCallbackAction::Abort(_)
    ));

    // Error callback with a forged state: a probe cannot impersonate a denial
    // (the state check now runs before the error param is honored).
    let forged_denial = "GET /callback?error=access_denied&state=forged HTTP/1.1\r\n\r\n";
    assert!(matches!(
        classify_oauth_callback_request(forged_denial, "state_xyz"),
        OAuthCallbackAction::Reject(_)
    ));

    // Missing code, wrong path and malformed request lines are rejections.
    let no_code = "GET /callback?state=state_xyz HTTP/1.1\r\n\r\n";
    assert!(matches!(
        classify_oauth_callback_request(no_code, "state_xyz"),
        OAuthCallbackAction::Reject(_)
    ));
    let wrong_path = "GET /other?code=aq_code_123&state=state_xyz HTTP/1.1\r\n\r\n";
    assert!(matches!(
        classify_oauth_callback_request(wrong_path, "state_xyz"),
        OAuthCallbackAction::Reject(_)
    ));
    assert!(matches!(
        classify_oauth_callback_request("GARBAGE\r\n\r\n", "state_xyz"),
        OAuthCallbackAction::Reject(_)
    ));

    // The backward-compatible wrapper keeps its Result contract.
    assert_eq!(
        parse_oauth_callback_request(valid, "state_xyz").as_deref(),
        Ok("aq_code_123")
    );
    assert!(parse_oauth_callback_request(wrong_state, "state_xyz").is_err());
}

// ---------------------------------------------------------------------------
// Spotify OAuth callback head reading
// ---------------------------------------------------------------------------

#[test]
fn find_request_head_end_detects_crlf_and_lf_terminators() {
    let head = "GET /callback?code=x HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
    let with_body = format!("{head}{{\"ignored\":true}}");
    assert_eq!(
        find_request_head_end(with_body.as_bytes()),
        Some(head.len())
    );

    let lf_only = "GET /callback HTTP/1.1\nHost: x\n\n";
    assert_eq!(
        find_request_head_end(lf_only.as_bytes()),
        Some(lf_only.len())
    );

    // No terminator yet.
    assert_eq!(
        find_request_head_end(b"GET /callback HTTP/1.1\r\nHost: x\r\n"),
        None
    );
    assert_eq!(find_request_head_end(b""), None);
}

/// A `Read` impl that replays a script of chunks/errors, simulating TCP
/// fragmentation (one small chunk per read) and failures.
struct ScriptedReader {
    steps: std::collections::VecDeque<Result<Vec<u8>, std::io::ErrorKind>>,
}

impl ScriptedReader {
    fn from_chunks(chunks: Vec<&[u8]>) -> Self {
        Self {
            steps: chunks.into_iter().map(|c| Ok(c.to_vec())).collect(),
        }
    }

    fn fragmented(data: &str, chunk_size: usize) -> Self {
        let chunks: Vec<&[u8]> = data.as_bytes().chunks(chunk_size).collect();
        Self::from_chunks(chunks)
    }
}

impl Read for ScriptedReader {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self.steps.pop_front() {
            None => Ok(0), // EOF
            Some(Ok(chunk)) => {
                let n = chunk.len().min(buf.len());
                buf[..n].copy_from_slice(&chunk[..n]);
                if n < chunk.len() {
                    self.steps.push_front(Ok(chunk[n..].to_vec()));
                }
                Ok(n)
            }
            Some(Err(kind)) => Err(std::io::Error::from(kind)),
        }
    }
}

#[test]
fn oauth_head_read_reassembles_fragmented_requests() {
    let request = "GET /callback?code=frag_code&state=state_xyz HTTP/1.1\r\nHost: 127.0.0.1:43821\r\nAccept: text/html\r\n\r\n";

    // One byte at a time: the old single-read code parsed only the first
    // fragment and aborted the flow; the bounded loop must reassemble the
    // complete head.
    let mut reader = ScriptedReader::fragmented(request, 1);
    match read_request_head_from(&mut reader, 16 * 1024) {
        CallbackHeadRead::Complete(head) => assert_eq!(head, request),
        other => panic!("expected Complete, got {other:?}"),
    }

    // Odd-sized fragments (TCP segmentation style).
    let mut reader = ScriptedReader::fragmented(request, 7);
    match read_request_head_from(&mut reader, 16 * 1024) {
        CallbackHeadRead::Complete(head) => assert_eq!(head, request),
        other => panic!("expected Complete, got {other:?}"),
    }

    // The reassembled head still classifies correctly end to end.
    let mut reader = ScriptedReader::fragmented(request, 5);
    let CallbackHeadRead::Complete(head) = read_request_head_from(&mut reader, 16 * 1024) else {
        panic!("expected Complete");
    };
    assert_eq!(
        classify_oauth_callback_request(&head, "state_xyz"),
        OAuthCallbackAction::Proceed("frag_code".to_string())
    );
}

#[test]
fn oauth_head_read_bounds_size_time_and_eof() {
    // Head larger than the bound -> TooLarge (respond 400, keep waiting).
    let mut reader = ScriptedReader::fragmented(&"A".repeat(300), 64);
    assert_eq!(
        read_request_head_from(&mut reader, 128),
        CallbackHeadRead::TooLarge
    );

    // EOF before the terminator -> Incomplete.
    let mut reader = ScriptedReader::from_chunks(vec![b"GET /callback HTTP/1.1\r\nHost: x\r\n"]);
    assert!(matches!(
        read_request_head_from(&mut reader, 16 * 1024),
        CallbackHeadRead::Incomplete(_)
    ));

    // Read timeout mid-head -> Incomplete (bounded time per connection).
    let mut reader = ScriptedReader {
        steps: vec![
            Ok(b"GET /callback HTTP/1.1\r\n".to_vec()),
            Err(std::io::ErrorKind::TimedOut),
        ]
        .into_iter()
        .collect(),
    };
    assert!(matches!(
        read_request_head_from(&mut reader, 16 * 1024),
        CallbackHeadRead::Incomplete(_)
    ));

    // Body bytes after the terminator are not part of the head.
    let mut reader = ScriptedReader::from_chunks(vec![b"GET /callback HTTP/1.1\r\n\r\nEXTRA-BODY"]);
    match read_request_head_from(&mut reader, 16 * 1024) {
        CallbackHeadRead::Complete(head) => {
            assert_eq!(head, "GET /callback HTTP/1.1\r\n\r\n")
        }
        other => panic!("expected Complete, got {other:?}"),
    }
}
