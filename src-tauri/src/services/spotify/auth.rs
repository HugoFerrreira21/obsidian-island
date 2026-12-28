use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use url::{form_urlencoded, Url};

use super::http::{open_external_url, send_request};
use super::store;

pub const SPOTIFY_REDIRECT_URI: &str = "http://127.0.0.1:43821/callback";
pub const SPOTIFY_LOOPBACK_ADDR: &str = "127.0.0.1:43821";
pub const SPOTIFY_SCOPES: &str = "user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private playlist-read-collaborative";

static SPOTIFY_IO_LOCK: Mutex<()> = Mutex::new(());
/// Single-flight lock serializing the whole credential refresh sequence
/// (load -> HTTP -> save) so concurrent refreshes cannot rotate the refresh
/// token on top of each other.
static REFRESH_LOCK: Mutex<()> = Mutex::new(());
static AUTH_FLOW_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpotifyCredentials {
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_at_epoch_secs: u64,
    #[serde(default)]
    pub account_name: Option<String>,
}

impl std::fmt::Debug for SpotifyCredentials {
    /// Redacted debug output: token values must never appear in logs.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SpotifyCredentials")
            .field("client_id", &self.client_id)
            .field(
                "access_token",
                &self.access_token.as_ref().map(|_| "<redacted>"),
            )
            .field(
                "refresh_token",
                &self.refresh_token.as_ref().map(|_| "<redacted>"),
            )
            .field("expires_at_epoch_secs", &self.expires_at_epoch_secs)
            .field("account_name", &self.account_name)
            .finish()
    }
}

#[derive(Debug, Deserialize)]
struct SpotifyTokenApiResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct SpotifyUserProfile {
    display_name: Option<String>,
    id: Option<String>,
}

pub fn spotify_credentials_path() -> PathBuf {
    crate::core::paths::spotify_file_path()
}

pub fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn validate_client_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() < 16
        || trimmed.len() > 64
        || !trimmed.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err(
            "Client ID Spotify invalide (32 caractères alphanumériques attendus)".to_string(),
        );
    }
    Ok(trimmed.to_string())
}

static CREDENTIALS_CACHE: std::sync::OnceLock<Mutex<Option<SpotifyCredentials>>> =
    std::sync::OnceLock::new();

fn credentials_cache() -> &'static Mutex<Option<SpotifyCredentials>> {
    CREDENTIALS_CACHE.get_or_init(|| Mutex::new(None))
}

pub fn load_credentials() -> SpotifyCredentials {
    if let Ok(cache) = credentials_cache().lock() {
        if let Some(ref creds) = *cache {
            return creds.clone();
        }
    }
    let _guard = SPOTIFY_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let path = spotify_credentials_path();
    let creds = match store::load_from_path(&path) {
        Ok(creds) => creds,
        Err(e) => {
            log::error!("Failed to load Spotify credentials: {e}");
            SpotifyCredentials::default()
        }
    };
    if let Ok(mut cache) = credentials_cache().lock() {
        *cache = Some(creds.clone());
    }
    creds
}

pub fn save_credentials(creds: &SpotifyCredentials) -> Result<(), String> {
    let _guard = SPOTIFY_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let path = spotify_credentials_path();
    store::save_to_path(&path, creds)?;
    if let Ok(mut cache) = credentials_cache().lock() {
        *cache = Some(creds.clone());
    }
    Ok(())
}

/// Updates only the client ID while excluding refresh/OAuth/disconnect
/// writers. This prevents a concurrent token rotation from being overwritten
/// by an older read-modify-write snapshot.
pub fn save_client_id(client_id: &str) -> Result<SpotifyCredentials, String> {
    let _guard = REFRESH_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut creds = load_credentials();
    creds.client_id = client_id.to_string();
    save_credentials(&creds)?;
    Ok(creds)
}

pub fn clear_tokens_keep_client_id() -> Result<SpotifyCredentials, String> {
    // Serialized with refresh/OAuth exchange so an in-flight refresh cannot
    // resurrect tokens after they have been cleared.
    let _guard = REFRESH_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut creds = load_credentials();
    creds.access_token = None;
    creds.refresh_token = None;
    creds.expires_at_epoch_secs = 0;
    creds.account_name = None;
    save_credentials(&creds)?;
    Ok(creds)
}

pub fn generate_random_urlsafe(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn compute_pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

pub fn build_authorize_url(
    client_id: &str,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let valid_id = validate_client_id(client_id)?;
    let mut url = Url::parse("https://accounts.spotify.com/authorize")
        .map_err(|e| format!("Failed to parse Spotify auth URL: {}", e))?;
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", &valid_id)
        .append_pair("scope", SPOTIFY_SCOPES)
        .append_pair("redirect_uri", SPOTIFY_REDIRECT_URI)
        .append_pair("state", state)
        .append_pair("code_challenge_method", "S256")
        .append_pair("code_challenge", code_challenge)
        .append_pair("show_dialog", "true");
    Ok(url.to_string())
}

/// How the OAuth wait loop should treat one parsed callback request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OAuthCallbackAction {
    /// Valid `code` + `state`: proceed to the token exchange.
    Proceed(String),
    /// Invalid or probe request: respond 400 and KEEP waiting for the genuine
    /// callback until the flow deadline instead of aborting the whole flow.
    Reject(String),
    /// State-verified `error` callback (the user declined on Spotify's
    /// consent screen): respond 400 and abort — waiting longer cannot produce
    /// an authorization code.
    Abort(String),
}

/// Classifies one raw OAuth callback request head.
///
/// The CSRF `state` check runs FIRST: nothing — including an `error`
/// callback — is honored without the expected state, so a local probe cannot
/// abort or influence the flow.
pub fn classify_oauth_callback_request(
    http_request: &str,
    expected_state: &str,
) -> OAuthCallbackAction {
    let request_line = http_request.lines().next().unwrap_or("");
    let Some(path_and_query) = request_line.split_whitespace().nth(1) else {
        return OAuthCallbackAction::Reject("Requête callback OAuth malformée".to_string());
    };

    let full = format!("http://127.0.0.1:43821{path_and_query}");
    let parsed = match Url::parse(&full) {
        Ok(u) => u,
        Err(e) => return OAuthCallbackAction::Reject(format!("URL callback invalide: {e}")),
    };
    if parsed.path() != "/callback" {
        return OAuthCallbackAction::Reject("Chemin callback inattendu".to_string());
    }

    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut error: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            _ => {}
        }
    }

    if state.as_deref() != Some(expected_state) {
        return OAuthCallbackAction::Reject("État OAuth incohérent (protection CSRF)".to_string());
    }
    if let Some(err) = error {
        // State matched: genuine browser redirect after a user denial.
        return OAuthCallbackAction::Abort(format!("Autorisation Spotify refusée: {err}"));
    }
    match code.filter(|s| !s.is_empty()) {
        Some(c) => OAuthCallbackAction::Proceed(c),
        None => OAuthCallbackAction::Reject("Code OAuth absent du callback".to_string()),
    }
}

/// Backward-compatible wrapper over [`classify_oauth_callback_request`]:
/// returns the authorization code on success, the error message otherwise.
pub fn parse_oauth_callback_request(
    http_request: &str,
    expected_state: &str,
) -> Result<String, String> {
    match classify_oauth_callback_request(http_request, expected_state) {
        OAuthCallbackAction::Proceed(code) => Ok(code),
        OAuthCallbackAction::Reject(msg) | OAuthCallbackAction::Abort(msg) => Err(msg),
    }
}

/// Maximum bytes accepted for one OAuth callback request head (request line
/// + headers). Larger heads are rejected with 400 and the flow keeps waiting.
pub const MAX_CALLBACK_HEAD_BYTES: usize = 16 * 1024;

/// Per-connection budget for reading a complete request head. Bounds
/// slow-loris style connections so the 180 s flow deadline stays meaningful.
pub const CALLBACK_HEAD_READ_TIMEOUT: Duration = Duration::from_secs(10);

/// Outcome of reading one callback connection's request head.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallbackHeadRead {
    /// Complete head (request line + headers, up to and including the blank
    /// line that terminates them).
    Complete(String),
    /// Connection closed, timed out or failed before the head completed.
    Incomplete(String),
    /// Head exceeded the bounded size.
    TooLarge,
}

/// Finds the end of an HTTP request head: the earliest `\r\n\r\n`, or the
/// tolerated LF-only `\n\n`. Returns the index just past the terminator.
pub fn find_request_head_end(buf: &[u8]) -> Option<usize> {
    for (i, &b) in buf.iter().enumerate() {
        if b != b'\n' {
            continue;
        }
        if buf.get(i + 1) == Some(&b'\n') {
            return Some(i + 2);
        }
        if buf.get(i + 1) == Some(&b'\r') && buf.get(i + 2) == Some(&b'\n') {
            return Some(i + 3);
        }
    }
    None
}

/// Reads one request head from `reader`, looping until the head terminator
/// arrives, the bounded size is exceeded, or the reader fails / reaches EOF.
///
/// Generic over [`Read`] so fragmented-delivery behavior (the original
/// single-`read` bug) is unit-testable without real sockets.
pub fn read_request_head_from<R: Read>(reader: &mut R, max_bytes: usize) -> CallbackHeadRead {
    let mut buf: Vec<u8> = Vec::with_capacity(2048.min(max_bytes));
    let mut chunk = [0u8; 2048];
    loop {
        if let Some(end) = find_request_head_end(&buf) {
            buf.truncate(end);
            return CallbackHeadRead::Complete(String::from_utf8_lossy(&buf).into_owned());
        }
        if buf.len() >= max_bytes {
            return CallbackHeadRead::TooLarge;
        }
        let want = chunk.len().min(max_bytes - buf.len());
        match reader.read(&mut chunk[..want]) {
            Ok(0) => {
                return CallbackHeadRead::Incomplete(
                    "Connexion fermée avant la fin des en-têtes HTTP".to_string(),
                );
            }
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                return CallbackHeadRead::Incomplete(format!(
                    "Délai de lecture du callback dépassé: {e}"
                ));
            }
            Err(e) => {
                return CallbackHeadRead::Incomplete(format!("Lecture callback impossible: {e}"));
            }
        }
    }
}

/// Reads one request head from a callback stream, capping the per-read
/// timeout to the remaining flow deadline.
fn read_request_head(stream: &mut TcpStream, deadline: std::time::Instant) -> CallbackHeadRead {
    let remaining = deadline.saturating_duration_since(std::time::Instant::now());
    let timeout = CALLBACK_HEAD_READ_TIMEOUT
        .min(remaining)
        .max(Duration::from_millis(50));
    let _ = stream.set_read_timeout(Some(timeout));
    read_request_head_from(stream, MAX_CALLBACK_HEAD_BYTES)
}

fn exchange_token_form(form_pairs: &[(&str, &str)]) -> Result<SpotifyTokenApiResponse, String> {
    let mut serializer = form_urlencoded::Serializer::new(String::new());
    for (k, v) in form_pairs {
        serializer.append_pair(k, v);
    }
    let body = serializer.finish();
    let resp = send_request(
        "POST",
        "https://accounts.spotify.com/api/token",
        None,
        Some("application/x-www-form-urlencoded"),
        Some(body.as_bytes()),
    )?;
    if resp.status < 200 || resp.status >= 300 {
        log::warn!("Spotify OAuth token endpoint returned HTTP {}", resp.status);
        let code = serde_json::from_str::<serde_json::Value>(&resp.body)
            .ok()
            .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string));
        return match code.as_deref() {
            Some("invalid_grant") => Err("invalid_grant".to_string()),
            Some(c) => Err(format!("Échec OAuth Spotify ({}): {}", resp.status, c)),
            None => Err(format!("Échec OAuth Spotify ({})", resp.status)),
        };
    }
    serde_json::from_str::<SpotifyTokenApiResponse>(&resp.body)
        .map_err(|e| format!("Réponse token Spotify invalide: {}", e))
}

fn fetch_account_display_name(access_token: &str) -> Option<String> {
    let resp = send_request(
        "GET",
        "https://api.spotify.com/v1/me",
        Some(access_token),
        None,
        None,
    )
    .ok()?;
    if resp.status < 200 || resp.status >= 300 {
        return None;
    }
    let profile = serde_json::from_str::<SpotifyUserProfile>(&resp.body).ok()?;
    profile.display_name.or(profile.id)
}

pub fn start_pkce_auth_flow<F>(client_id: &str, on_complete: F) -> Result<(), String>
where
    F: FnOnce(Result<(), String>) + Send + 'static,
{
    let clean_client_id = validate_client_id(client_id)?;
    if AUTH_FLOW_IN_PROGRESS.swap(true, Ordering::AcqRel) {
        return Err("Une connexion Spotify est déjà en cours dans le navigateur".to_string());
    }

    // Every error path after the flag is set must reset it; the spawned
    // thread resets it when the flow completes (success or failure).
    let result = start_pkce_auth_flow_guarded(&clean_client_id, on_complete);
    if result.is_err() {
        AUTH_FLOW_IN_PROGRESS.store(false, Ordering::Release);
    }
    result
}

fn start_pkce_auth_flow_guarded<F>(clean_client_id: &str, on_complete: F) -> Result<(), String>
where
    F: FnOnce(Result<(), String>) + Send + 'static,
{
    let listener = TcpListener::bind(SPOTIFY_LOOPBACK_ADDR)
        .map_err(|e| format!("Impossible d'écouter sur {} ({})", SPOTIFY_LOOPBACK_ADDR, e))?;
    let _ = listener.set_nonblocking(true);

    save_client_id(clean_client_id)?;

    let verifier = generate_random_urlsafe(48);
    let state = generate_random_urlsafe(24);
    let challenge = compute_pkce_challenge(&verifier);
    let auth_url = build_authorize_url(clean_client_id, &state, &challenge)?;

    open_external_url(&auth_url)?;

    let client_id_owned = clean_client_id.to_string();
    std::thread::spawn(move || {
        let outcome =
            wait_for_callback_and_exchange(&listener, &client_id_owned, &verifier, &state);
        AUTH_FLOW_IN_PROGRESS.store(false, Ordering::Release);
        on_complete(outcome);
    });

    Ok(())
}

/// Success page shown in the browser only after the authorization code has
/// been exchanged AND the resulting tokens persisted successfully.
const OAUTH_SUCCESS_HTML: &str = r#"<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Obsidian Island x Spotify</title><style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0a0a0e;color:#fff;font-family:system-ui,sans-serif}.card{padding:28px 32px;border-radius:20px;background:rgba(255,255,255,.05);border:1px solid rgba(30,215,96,.35);text-align:center}.dot{width:12px;height:12px;border-radius:999px;background:#1ED760;margin:0 auto 12px;box-shadow:0 0 14px #1ED760}</style></head><body><div class="card"><div class="dot"></div><h2 style="margin:0 0 8px">Spotify connecté à Obsidian Island</h2><p style="margin:0;color:rgba(255,255,255,.65);font-size:14px">Vous pouvez fermer cet onglet et profiter de la file d'attente, des playlists et du mode aléatoire.</p></div></body></html>"#;

/// Maximum number of characters of an error message reflected into the
/// HTTP response body sent back to the browser.
const MAX_REFLECTED_ERROR_CHARS: usize = 500;

/// Writes a minimal HTTP response. Error bodies are always `text/plain` so
/// messages are never interpolated into unescaped HTML.
fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn write_oauth_error_response(stream: &mut TcpStream, status: &str, err_msg: &str) {
    let brief: String = err_msg.chars().take(MAX_REFLECTED_ERROR_CHARS).collect();
    write_http_response(stream, status, "text/plain; charset=utf-8", &brief);
}

/// Exchanges the authorization code for tokens and persists them.
///
/// Runs under the same single-flight lock as token refresh so the OAuth
/// exchange cannot race a concurrent refresh and clobber rotated tokens.
fn exchange_and_store_tokens(code: &str, client_id: &str, verifier: &str) -> Result<(), String> {
    let _guard = REFRESH_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    let token_resp = exchange_token_form(&[
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", SPOTIFY_REDIRECT_URI),
        ("client_id", client_id),
        ("code_verifier", verifier),
    ])?;

    let mut creds = load_credentials();
    creds.client_id = client_id.to_string();
    creds.access_token = Some(token_resp.access_token.clone());
    if let Some(rt) = token_resp.refresh_token {
        creds.refresh_token = Some(rt);
    }
    creds.expires_at_epoch_secs = now_epoch_secs().saturating_add(token_resp.expires_in.max(60));
    creds.account_name = fetch_account_display_name(&token_resp.access_token);
    save_credentials(&creds)?;
    Ok(())
}

fn wait_for_callback_and_exchange(
    listener: &TcpListener,
    client_id: &str,
    verifier: &str,
    expected_state: &str,
) -> Result<(), String> {
    let deadline = std::time::Instant::now() + Duration::from_secs(180);
    loop {
        if std::time::Instant::now() >= deadline {
            return Err("Délai d'autorisation Spotify expiré (3 minutes)".to_string());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                // Read until the headers are complete (bounded in size and
                // time): a single read can return a fragmented request, which
                // previously made the parse fail and aborted the whole flow.
                match read_request_head(&mut stream, deadline) {
                    CallbackHeadRead::Complete(req_str) => {
                        // Ignore browser favicon probes cleanly while waiting for /callback
                        if req_str.starts_with("GET /favicon.ico") {
                            let _ = stream
                                .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
                            continue;
                        }

                        match classify_oauth_callback_request(&req_str, expected_state) {
                            OAuthCallbackAction::Proceed(code) => {
                                // Exchange and persist tokens BEFORE showing any
                                // success page: the browser only sees success once
                                // the tokens are safely stored.
                                match exchange_and_store_tokens(&code, client_id, verifier) {
                                    Ok(()) => {
                                        write_http_response(
                                            &mut stream,
                                            "200 OK",
                                            "text/html; charset=utf-8",
                                            OAUTH_SUCCESS_HTML,
                                        );
                                        return Ok(());
                                    }
                                    Err(e) => {
                                        write_oauth_error_response(
                                            &mut stream,
                                            "500 Internal Server Error",
                                            &format!("Échec de la connexion Spotify: {e}"),
                                        );
                                        return Err(e);
                                    }
                                }
                            }
                            OAuthCallbackAction::Reject(err_msg) => {
                                // Invalid/probe callback: inform the browser but
                                // keep waiting for the genuine callback until the
                                // deadline instead of aborting the whole flow.
                                log::warn!("Rejected Spotify OAuth callback: {err_msg}");
                                write_oauth_error_response(
                                    &mut stream,
                                    "400 Bad Request",
                                    &err_msg,
                                );
                                continue;
                            }
                            OAuthCallbackAction::Abort(err_msg) => {
                                write_oauth_error_response(
                                    &mut stream,
                                    "400 Bad Request",
                                    &err_msg,
                                );
                                return Err(err_msg);
                            }
                        }
                    }
                    CallbackHeadRead::TooLarge => {
                        log::warn!(
                            "Spotify OAuth callback head exceeded {MAX_CALLBACK_HEAD_BYTES} bytes"
                        );
                        write_oauth_error_response(
                            &mut stream,
                            "400 Bad Request",
                            "Requête callback trop grande",
                        );
                        continue;
                    }
                    CallbackHeadRead::Incomplete(err_msg) => {
                        log::warn!("Incomplete Spotify OAuth callback read: {err_msg}");
                        write_oauth_error_response(&mut stream, "400 Bad Request", &err_msg);
                        continue;
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(e) => return Err(format!("Erreur socket OAuth: {}", e)),
        }
    }
}

pub fn refresh_access_token_if_needed(force: bool) -> Result<String, String> {
    let _guard = REFRESH_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    refresh_access_token_if_needed_locked(force)
}

fn refresh_access_token_if_needed_locked(force: bool) -> Result<String, String> {
    let mut creds = load_credentials();
    let now = now_epoch_secs();

    if !force {
        if let Some(ref token) = creds.access_token {
            if !token.is_empty() && creds.expires_at_epoch_secs > now.saturating_add(60) {
                return Ok(token.clone());
            }
        }
    }

    let client_id = validate_client_id(&creds.client_id)?;
    let refresh_token = creds
        .refresh_token
        .clone()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Session Spotify non connectée".to_string())?;

    let token_resp = match exchange_token_form(&[
        ("grant_type", "refresh_token"),
        ("refresh_token", &refresh_token),
        ("client_id", &client_id),
    ]) {
        Ok(resp) => resp,
        Err(err) if err == "invalid_grant" => {
            log::warn!("Spotify refresh token revoked (invalid_grant); clearing session");
            creds.access_token = None;
            creds.refresh_token = None;
            creds.expires_at_epoch_secs = 0;
            creds.account_name = None;
            let _ = save_credentials(&creds);
            return Err("Session Spotify expirée, veuillez vous reconnecter".to_string());
        }
        Err(err) => return Err(err),
    };

    creds.access_token = Some(token_resp.access_token.clone());
    if let Some(new_rt) = token_resp.refresh_token {
        creds.refresh_token = Some(new_rt);
    }
    creds.expires_at_epoch_secs = now_epoch_secs().saturating_add(token_resp.expires_in.max(60));
    if creds.account_name.is_none() {
        creds.account_name = fetch_account_display_name(&token_resp.access_token);
    }
    save_credentials(&creds)?;
    Ok(token_resp.access_token)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pkce_challenge_matches_rfc7636_vector() {
        // RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_challenge(verifier), expected);
    }

    #[test]
    fn test_build_authorize_url_and_callback_parsing() {
        let client_id = "0123456789abcdef0123456789abcdef";
        let url = build_authorize_url(client_id, "state123", "challengeXYZ").unwrap();
        assert!(url.contains("client_id=0123456789abcdef0123456789abcdef"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("127.0.0.1%3A43821%2Fcallback"));

        let req = "GET /callback?code=AQBx_demo_code&state=state123 HTTP/1.1\r\nHost: 127.0.0.1:43821\r\n\r\n";
        assert_eq!(
            parse_oauth_callback_request(req, "state123").unwrap(),
            "AQBx_demo_code"
        );
        assert!(parse_oauth_callback_request(req, "wrong_state").is_err());
    }
}
