//! COM Apartment Initialization Helper.

#[cfg(target_os = "windows")]
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

/// Ensure COM is initialized on the current thread (multithreaded apartment).
/// Required because blocking commands run on runtime worker threads (not the
/// COM-initialized main thread). Safe to call repeatedly; a different existing
/// apartment mode (RPC_E_CHANGED_MODE) is ignored.
#[cfg(target_os = "windows")]
pub fn ensure_com_initialized() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn ensure_com_initialized() {}
