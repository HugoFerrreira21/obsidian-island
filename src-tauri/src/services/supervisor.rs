//! Lightweight runtime supervisor managing graceful shutdown and feature flags
//! for background native watchers.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

static PANIC_HOOK_INSTALLED: OnceLock<()> = OnceLock::new();

#[derive(Clone)]
pub struct ServiceSupervisor {
    shutdown: Arc<AtomicBool>,
    volume_hud_enabled: Arc<AtomicBool>,
    bluetooth_enabled: Arc<AtomicBool>,
    privacy_enabled: Arc<AtomicBool>,
    downloads_enabled: Arc<AtomicBool>,
}

impl Default for ServiceSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

impl ServiceSupervisor {
    pub fn new() -> Self {
        Self {
            shutdown: Arc::new(AtomicBool::new(false)),
            volume_hud_enabled: Arc::new(AtomicBool::new(true)),
            bluetooth_enabled: Arc::new(AtomicBool::new(true)),
            privacy_enabled: Arc::new(AtomicBool::new(true)),
            downloads_enabled: Arc::new(AtomicBool::new(true)),
        }
    }

    pub fn shutdown_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.shutdown)
    }

    pub fn is_shutdown_requested(&self) -> bool {
        self.shutdown.load(Ordering::Acquire)
    }

    pub fn request_shutdown(&self) {
        self.shutdown.store(true, Ordering::Release);
    }

    pub fn sync_live_activity_flags(
        &self,
        volume_hud: bool,
        bluetooth: bool,
        mic_cam: bool,
        downloads: bool,
    ) {
        self.volume_hud_enabled.store(volume_hud, Ordering::Release);
        self.bluetooth_enabled.store(bluetooth, Ordering::Release);
        self.privacy_enabled.store(mic_cam, Ordering::Release);
        self.downloads_enabled.store(downloads, Ordering::Release);
    }

    pub fn is_volume_hud_enabled(&self) -> bool {
        self.volume_hud_enabled.load(Ordering::Acquire)
    }

    pub fn is_bluetooth_enabled(&self) -> bool {
        self.bluetooth_enabled.load(Ordering::Acquire)
    }

    pub fn is_privacy_enabled(&self) -> bool {
        self.privacy_enabled.load(Ordering::Acquire)
    }

    pub fn is_downloads_enabled(&self) -> bool {
        self.downloads_enabled.load(Ordering::Acquire)
    }
}

static GLOBAL_SUPERVISOR: OnceLock<ServiceSupervisor> = OnceLock::new();

pub fn global_supervisor() -> &'static ServiceSupervisor {
    GLOBAL_SUPERVISOR.get_or_init(ServiceSupervisor::new)
}

/// Installs a process-wide panic hook once so native panics are written to the
/// rotating application log before termination.
pub fn install_panic_hook() {
    PANIC_HOOK_INSTALLED.get_or_init(|| {
        let default_hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let location = info
                .location()
                .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
                .unwrap_or_else(|| "unknown".to_string());
            let payload = if let Some(msg) = info.payload().downcast_ref::<&str>() {
                *msg
            } else if let Some(msg) = info.payload().downcast_ref::<String>() {
                msg.as_str()
            } else {
                "non-string panic payload"
            };
            log::error!("Unrecovered Rust panic at {location}: {payload}");
            default_hook(info);
        }));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_supervisor_shutdown_and_feature_flags() {
        let sup = ServiceSupervisor::new();
        assert!(!sup.is_shutdown_requested());
        assert!(sup.is_volume_hud_enabled());
        assert!(sup.is_bluetooth_enabled());
        assert!(sup.is_privacy_enabled());
        assert!(sup.is_downloads_enabled());

        sup.sync_live_activity_flags(true, false, true, false);
        assert!(sup.is_volume_hud_enabled());
        assert!(!sup.is_bluetooth_enabled());
        assert!(sup.is_privacy_enabled());
        assert!(!sup.is_downloads_enabled());

        sup.request_shutdown();
        assert!(sup.is_shutdown_requested());
    }
}
