use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemNotification {
    pub id: u32,
    pub app_name: String,
    pub title: String,
    pub body: String,
    pub timestamp: u64,        // Unix timestamp in milliseconds
    pub aumid: Option<String>, // App User Model ID for activation after Windows dismissal
    /// Native application icon as a PNG data URI; None keeps the frontend glyph fallback.
    #[serde(default)]
    pub icon: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::SystemNotification;

    #[test]
    fn notification_icon_is_optional_for_legacy_payloads() {
        let legacy = r#"{
            "id": 42,
            "app_name": "Discord",
            "title": "Titre",
            "body": "Message",
            "timestamp": 1735689600000,
            "aumid": "Discord"
        }"#;
        let notification: SystemNotification = serde_json::from_str(legacy).unwrap();
        assert!(notification.icon.is_none());

        let encoded = serde_json::to_value(notification).unwrap();
        assert!(encoded.get("icon").unwrap().is_null());
    }
}
