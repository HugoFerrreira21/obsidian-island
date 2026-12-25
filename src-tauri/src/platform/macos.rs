use super::PlatformCapabilities;

pub fn capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        platform: "macos".to_string(),
        // Media session/commands are Windows-only stubs on this platform for
        // now: do not advertise them until real implementations exist.
        media_session: false,
        media_controls: false,
        notifications: false,
        system_volume: false,
    }
}
