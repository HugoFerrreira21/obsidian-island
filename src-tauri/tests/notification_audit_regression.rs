//! Regression tests for the notification audit fixes.
//!
//! Covers the cross-platform cache logic (no Windows COM needed):
//! - snapshot reconciliation purges stale cached toasts but preserves
//!   intentional self-removals (auto-remove opt-in),
//! - purged IDs are marked dismissed so a late icon enrichment cannot
//!   resurrect them,
//! - the bounded activation history survives reconciliation and stays
//!   bounded, keeping reconciled-away toasts activatable,
//! - dismissed notifications cannot be re-recorded.
//!
//! The suite shares process-global caches, so every test uses a distinct ID
//! range and only asserts about its own IDs (the project runs cargo tests
//! with `--test-threads=1`).

use obsidian_island_lib::services::notifications::{
    get_activation_aumid, get_cached_notifications, is_notification_dismissed,
    mark_notification_dismissed, mark_self_removed_from_windows, reconcile_cache_with_snapshot,
    record_intercepted_notification, was_self_removed_from_windows, BoundedAumidHistory,
    SystemNotification,
};
use std::collections::HashSet;

fn make_notification(id: u32, aumid: Option<&str>) -> SystemNotification {
    SystemNotification {
        id,
        app_name: "Discord".to_string(),
        title: format!("Title {id}"),
        body: "Body".to_string(),
        timestamp: 1,
        aumid: aumid.map(str::to_string),
        // Pre-set icons keep the Windows icon cache out of these tests.
        icon: Some("data:image/png;base64,iVBORw0KGgo=".to_string()),
    }
}

fn cached_ids() -> Vec<u32> {
    let mut ids: Vec<u32> = get_cached_notifications().iter().map(|n| n.id).collect();
    ids.sort_unstable();
    ids
}

#[test]
fn reconciliation_purges_stale_entries_and_keeps_snapshot_members() {
    let live = 9_000_001u32;
    let stale = 9_000_002u32;
    assert!(record_intercepted_notification(make_notification(
        live,
        Some("Discord")
    )));
    assert!(record_intercepted_notification(make_notification(
        stale,
        Some("Discord")
    )));

    let active: HashSet<u32> = [live].into_iter().collect();
    let purged = reconcile_cache_with_snapshot(&active);

    assert!(
        purged.contains(&stale),
        "stale entry must be reported purged"
    );
    assert!(
        !purged.contains(&live),
        "snapshot member must not be purged"
    );

    let ids = cached_ids();
    assert!(ids.contains(&live), "snapshot member must stay cached");
    assert!(!ids.contains(&stale), "stale entry must leave the cache");

    // Purged IDs are marked dismissed so a late icon enrichment cannot
    // resurrect them.
    assert!(is_notification_dismissed(stale));
    assert!(!record_intercepted_notification(make_notification(
        stale,
        Some("Discord")
    )));
    assert!(!cached_ids().contains(&stale));
}

#[test]
fn reconciliation_preserves_intentional_self_removals() {
    let kept = 9_100_001u32;
    assert!(record_intercepted_notification(make_notification(
        kept,
        Some("Discord")
    )));
    // Auto-remove opt-in: we removed the toast from Action Center ourselves
    // but keep it in the pill, so reconciliation must not purge it.
    mark_self_removed_from_windows(kept);
    assert!(was_self_removed_from_windows(kept));

    let purged = reconcile_cache_with_snapshot(&HashSet::new());
    assert!(
        !purged.contains(&kept),
        "self-removed entry must not be purged"
    );
    assert!(cached_ids().contains(&kept));
    assert!(!is_notification_dismissed(kept));
}

#[test]
fn activation_history_survives_reconciliation() {
    let id = 9_200_001u32;
    assert!(record_intercepted_notification(make_notification(
        id,
        Some("Discord")
    )));
    assert_eq!(get_activation_aumid(id).as_deref(), Some("Discord"));

    // Reconciled away from the active cache...
    reconcile_cache_with_snapshot(&HashSet::new());
    assert!(!cached_ids().contains(&id));
    // ...but still activatable through the separate history.
    assert_eq!(get_activation_aumid(id).as_deref(), Some("Discord"));

    // Notifications without an AUMID record no activation history.
    let no_aumid = 9_200_002u32;
    assert!(record_intercepted_notification(make_notification(
        no_aumid, None
    )));
    assert_eq!(get_activation_aumid(no_aumid), None);
}

#[test]
fn dismissed_notifications_cannot_be_re_recorded() {
    let id = 9_300_001u32;
    assert!(record_intercepted_notification(make_notification(
        id,
        Some("Discord")
    )));
    mark_notification_dismissed(id);
    assert!(is_notification_dismissed(id));
    assert!(!cached_ids().contains(&id));

    assert!(!record_intercepted_notification(make_notification(
        id,
        Some("Discord")
    )));
    assert!(!cached_ids().contains(&id));
}

#[test]
fn bounded_activation_history_evicts_oldest_beyond_capacity() {
    let mut history = BoundedAumidHistory::new(2);
    history.insert(1, "A".to_string());
    history.insert(2, "B".to_string());
    history.insert(3, "C".to_string());

    assert_eq!(history.get(&1), None, "oldest entry must be evicted");
    assert_eq!(history.get(&2).map(String::as_str), Some("B"));
    assert_eq!(history.get(&3).map(String::as_str), Some("C"));
    assert_eq!(history.len(), 2);

    // Re-inserting an existing ID refreshes the value without evicting.
    history.insert(2, "B2".to_string());
    assert_eq!(history.get(&2).map(String::as_str), Some("B2"));
    assert_eq!(history.get(&3).map(String::as_str), Some("C"));
    assert_eq!(history.len(), 2);
}
