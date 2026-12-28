#[cfg(target_os = "windows")]
use std::ffi::c_void;
#[cfg(target_os = "windows")]
use url::Url;

#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status: u32,
    pub body: String,
}

#[cfg(target_os = "windows")]
struct WinHttpHandle(*mut c_void);

#[cfg(target_os = "windows")]
impl Drop for WinHttpHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                let _ = windows::Win32::Networking::WinHttp::WinHttpCloseHandle(self.0);
            }
        }
    }
}

#[cfg(target_os = "windows")]
struct SharedWinHttpSession(*mut c_void);

#[cfg(target_os = "windows")]
unsafe impl Send for SharedWinHttpSession {}
#[cfg(target_os = "windows")]
unsafe impl Sync for SharedWinHttpSession {}

#[cfg(target_os = "windows")]
impl Drop for SharedWinHttpSession {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                let _ = windows::Win32::Networking::WinHttp::WinHttpCloseHandle(self.0);
            }
        }
    }
}

#[cfg(target_os = "windows")]
static SHARED_WINHTTP_SESSION: std::sync::OnceLock<Result<SharedWinHttpSession, String>> =
    std::sync::OnceLock::new();

#[cfg(target_os = "windows")]
const MAX_HTTP_RESPONSE_BYTES: usize = 2 * 1024 * 1024;

#[cfg(target_os = "windows")]
fn shared_winhttp_session() -> Result<*mut c_void, String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Networking::WinHttp::{
        WinHttpOpen, WinHttpSetTimeouts, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
    };
    let entry = SHARED_WINHTTP_SESSION.get_or_init(|| {
        let agent_w = HSTRING::from("ObsidianIsland/1.0");
        let session = unsafe {
            WinHttpOpen(
                &agent_w,
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                PCWSTR::null(),
                PCWSTR::null(),
                0,
            )
        };
        if session.is_null() {
            return Err("WinHttpOpen failed".to_string());
        }
        unsafe {
            let _ = WinHttpSetTimeouts(session, 5000, 5000, 10000, 10000);
        }
        Ok(SharedWinHttpSession(session))
    });
    match entry {
        Ok(s) => Ok(s.0),
        Err(e) => Err(e.clone()),
    }
}

fn contains_crlf(value: &str) -> bool {
    value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
}

pub fn validate_external_url(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("URL invalide".to_string());
    }
    if let Some(rest) = trimmed.strip_prefix("spotify:") {
        if rest.is_empty() {
            return Err("URI Spotify invalide".to_string());
        }
        return Ok(trimmed.to_string());
    }
    #[cfg(target_os = "windows")]
    {
        let parsed = Url::parse(trimmed).map_err(|e| format!("Invalid URL: {e}"))?;
        if parsed.scheme() != "https" {
            return Err("Only https:// or spotify: URLs may be opened".to_string());
        }
        let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
        let allowed = matches!(
            host.as_str(),
            "open.spotify.com" | "accounts.spotify.com" | "developer.spotify.com"
        ) || host.ends_with(".spotify.com");
        if !allowed {
            return Err("Only Spotify HTTPS URLs may be opened".to_string());
        }
        Ok(parsed.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        if !trimmed.starts_with("https://") {
            return Err("Only https:// or spotify: URLs may be opened".to_string());
        }
        Ok(trimmed.to_string())
    }
}

/// Send an HTTPS request using a pooled Windows native WinHTTP session (system TLS & proxy).
#[cfg(target_os = "windows")]
pub fn send_request(
    method: &str,
    full_url: &str,
    bearer_token: Option<&str>,
    content_type: Option<&str>,
    body: Option<&[u8]>,
) -> Result<HttpResponse, String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Networking::WinHttp::{
        WinHttpAddRequestHeaders, WinHttpConnect, WinHttpOpenRequest, WinHttpQueryDataAvailable,
        WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest,
        WINHTTP_ADDREQ_FLAG_ADD, WINHTTP_ADDREQ_FLAG_REPLACE, WINHTTP_FLAG_SECURE,
        WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    let parsed = Url::parse(full_url).map_err(|e| format!("Invalid URL: {}", e))?;
    if parsed.scheme() != "https" {
        return Err(format!("Unsupported URL scheme: {}", parsed.scheme()));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL missing host".to_string())?;
    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "URL missing port".to_string())?;

    let mut path_and_query = parsed.path().to_string();
    if path_and_query.is_empty() {
        path_and_query.push('/');
    }
    if let Some(q) = parsed.query() {
        path_and_query.push('?');
        path_and_query.push_str(q);
    }

    let session = shared_winhttp_session()?;

    let host_w = HSTRING::from(host);
    let connect = unsafe { WinHttpConnect(session, &host_w, port, 0) };
    if connect.is_null() {
        return Err(format!("WinHttpConnect failed for {}", host));
    }
    let _connect_guard = WinHttpHandle(connect);

    let verb_w = HSTRING::from(method);
    let object_w = HSTRING::from(path_and_query.as_str());
    let request = unsafe {
        WinHttpOpenRequest(
            connect,
            &verb_w,
            &object_w,
            PCWSTR::null(),
            PCWSTR::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        )
    };
    if request.is_null() {
        return Err("WinHttpOpenRequest failed".to_string());
    }
    let _request_guard = WinHttpHandle(request);

    let mut header_lines: Vec<String> = Vec::new();
    if let Some(token) = bearer_token {
        if contains_crlf(token) {
            return Err("Invalid token header characters".to_string());
        }
        header_lines.push(format!("Authorization: Bearer {}", token));
    }
    if let Some(ct) = content_type {
        if contains_crlf(ct) {
            return Err("Invalid content-type header characters".to_string());
        }
        header_lines.push(format!("Content-Type: {}", ct));
    }
    header_lines.push("Accept: application/json".to_string());

    if !header_lines.is_empty() {
        let headers_str = header_lines.join("\r\n");
        let headers_w = HSTRING::from(headers_str.as_str());
        let header_slice: &[u16] = headers_w.as_wide();
        unsafe {
            WinHttpAddRequestHeaders(
                request,
                header_slice,
                WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE,
            )
            .map_err(|e| format!("WinHttpAddRequestHeaders failed: {}", e))?;
        }
    }

    let (body_ptr, body_len) = match body {
        Some(bytes) if !bytes.is_empty() => {
            let len =
                u32::try_from(bytes.len()).map_err(|_| "Request body too large".to_string())?;
            (Some(bytes.as_ptr() as *const c_void), len)
        }
        _ => (None, 0),
    };

    unsafe {
        WinHttpSendRequest(request, None, body_ptr, body_len, body_len, 0)
            .map_err(|e| format!("WinHttpSendRequest failed: {}", e))?;

        WinHttpReceiveResponse(request, std::ptr::null_mut())
            .map_err(|e| format!("WinHttpReceiveResponse failed: {}", e))?;
    }

    let mut status: u32 = 0;
    let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
    unsafe {
        WinHttpQueryHeaders(
            request,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some(&mut status as *mut u32 as *mut c_void),
            &mut status_size,
            std::ptr::null_mut(),
        )
        .map_err(|e| format!("WinHttpQueryHeaders failed: {}", e))?;
    }

    let mut raw_body: Vec<u8> = Vec::new();
    loop {
        let mut avail: u32 = 0;
        unsafe {
            WinHttpQueryDataAvailable(request, &mut avail)
                .map_err(|e| format!("WinHttpQueryDataAvailable failed: {}", e))?;
        }
        if avail == 0 {
            break;
        }
        let remaining = MAX_HTTP_RESPONSE_BYTES.saturating_sub(raw_body.len());
        if remaining == 0 {
            return Err("Response exceeded 2MB cap".to_string());
        }
        let to_read = (avail as usize).min(remaining).min(64 * 1024);
        let mut chunk = vec![0u8; to_read];
        let mut read: u32 = 0;
        unsafe {
            WinHttpReadData(
                request,
                chunk.as_mut_ptr() as *mut c_void,
                to_read as u32,
                &mut read,
            )
            .map_err(|e| format!("WinHttpReadData failed: {}", e))?;
        }
        if read == 0 {
            break;
        }
        if raw_body.len().saturating_add(read as usize) > MAX_HTTP_RESPONSE_BYTES {
            return Err("Response exceeded 2MB cap".to_string());
        }
        raw_body.extend_from_slice(&chunk[..read as usize]);
    }

    let text = String::from_utf8_lossy(&raw_body).to_string();
    Ok(HttpResponse { status, body: text })
}

#[cfg(not(target_os = "windows"))]
pub fn send_request(
    _method: &str,
    _full_url: &str,
    _bearer_token: Option<&str>,
    _content_type: Option<&str>,
    _body: Option<&[u8]>,
) -> Result<HttpResponse, String> {
    Err("Spotify HTTPS client only supported on Windows".to_string())
}

/// Open a validated Spotify HTTPS or `spotify:` URI cleanly via Windows ShellExecuteW.
#[cfg(target_os = "windows")]
pub fn open_external_url(raw_url: &str) -> Result<(), String> {
    let validated = validate_external_url(raw_url)?;
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb = HSTRING::from("open");
    let target = HSTRING::from(validated.as_str());
    let result = unsafe {
        ShellExecuteW(
            None,
            &verb,
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (result.0 as isize) <= 32 {
        return Err("Failed to launch browser or Spotify".to_string());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn open_external_url(_raw_url: &str) -> Result<(), String> {
    Err("External URL launch only supported on Windows".to_string())
}
