// test/simulation/tier1-features/f12_rust_services.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F12");

describe("Feature 12: Rust Services Submodule (services/)", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F12-01: Services module exports media session manager", async () => {
    const session = await ipc.invoke("get_media_session");
    expect(session.title).toBe("Bohemian Rhapsody");
  });

  it("T1-F12-02: Services module exports audio endpoint volume manager", async () => {
    await ipc.invoke("set_system_volume", { level: 85 });
    const vol = await ipc.invoke("get_system_volume");
    expect(vol).toBe(85);

    const isMuted = await ipc.invoke("toggle_mute");
    expect(isMuted).toBe(true);
  });

  it("T1-F12-03: Services module exports toast notification listener", async () => {
    const notifs = await ipc.invoke("get_notifications");
    expect(Array.isArray(notifs)).toBe(true);
    expect(notifs.length).toBe(2);

    await ipc.invoke("dismiss_notification", { id: 101 });
    const remaining = await ipc.invoke("get_notifications");
    expect(remaining.length).toBe(1);
    expect(remaining[0].id).toBe(102);
  });

  it("T1-F12-04: Services module exports system metrics and autostart", async () => {
    const initialAutostart = await ipc.invoke("check_autostart_enabled");
    expect(initialAutostart).toBe(true);

    await ipc.invoke("set_autostart_enabled", { enabled: false });
    const updated = await ipc.invoke("check_autostart_enabled");
    expect(updated).toBe(false);
  });

  it("T1-F12-05: Services operate concurrently without cross-deadlocks", async () => {
    const promises = [
      ipc.invoke("get_media_session"),
      ipc.invoke("get_notifications"),
      ipc.invoke("get_system_volume"),
      ipc.invoke("check_autostart_enabled"),
    ];
    const results = await Promise.all(promises);
    expect(results.length).toBe(4);
    expect(results[0].title).toBe("Bohemian Rhapsody");
  });
});
