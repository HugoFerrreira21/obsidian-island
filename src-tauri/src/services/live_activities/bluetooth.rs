use super::types::BluetoothActivityPayload;
use tauri::AppHandle;

/// Infers an icon category (`audio`, `controller`, `peripheral`, `generic`) from a Bluetooth device name.
pub fn infer_bluetooth_device_kind(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    if [
        "airpods",
        "buds",
        "headset",
        "headphone",
        "earbud",
        "wh-",
        "wf-",
        "bose",
        "jabra",
        "beats",
        "sony",
        "audio",
        "speaker",
        "jbl",
        "sennheiser",
        "soundcore",
        "arctis",
        "hyperx",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "audio";
    }

    if [
        "xbox",
        "dualsense",
        "dualshock",
        "controller",
        "gamepad",
        "switch pro",
        "joy-con",
        "manette",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "controller";
    }

    if [
        "mouse",
        "mx master",
        "mx anywhere",
        "keyboard",
        "keychron",
        "trackpad",
        "stylus",
        "pen",
        "souris",
        "clavier",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "peripheral";
    }

    "generic"
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use crate::services::com::ensure_com_initialized;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use tauri::Emitter;
    use windows::core::{IInspectable, HSTRING};
    use windows::Devices::Enumeration::{
        DeviceInformation, DeviceInformationKind, DeviceInformationUpdate, DeviceWatcher,
    };
    use windows::Foundation::Collections::IIterable;
    use windows::Foundation::{IPropertyValue, TypedEventHandler};

    const BT_CONNECTED_PROP: &str = "System.Devices.Aep.IsConnected";
    const BT_BATTERY_PROP: &str = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";
    const BT_AQS_FILTER: &str = "(System.Devices.Aep.ProtocolId:=\"{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}\" OR System.Devices.Aep.ProtocolId:=\"{bb7bb05e-5972-42b5-94fc-76eaa7084d49}\")";

    fn extract_bool_prop(
        props: &windows::Foundation::Collections::IMapView<HSTRING, IInspectable>,
        key: &str,
    ) -> Option<bool> {
        let k = HSTRING::from(key);
        let obj = props.Lookup(&k).ok()?;
        let pv: IPropertyValue = windows::core::Interface::cast(&obj).ok()?;
        pv.GetBoolean().ok()
    }

    fn extract_battery_prop(
        props: &windows::Foundation::Collections::IMapView<HSTRING, IInspectable>,
    ) -> Option<u8> {
        let k = HSTRING::from(BT_BATTERY_PROP);
        let obj = props.Lookup(&k).ok()?;
        let pv: IPropertyValue = windows::core::Interface::cast(&obj).ok()?;
        if let Ok(v) = pv.GetUInt8() {
            return (v <= 100).then_some(v);
        }
        if let Ok(v) = pv.GetUInt32() {
            return (v <= 100).then_some(v as u8);
        }
        if let Ok(v) = pv.GetInt32() {
            return (0..=100).contains(&v).then_some(v as u8);
        }
        None
    }

    #[derive(Clone, Default)]
    struct TrackedBtDevice {
        name: String,
        connected: bool,
        battery: Option<u8>,
    }

    static ACTIVE_WATCHER: std::sync::OnceLock<Mutex<Option<DeviceWatcher>>> =
        std::sync::OnceLock::new();

    pub fn start_bluetooth_watcher(app: AppHandle) {
        std::thread::spawn(move || {
            ensure_com_initialized();

            let Ok(requested) = IIterable::<HSTRING>::try_from(vec![
                HSTRING::from(BT_CONNECTED_PROP),
                HSTRING::from(BT_BATTERY_PROP),
            ]) else {
                return;
            };

            let watcher =
                match DeviceInformation::CreateWatcherWithKindAqsFilterAndAdditionalProperties(
                    &HSTRING::from(BT_AQS_FILTER),
                    &requested,
                    DeviceInformationKind::AssociationEndpoint,
                ) {
                    Ok(w) => w,
                    Err(e) => {
                        log::warn!("Bluetooth DeviceWatcher unavailable: {}", e);
                        return;
                    }
                };

            let state_map: Arc<Mutex<HashMap<String, TrackedBtDevice>>> =
                Arc::new(Mutex::new(HashMap::new()));
            let enum_done = Arc::new(AtomicBool::new(false));

            {
                let done_flag = enum_done.clone();
                let _ = watcher.EnumerationCompleted(&TypedEventHandler::<
                    DeviceWatcher,
                    IInspectable,
                >::new(move |_, _| {
                    done_flag.store(true, Ordering::Release);
                    Ok(())
                }));
            }

            {
                let map = state_map.clone();
                let done_flag = enum_done.clone();
                let app_handle = app.clone();
                let _ = watcher.Added(&TypedEventHandler::<DeviceWatcher, DeviceInformation>::new(
                    move |_, info_opt| {
                        let Some(info) = info_opt.as_ref() else {
                            return Ok(());
                        };
                        let id = info.Id().map(|h| h.to_string()).unwrap_or_default();
                        let name = info.Name().map(|h| h.to_string()).unwrap_or_default();
                        if id.is_empty() || name.trim().is_empty() {
                            return Ok(());
                        }
                        let props = match info.Properties() {
                            Ok(p) => p,
                            Err(_) => return Ok(()),
                        };
                        let connected =
                            extract_bool_prop(&props, BT_CONNECTED_PROP).unwrap_or(false);
                        let battery = extract_battery_prop(&props);

                        let mut emit_payload: Option<BluetoothActivityPayload> = None;
                        if let Ok(mut guard) = map.lock() {
                            let prev_connected = guard.get(&id).map(|d| d.connected);
                            guard.insert(
                                id.clone(),
                                TrackedBtDevice {
                                    name: name.clone(),
                                    connected,
                                    battery,
                                },
                            );
                            if done_flag.load(Ordering::Acquire)
                                && connected
                                && prev_connected != Some(true)
                            {
                                emit_payload = Some(BluetoothActivityPayload {
                                    id,
                                    device_kind: infer_bluetooth_device_kind(&name).to_string(),
                                    name,
                                    connected: true,
                                    battery_percent: battery,
                                });
                            }
                        }
                        if let Some(payload) = emit_payload {
                            if crate::services::global_supervisor().is_bluetooth_enabled() {
                                let _ = app_handle.emit("live-bluetooth-changed", payload);
                            }
                        }
                        Ok(())
                    },
                ));
            }

            {
                let map = state_map.clone();
                let done_flag = enum_done.clone();
                let app_handle = app.clone();
                let _ = watcher.Updated(
                    &TypedEventHandler::<DeviceWatcher, DeviceInformationUpdate>::new(
                        move |_, upd_opt| {
                            let Some(upd) = upd_opt.as_ref() else {
                                return Ok(());
                            };
                            let id = upd.Id().map(|h| h.to_string()).unwrap_or_default();
                            let props = match upd.Properties() {
                                Ok(p) => p,
                                Err(_) => return Ok(()),
                            };
                            let next_conn = extract_bool_prop(&props, BT_CONNECTED_PROP);
                            let next_batt = extract_battery_prop(&props);

                            if next_conn.is_none() && next_batt.is_none() {
                                return Ok(());
                            }

                            let mut emit_payload: Option<BluetoothActivityPayload> = None;
                            if let Ok(mut guard) = map.lock() {
                                if let Some(entry) = guard.get_mut(&id) {
                                    let prev_conn = entry.connected;
                                    let prev_batt = entry.battery;
                                    if let Some(c) = next_conn {
                                        entry.connected = c;
                                    }
                                    if next_batt.is_some() {
                                        entry.battery = next_batt;
                                    }
                                    let conn_changed = entry.connected != prev_conn;
                                    let batt_changed =
                                        entry.connected && entry.battery != prev_batt;
                                    if done_flag.load(Ordering::Acquire)
                                        && (conn_changed || batt_changed)
                                    {
                                        emit_payload = Some(BluetoothActivityPayload {
                                            id,
                                            device_kind: infer_bluetooth_device_kind(&entry.name)
                                                .to_string(),
                                            name: entry.name.clone(),
                                            connected: entry.connected,
                                            battery_percent: entry.battery,
                                        });
                                    }
                                }
                            }

                            if let Some(payload) = emit_payload {
                                if crate::services::global_supervisor().is_bluetooth_enabled() {
                                    let _ = app_handle.emit("live-bluetooth-changed", payload);
                                }
                            }
                            Ok(())
                        },
                    ),
                );
            }

            {
                let map = state_map.clone();
                let _ = watcher.Removed(
                    &TypedEventHandler::<DeviceWatcher, DeviceInformationUpdate>::new(
                        move |_, upd_opt| {
                            if let Some(upd) = upd_opt.as_ref() {
                                if let Ok(id) = upd.Id().map(|h| h.to_string()) {
                                    if let Ok(mut guard) = map.lock() {
                                        guard.remove(&id);
                                    }
                                }
                            }
                            Ok(())
                        },
                    ),
                );
            }

            if let Err(e) = watcher.Start() {
                log::error!("Bluetooth DeviceWatcher failed to start: {}", e);
                return;
            }

            if let Ok(mut slot) = ACTIVE_WATCHER.get_or_init(|| Mutex::new(None)).lock() {
                *slot = Some(watcher);
            }
        });
    }
}

pub fn setup_bluetooth_watcher(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        win::start_bluetooth_watcher(app.clone());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(test)]
mod tests {
    use super::infer_bluetooth_device_kind;

    #[test]
    fn test_infer_bluetooth_device_kind() {
        assert_eq!(infer_bluetooth_device_kind("AirPods Pro"), "audio");
        assert_eq!(infer_bluetooth_device_kind("WH-1000XM5"), "audio");
        assert_eq!(
            infer_bluetooth_device_kind("Xbox Wireless Controller"),
            "controller"
        );
        assert_eq!(infer_bluetooth_device_kind("MX Master 3S"), "peripheral");
        assert_eq!(infer_bluetooth_device_kind("Phone BT-99"), "generic");
    }
}
