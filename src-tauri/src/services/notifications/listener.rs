use super::types::SystemNotification;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "windows")]
use windows::Foundation::TypedEventHandler;
#[cfg(target_os = "windows")]
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};
#[cfg(target_os = "windows")]
use windows::UI::Notifications::{
    UserNotification, UserNotificationChangedEventArgs, UserNotificationChangedKind,
};

/// Cached notification access status so we don't re-poll it on every get_notifications() call.
pub static NOTIFICATION_ACCESS_GRANTED: AtomicBool = AtomicBool::new(false);

/// Runtime mirror of `BehaviorSettingsData.remove_notifications_from_windows`.
/// When true, intercepted toasts are automatically removed from the Windows
/// Action Center; explicit user dismissal always removes them regardless.
pub static REMOVE_NOTIFICATIONS_FROM_WINDOWS: AtomicBool = AtomicBool::new(false);

/// Upper bound for tracked notification ID sets (dismissed IDs, seen IDs).
/// Once the bound is reached, the oldest ID is evicted (FIFO) so memory
/// stays bounded for long-running sessions.
pub const MAX_TRACKED_NOTIFICATION_IDS: usize = 1024;

/// A bounded set of notification IDs with FIFO eviction.
///
/// Inserting more than `capacity` distinct IDs evicts the oldest ones, which
/// bounds memory while preserving recent history. Re-inserting an existing
/// ID is a no-op and reports `false`.
#[derive(Debug, Clone)]
pub struct BoundedIdSet {
    capacity: usize,
    order: VecDeque<u32>,
    members: HashSet<u32>,
}

impl BoundedIdSet {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            order: VecDeque::new(),
            members: HashSet::new(),
        }
    }

    /// Inserts `id`; returns true if it was not already present.
    pub fn insert(&mut self, id: u32) -> bool {
        if self.members.contains(&id) {
            return false;
        }
        if self.members.len() >= self.capacity {
            if let Some(oldest) = self.order.pop_front() {
                self.members.remove(&oldest);
            }
        }
        self.order.push_back(id);
        self.members.insert(id);
        true
    }

    pub fn contains(&self, id: &u32) -> bool {
        self.members.contains(id)
    }

    pub fn len(&self) -> usize {
        self.members.len()
    }

    pub fn is_empty(&self) -> bool {
        self.members.is_empty()
    }
}

/// A bounded FIFO map of notification ID -> AUMID with eviction of the oldest
/// entry once `capacity` is reached.
///
/// Kept separate from the active notification cache so snapshot
/// reconciliation can purge stale toasts without losing the ability to
/// activate an app from a notification the UI still displays.
#[derive(Debug, Clone)]
pub struct BoundedAumidHistory {
    capacity: usize,
    order: VecDeque<u32>,
    members: HashMap<u32, String>,
}

impl BoundedAumidHistory {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            order: VecDeque::new(),
            members: HashMap::new(),
        }
    }

    /// Records `id -> aumid`. Re-recording an existing ID refreshes its AUMID
    /// without changing the eviction order.
    pub fn insert(&mut self, id: u32, aumid: String) {
        if let Some(existing) = self.members.get_mut(&id) {
            *existing = aumid;
            return;
        }
        if self.members.len() >= self.capacity {
            if let Some(oldest) = self.order.pop_front() {
                self.members.remove(&oldest);
            }
        }
        self.order.push_back(id);
        self.members.insert(id, aumid);
    }

    pub fn get(&self, id: &u32) -> Option<&String> {
        self.members.get(id)
    }

    pub fn len(&self) -> usize {
        self.members.len()
    }

    pub fn is_empty(&self) -> bool {
        self.members.is_empty()
    }
}

/// Synchronizes the runtime flag from persisted behavior settings.
pub fn sync_remove_notifications_from_windows(enabled: bool) {
    REMOVE_NOTIFICATIONS_FROM_WINDOWS.store(enabled, Ordering::Relaxed);
}

/// Returns whether intercepted toasts should be auto-removed from the
/// Windows Action Center.
pub fn remove_notifications_from_windows() -> bool {
    REMOVE_NOTIFICATIONS_FROM_WINDOWS.load(Ordering::Relaxed)
}

static INTERCEPTED_CACHE: OnceLock<Mutex<Vec<SystemNotification>>> = OnceLock::new();
static DISMISSED_IDS: OnceLock<Mutex<BoundedIdSet>> = OnceLock::new();
/// IDs we intentionally removed from Action Center ourselves while keeping
/// the toast in the pill (auto-remove opt-in). `Removed` change events and
/// snapshot reconciliation must not purge these cache entries.
static SELF_REMOVED_IDS: OnceLock<Mutex<BoundedIdSet>> = OnceLock::new();
/// Bounded notification ID -> AUMID history, kept separate from the active
/// cache so reconciled-away toasts remain activatable.
static ACTIVATION_HISTORY: OnceLock<Mutex<BoundedAumidHistory>> = OnceLock::new();

fn intercepted_cache() -> &'static Mutex<Vec<SystemNotification>> {
    INTERCEPTED_CACHE.get_or_init(|| Mutex::new(Vec::new()))
}

fn dismissed_ids() -> &'static Mutex<BoundedIdSet> {
    DISMISSED_IDS.get_or_init(|| Mutex::new(BoundedIdSet::new(MAX_TRACKED_NOTIFICATION_IDS)))
}

fn self_removed_ids() -> &'static Mutex<BoundedIdSet> {
    SELF_REMOVED_IDS.get_or_init(|| Mutex::new(BoundedIdSet::new(MAX_TRACKED_NOTIFICATION_IDS)))
}

fn activation_history() -> &'static Mutex<BoundedAumidHistory> {
    ACTIVATION_HISTORY
        .get_or_init(|| Mutex::new(BoundedAumidHistory::new(MAX_TRACKED_NOTIFICATION_IDS)))
}

/// Remembers that we intentionally removed `id` from Action Center ourselves
/// while keeping the toast in the pill (auto-remove opt-in).
pub fn mark_self_removed_from_windows(id: u32) {
    self_removed_ids()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(id);
}

/// Returns whether `id` was intentionally removed from Action Center by us.
pub fn was_self_removed_from_windows(id: u32) -> bool {
    self_removed_ids()
        .lock()
        .map(|ids| ids.contains(&id))
        .unwrap_or(false)
}

/// Returns the AUMID recorded for `id`, even after its active cache entry was
/// reconciled away, so activation keeps working for toasts Windows expired.
pub fn get_activation_aumid(id: u32) -> Option<String> {
    activation_history()
        .lock()
        .ok()
        .and_then(|history| history.get(&id).cloned())
}

/// Purges cached notifications that are absent from the active Windows
/// snapshot, except entries we intentionally removed from Action Center while
/// keeping them in the pill (auto-remove opt-in). Purged IDs are marked
/// dismissed so a late icon enrichment cannot resurrect them.
///
/// Returns the purged IDs so callers can notify the frontend.
pub fn reconcile_cache_with_snapshot(active_ids: &HashSet<u32>) -> Vec<u32> {
    let self_removed = self_removed_ids()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut purged = Vec::new();
    {
        let mut cache = intercepted_cache()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache.retain(|n| {
            let keep = active_ids.contains(&n.id) || self_removed.contains(&n.id);
            if !keep {
                purged.push(n.id);
            }
            keep
        });
    }
    drop(self_removed);
    for id in &purged {
        // Also re-purges the cache, so an icon enrichment that slipped in
        // after the retain above is removed as well.
        mark_notification_dismissed(*id);
    }
    purged
}

pub fn record_intercepted_notification(notif: SystemNotification) -> bool {
    // Both writers hold these locks in the same order and keep the dismissed
    // guard until the cache write finishes. A late icon therefore cannot
    // interleave between the dismissal check and the cache insertion.
    let dismissed = dismissed_ids()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if dismissed.contains(&notif.id) {
        return false;
    }
    // Activation history is recorded before the cache write (lock order:
    // dismissed -> activation -> cache) so a toast that reconciliation later
    // purges remains activatable from the UI.
    if let Some(aumid) = notif.aumid.clone() {
        if !aumid.is_empty() {
            activation_history()
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .insert(notif.id, aumid);
        }
    }
    let mut cache = intercepted_cache()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|n| n.id != notif.id);
    cache.insert(0, notif);
    if cache.len() > 25 {
        cache.truncate(25);
    }
    true
}

pub fn mark_notification_dismissed(id: u32) {
    let mut dismissed = dismissed_ids()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    dismissed.insert(id);
    let mut cache = intercepted_cache()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.retain(|n| n.id != id);
}

pub fn is_notification_dismissed(id: u32) -> bool {
    dismissed_ids()
        .lock()
        .map(|d| d.contains(&id))
        .unwrap_or(false)
}

pub fn get_cached_notifications() -> Vec<SystemNotification> {
    let mut notifications = intercepted_cache()
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    #[cfg(target_os = "windows")]
    for notification in &mut notifications {
        if notification.icon.is_none() {
            notification.icon =
                super::icons::cached_icon(notification.aumid.as_deref(), &notification.app_name);
        }
    }
    notifications
}

#[cfg(target_os = "windows")]
const MAX_ICON_ENRICH_WORKERS: usize = 2;

#[cfg(target_os = "windows")]
struct IconEnrichJob {
    app_handle: tauri::AppHandle,
    notification: SystemNotification,
}

#[cfg(target_os = "windows")]
static ICON_ENRICH_ACTIVE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

#[cfg(target_os = "windows")]
static ICON_ENRICH_QUEUE: std::sync::OnceLock<Mutex<VecDeque<IconEnrichJob>>> =
    std::sync::OnceLock::new();

#[cfg(target_os = "windows")]
fn icon_enrich_queue() -> &'static Mutex<VecDeque<IconEnrichJob>> {
    ICON_ENRICH_QUEUE.get_or_init(|| Mutex::new(VecDeque::new()))
}

#[cfg(target_os = "windows")]
pub(super) fn schedule_icon_enrichment(
    app_handle: &tauri::AppHandle,
    notification: SystemNotification,
) {
    use tauri::Emitter;

    if notification.icon.is_some()
        || !super::icons::should_resolve(notification.aumid.as_deref(), &notification.app_name)
    {
        return;
    }

    {
        let mut queue = icon_enrich_queue()
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        if queue.len() >= 32 {
            return;
        }
        queue.push_back(IconEnrichJob {
            app_handle: app_handle.clone(),
            notification,
        });
    }

    let prev = ICON_ENRICH_ACTIVE.fetch_add(1, Ordering::AcqRel);
    if prev >= MAX_ICON_ENRICH_WORKERS {
        ICON_ENRICH_ACTIVE.fetch_sub(1, Ordering::AcqRel);
        return;
    }

    if let Err(err) = std::thread::Builder::new()
        .name("obsidian-icon-enrich".to_string())
        .spawn(move || {
            loop {
                let job = icon_enrich_queue()
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .pop_front();
                let Some(job) = job else {
                    break;
                };
                let icon = super::icons::resolve_icon(
                    job.notification.aumid.clone(),
                    job.notification.app_name.clone(),
                );
                let Some(icon) = icon else {
                    continue;
                };
                let mut enriched = job.notification;
                enriched.icon = Some(icon);
                if record_intercepted_notification(enriched.clone()) {
                    let _ = job.app_handle.emit("notification-icon", &enriched);
                }
            }
            ICON_ENRICH_ACTIVE.fetch_sub(1, Ordering::AcqRel);
        })
    {
        ICON_ENRICH_ACTIVE.fetch_sub(1, Ordering::AcqRel);
        log::warn!("Failed to spawn icon enrichment worker: {err}");
    }
}

#[cfg(target_os = "windows")]
pub fn poll_notification_access() -> Result<UserNotificationListenerAccessStatus, String> {
    let listener = UserNotificationListener::Current()
        .map_err(|e| format!("Failed to get notification listener: {}", e))?;
    let result = listener
        .RequestAccessAsync()
        .map_err(|e| format!("Failed to request notification access: {}", e))?
        .get()
        .map_err(|e| format!("Failed to get notification access result: {}", e))?;

    NOTIFICATION_ACCESS_GRANTED.store(
        result == UserNotificationListenerAccessStatus::Allowed,
        Ordering::Relaxed,
    );
    Ok(result)
}

#[cfg(not(target_os = "windows"))]
pub fn poll_notification_access() -> Result<(), String> {
    Err("Notifications not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
pub fn poll_notifications_list(
    listener: &UserNotificationListener,
) -> Result<Vec<UserNotification>, String> {
    let notifs = listener
        .GetNotificationsAsync(windows::UI::Notifications::NotificationKinds::Toast)
        .map_err(|e| format!("Failed to get notifications: {}", e))?
        .get()
        .map_err(|e| format!("Failed to get notifications result: {}", e))?;

    let mut result = Vec::new();
    let count = notifs.Size().unwrap_or(0);
    for i in 0..count {
        if let Ok(n) = notifs.GetAt(i) {
            result.push(n);
        }
    }
    Ok(result)
}

#[cfg(not(target_os = "windows"))]
pub fn poll_notifications_list(_listener: &()) -> Result<Vec<()>, String> {
    Err("Notifications not supported on this platform".to_string())
}

#[cfg(target_os = "windows")]
pub fn subscribe_notification_changed(
    listener: &UserNotificationListener,
    app_handle: &tauri::AppHandle,
) -> bool {
    const E_ELEMENT_NOT_FOUND: i32 = 0x80070490u32 as i32;
    let handle_for_event = app_handle.clone();
    let handler = TypedEventHandler::new(
        move |_listener: &Option<UserNotificationListener>,
              _args: &Option<UserNotificationChangedEventArgs>| {
            use tauri::Emitter;
            if let Some(args) = _args {
                if let Ok(UserNotificationChangedKind::Added) = args.ChangeKind() {
                    if let Ok(notif_id) = args.UserNotificationId() {
                        if notif_id == 0 || is_notification_dismissed(notif_id) {
                            return Ok(());
                        }
                        if let Ok(listener) = UserNotificationListener::Current() {
                            if let Ok(notifications) = poll_notifications_list(&listener) {
                                if let Some(notif) = notifications
                                    .iter()
                                    .find(|n| n.Id().unwrap_or(0) == notif_id)
                                {
                                    if let Some(sn) = extract_notification(notif, 0) {
                                        record_intercepted_notification(sn.clone());
                                        let _ = handle_for_event.emit("notification-added", &sn);
                                        schedule_icon_enrichment(&handle_for_event, sn);
                                        if remove_notifications_from_windows() {
                                            mark_self_removed_from_windows(notif_id);
                                            if let Err(err) = listener.RemoveNotification(notif_id)
                                            {
                                                let _ = was_self_removed_from_windows(notif_id);
                                                log::debug!(
                                                    "Failed to auto-remove notification {notif_id}: {err}"
                                                );
                                            }
                                        }
                                        return Ok(());
                                    }
                                }
                            }
                        }
                    }
                }
                if let Ok(UserNotificationChangedKind::Removed) = args.ChangeKind() {
                    if let Ok(notif_id) = args.UserNotificationId() {
                        if was_self_removed_from_windows(notif_id) {
                            return Ok(());
                        }
                        mark_notification_dismissed(notif_id);
                        let _ = handle_for_event.emit("notification-changed", ());
                        return Ok(());
                    }
                }
            }
            let _ = handle_for_event.emit("notification-changed", ());
            Ok(())
        },
    );

    match listener.NotificationChanged(&handler) {
        Ok(_) => {
            log::info!("Successfully subscribed to NotificationChanged");
            true
        }
        Err(e) => {
            let code = e.code().0;
            if code == E_ELEMENT_NOT_FOUND {
                log::warn!(
                    "NotificationChanged not available on this system; starting real-time 500ms Rust watcher"
                );
            } else {
                log::error!("Failed to subscribe to NotificationChanged: {:?}", e);
            }
            false
        }
    }
}

#[cfg(target_os = "windows")]
fn spawn_notification_polling_watcher(app_handle: tauri::AppHandle) {
    std::thread::spawn(move || {
        use tauri::Emitter;
        crate::services::com::ensure_com_initialized();

        let listener = match UserNotificationListener::Current() {
            Ok(l) => l,
            Err(e) => {
                log::error!("Watcher failed to get UserNotificationListener: {:?}", e);
                return;
            }
        };

        let mut seen_ids: BoundedIdSet = BoundedIdSet::new(MAX_TRACKED_NOTIFICATION_IDS);

        if let Ok(initial) = poll_notifications_list(&listener) {
            for notif in initial.iter().rev().take(15) {
                if let Ok(id) = notif.Id() {
                    seen_ids.insert(id);
                }
                if let Some(sn) = extract_notification(notif, 0) {
                    schedule_icon_enrichment(&app_handle, sn.clone());
                    record_intercepted_notification(sn);
                }
            }
        }

        loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            if !NOTIFICATION_ACCESS_GRANTED.load(Ordering::Relaxed) {
                continue;
            }

            if let Ok(current_list) = poll_notifications_list(&listener) {
                for notif in &current_list {
                    let id = notif.Id().unwrap_or(0);
                    if id == 0 || is_notification_dismissed(id) {
                        continue;
                    }
                    if seen_ids.insert(id) {
                        if let Some(sn) = extract_notification(notif, 0) {
                            record_intercepted_notification(sn.clone());
                            let _ = app_handle.emit("notification-added", &sn);
                            schedule_icon_enrichment(&app_handle, sn);
                            if remove_notifications_from_windows() {
                                mark_self_removed_from_windows(id);
                                if listener.RemoveNotification(id).is_err() {
                                    let _ = was_self_removed_from_windows(id);
                                }
                            }
                        }
                    }
                }

                let active_ids: HashSet<u32> = current_list
                    .iter()
                    .map(|n| n.Id().unwrap_or(0))
                    .filter(|id| *id > 0)
                    .collect();
                let purged = reconcile_cache_with_snapshot(&active_ids);
                if !purged.is_empty() {
                    let _ = app_handle.emit("notification-changed", ());
                }
            }
        }
    });
}

#[cfg(target_os = "windows")]
pub fn extract_notification(notif: &UserNotification, idx: usize) -> Option<SystemNotification> {
    let id = match notif.Id() {
        Ok(id) if id > 0 => id,
        _ => return None,
    };
    let aumid = notif
        .AppInfo()
        .ok()
        .and_then(|app_info| app_info.AppUserModelId().ok())
        .map(|h| h.to_string())
        .filter(|s| !s.is_empty());

    let app_name = notif
        .AppInfo()
        .ok()
        .and_then(|app_info| app_info.DisplayInfo().ok())
        .and_then(|display_info| display_info.DisplayName().ok())
        .map(|h| h.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if let Some(ref a) = aumid {
                let lower = a.to_lowercase();
                if lower.contains("discord") {
                    return "Discord".to_string();
                } else if lower.contains("whatsapp") {
                    return "WhatsApp".to_string();
                } else if lower.contains("spotify") {
                    return "Spotify".to_string();
                } else if lower.contains("antigravity") {
                    return "Antigravity".to_string();
                }
            }
            "Windows App".to_string()
        });

    let icon = super::icons::cached_icon(aumid.as_deref(), &app_name);
    let notification = notif.Notification().ok()?;
    let visual = notification.Visual().ok()?;

    let mut title = String::new();
    let mut body = String::new();

    if let Ok(bindings) = visual.Bindings() {
        if let Ok(count) = bindings.Size() {
            for i in 0..count {
                if let Ok(binding) = bindings.GetAt(i) {
                    if let Ok(elements) = binding.GetTextElements() {
                        if let Ok(elem_count) = elements.Size() {
                            for j in 0..elem_count {
                                if let Ok(elem) = elements.GetAt(j) {
                                    if let Ok(text) = elem.Text() {
                                        let text_str = text.to_string();
                                        if title.is_empty() {
                                            title = text_str;
                                        } else if body.is_empty() {
                                            body = text_str;
                                        } else {
                                            body.push('\n');
                                            body.push_str(&text_str);
                                        }
                                    }
                                }
                            }
                        }
                    }
                    break;
                }
            }
        }
    }

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let timestamp = notif
        .CreationTime()
        .ok()
        .and_then(|dt| {
            let ticks: i64 = dt.UniversalTime;
            const EPOCH_OFFSET_100NS: i64 = 11_644_473_600 * 10_000_000;
            ticks
                .checked_sub(EPOCH_OFFSET_100NS)
                .map(|d| (d / 10_000) as u64)
        })
        .filter(|&t| t > 0 && t < now + 86_400_000)
        .unwrap_or_else(|| now.saturating_sub(idx as u64 * 60_000));

    if title.is_empty() && body.is_empty() {
        return None;
    }

    Some(SystemNotification {
        id,
        app_name,
        title,
        body,
        timestamp,
        aumid,
        icon,
    })
}

#[cfg(target_os = "windows")]
static LISTENER_SUBSCRIBED: AtomicBool = AtomicBool::new(false);

pub fn setup_notifications(app: &tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    {
        if LISTENER_SUBSCRIBED.load(Ordering::Acquire) {
            return;
        }
        match UserNotificationListener::Current() {
            Ok(listener) => match poll_notification_access() {
                Ok(UserNotificationListenerAccessStatus::Allowed) => {
                    NOTIFICATION_ACCESS_GRANTED.store(true, Ordering::Relaxed);
                    if !LISTENER_SUBSCRIBED.swap(true, Ordering::AcqRel)
                        && !subscribe_notification_changed(&listener, app)
                    {
                        spawn_notification_polling_watcher(app.clone());
                    }
                }
                Ok(status) => {
                    log::warn!("Notification access not granted: {:?}", status);
                }
                Err(e) => {
                    log::error!("Failed to check notification access: {}", e);
                }
            },
            Err(e) => {
                log::error!("Failed to get UserNotificationListener: {:?}", e);
            }
        }
    }
    let _ = app;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bounded_id_set_evicts_oldest_beyond_capacity() {
        let mut set = BoundedIdSet::new(4);
        for id in 0..4 {
            assert!(set.insert(id), "first insert of {id} must succeed");
        }
        assert_eq!(set.len(), 4);
        // Re-inserting an existing ID is a no-op.
        assert!(!set.insert(2));
        assert_eq!(set.len(), 4);

        // Exceeding capacity evicts the oldest ID (FIFO).
        assert!(set.insert(4));
        assert_eq!(set.len(), 4);
        assert!(!set.contains(&0), "oldest ID must have been evicted");
        assert!(set.contains(&1));
        assert!(set.contains(&4));

        assert!(set.insert(5));
        assert!(!set.contains(&1), "next-oldest ID must have been evicted");
        assert!(set.contains(&2));
        assert!(set.contains(&5));
    }

    #[test]
    fn test_bounded_id_set_capacity_one() {
        let mut set = BoundedIdSet::new(1);
        assert!(set.insert(10));
        assert!(set.insert(20));
        assert_eq!(set.len(), 1);
        assert!(!set.contains(&10));
        assert!(set.contains(&20));
    }

    #[test]
    fn test_late_icon_enrichment_cannot_resurrect_dismissed_notification() {
        let make_notification = |id| SystemNotification {
            id,
            app_name: "Discord".to_string(),
            title: "Title".to_string(),
            body: "Body".to_string(),
            timestamp: 1,
            aumid: Some("Discord".to_string()),
            icon: Some("data:image/png;base64,iVBORw0KGgo=".to_string()),
        };

        let dismissed_id = u32::MAX - 7;
        mark_notification_dismissed(dismissed_id);
        assert!(!record_intercepted_notification(make_notification(
            dismissed_id
        )));
        assert!(!get_cached_notifications()
            .iter()
            .any(|notification| notification.id == dismissed_id));

        let removed_id = dismissed_id - 1;
        assert!(record_intercepted_notification(make_notification(
            removed_id
        )));
        mark_notification_dismissed(removed_id);
        assert!(!get_cached_notifications()
            .iter()
            .any(|notification| notification.id == removed_id));
    }

    #[test]
    fn test_remove_notifications_runtime_flag_sync() {
        // Default is false; sync flips it both ways.
        sync_remove_notifications_from_windows(false);
        assert!(!remove_notifications_from_windows());
        sync_remove_notifications_from_windows(true);
        assert!(remove_notifications_from_windows());
        sync_remove_notifications_from_windows(false);
        assert!(!remove_notifications_from_windows());
    }
}
