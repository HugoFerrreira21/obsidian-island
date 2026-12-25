use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct VolumeHudPayload {
    pub level: u32,
    pub is_muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct PrivacyActivityState {
    pub mic_active: bool,
    pub mic_muted: bool,
    pub mic_apps: Vec<String>,
    pub cam_active: bool,
    pub cam_apps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BluetoothActivityPayload {
    pub id: String,
    pub name: String,
    pub connected: bool,
    pub battery_percent: Option<u8>,
    pub device_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DownloadActivityItem {
    pub file_name: String,
    pub full_path: String,
    pub bytes_written: u64,
    pub bytes_per_sec: f64,
    pub state: String, // "downloading" | "completed"
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct LiveActivitiesSnapshot {
    pub volume: VolumeHudPayload,
    pub privacy: PrivacyActivityState,
    pub downloads: Vec<DownloadActivityItem>,
}
