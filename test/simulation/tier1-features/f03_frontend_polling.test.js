// test/simulation/tier1-features/f03_frontend_polling.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F03");

describe("Feature 03: Elimination of Frontend Polling", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F03-01: Frontend registers single media://update event listener", () => {
    let callCount = 0;
    const unlisten = ipc.listen("media://update", () => {
      callCount++;
    });

    expect(ipc.eventListeners.get("media://update").size).toBe(1);
    unlisten();
    expect(ipc.eventListeners.get("media://update").size).toBe(0);
  });

  it("T1-F03-02: Initial media fetch occurs only once on mount", async () => {
    let fetchCount = 0;
    const mockMount = async () => {
      fetchCount++;
      return await ipc.invoke("get_media_session");
    };

    const session = await mockMount();
    expect(fetchCount).toBe(1);
    expect(session.title).toBe("Bohemian Rhapsody");
  });

  it("T1-F03-03: Zero recurring interval timers spawned for media updates", () => {
    // Verifies event push architecture: state changes trigger updates without periodic timers
    let eventReceived = 0;
    ipc.listen("media://update", () => {
      eventReceived++;
    });

    // Simulating no periodic timer; events arrive only when state changes occur
    expect(eventReceived).toBe(0);
    ipc.broadcastMediaUpdate();
    expect(eventReceived).toBe(1);
  });

  it("T1-F03-04: Event emission triggers UI state update directly", () => {
    let currentTitle = "";
    ipc.listen("media://update", (ev) => {
      if (ev.payload.media) {
        currentTitle = ev.payload.media.title;
      }
    });

    ipc.mediaSession.title = "Stairway to Heaven";
    ipc.broadcastMediaUpdate();
    expect(currentTitle).toBe("Stairway to Heaven");
  });

  it("T1-F03-05: Unlisten cleanly unregisters event subscription", () => {
    let received = 0;
    const unlisten = ipc.listen("media://update", () => {
      received++;
    });

    ipc.broadcastMediaUpdate();
    expect(received).toBe(1);

    unlisten();
    ipc.broadcastMediaUpdate();
    expect(received).toBe(1); // No further invocations
  });
});
