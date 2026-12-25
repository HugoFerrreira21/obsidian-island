use super::PlatformCapabilities;

pub fn capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        platform: "windows".to_string(),
        media_session: true,
        media_controls: true,
        notifications: true,
        system_volume: true,
    }
}
