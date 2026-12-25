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

/// Send an HTTP/HTTPS request using Windows native WinHTTP (system TLS & proxy).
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
        WinHttpAddRequestHeaders, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
        WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest, WinHttpSetTimeouts, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_ADDREQ_FLAG_ADD, WINHTTP_ADDREQ_FLAG_REPLACE, WINHTTP_FLAG_SECURE,
        WINHTTP_OPEN_REQUEST_FLAGS, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    let parsed = Url::parse(full_url).map_err(|e| format!("Invalid URL: {}", e))?;
    let is_https = match parsed.scheme() {
        "https" => true,
        "http" => false,
        other => return Err(format!("Unsupported URL scheme: {}", other)),
    };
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
    let _session_guard = WinHttpHandle(session);

    unsafe {
        let _ = WinHttpSetTimeouts(session, 5000, 5000, 10000, 10000);
    }

    let host_w = HSTRING::from(host);
    let connect = unsafe { WinHttpConnect(session, &host_w, port, 0) };
    if connect.is_null() {
        return Err(format!("WinHttpConnect failed for {}", host));
    }
    let _connect_guard = WinHttpHandle(connect);

    let verb_w = HSTRING::from(method);
    let object_w = HSTRING::from(path_and_query.as_str());
    let flags = if is_https {
        WINHTTP_FLAG_SECURE
    } else {
        WINHTTP_OPEN_REQUEST_FLAGS(0)
    };
    let request = unsafe {
        WinHttpOpenRequest(
            connect,
            &verb_w,
            &object_w,
            PCWSTR::null(),
            PCWSTR::null(),
            std::ptr::null(),
            flags,
        )
    };
    if request.is_null() {
        return Err("WinHttpOpenRequest failed".to_string());
    }
    let _request_guard = WinHttpHandle(request);

    let mut header_lines: Vec<String> = Vec::new();
    if let Some(token) = bearer_token {
        header_lines.push(format!("Authorization: Bearer {}", token));
    }
    if let Some(ct) = content_type {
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
            (Some(bytes.as_ptr() as *const c_void), bytes.len() as u32)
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
        let mut chunk = vec![0u8; avail as usize];
        let mut read: u32 = 0;
        unsafe {
            WinHttpReadData(request, chunk.as_mut_ptr() as *mut c_void, avail, &mut read)
                .map_err(|e| format!("WinHttpReadData failed: {}", e))?;
        }
        if read == 0 {
            break;
        }
        raw_body.extend_from_slice(&chunk[..read as usize]);
        if raw_body.len() > 2 * 1024 * 1024 {
            return Err("Response exceeded 2MB cap".to_string());
        }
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

/// Open an external HTTPS or Spotify URI cleanly via Windows ShellExecuteW.
#[cfg(target_os = "windows")]
pub fn open_external_url(raw_url: &str) -> Result<(), String> {
    let trimmed = raw_url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("spotify:")) {
        return Err("Only https:// or spotify: URLs may be opened".to_string());
    }
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb = HSTRING::from("open");
    let target = HSTRING::from(trimmed);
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
