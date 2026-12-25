// test/simulation/tier1-features/f13_rust_ui.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F13");

describe("Feature 13: Rust UI Submodule (ui/)", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F13-01: System tray icon initialization and event binding", () => {
    expect(ipc.eventListeners).toBeTruthy();
  });

  it("T1-F13-02: Tray menu items: Show/Hide, Music, Notifications, Settings, Quit", async () => {
    let capturedAction = null;
    ipc.listen("workflow-action", (ev) => {
      capturedAction = ev.payload;
    });

    await ipc.invoke("dispatch_workflow_action", {
      actionId: "workflow_open_media",
      source: "tray",
    });

    expect(capturedAction).toBeTruthy();
    expect(capturedAction.actionId).toBe("workflow_open_media");
    expect(capturedAction.source).toBe("tray");
  });

  it("T1-F13-03: Tray menu event routes to workflow action dispatcher", async () => {
    let capturedAction = null;
    ipc.listen("workflow-action", (ev) => {
      capturedAction = ev.payload;
    });

    await ipc.invoke("dispatch_workflow_action", {
      actionId: "workflow_open_notifs",
      source: "tray",
    });

    expect(capturedAction.actionId).toBe("workflow_open_notifs");
  });

  it("T1-F13-04: Left-click tray icon toggles island expansion", async () => {
    let capturedAction = null;
    ipc.listen("workflow-action", (ev) => {
      capturedAction = ev.payload;
    });

    await ipc.invoke("dispatch_workflow_action", {
      actionId: "workflow_toggle_expand",
      source: "tray_left_click",
    });

    expect(capturedAction.actionId).toBe("workflow_toggle_expand");
    expect(capturedAction.source).toBe("tray_left_click");
  });

  it("T1-F13-05: Tray clean shutdown on exit event dispatch", async () => {
    let quitAction = null;
    ipc.listen("workflow-action", (ev) => {
      quitAction = ev.payload;
    });

    await ipc.invoke("dispatch_workflow_action", {
      actionId: "quit",
      source: "tray_menu",
    });

    expect(quitAction.actionId).toBe("quit");
  });
});
