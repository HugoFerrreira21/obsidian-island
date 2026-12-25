// test/simulation/tier1-features/f01_gsmtc_manager.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F01");

describe("Feature 01: GSMTC Event Manager", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F01-01: Primary session detection and metadata payload structure", async () => {
    const session = await ipc.invoke("get_media_session");
    expect(session).toBeTruthy();
    expect(session.title).toBe("Bohemian Rhapsody");
    expect(session.artist).toBe("Queen");
    expect(session.album).toBe("A Night at the Opera");
    expect(Array.isArray(session.accent_color)).toBe(true);
    expect(session.accent_color.length).toBe(3);
  });

  it("T1-F01-02: Playback state transition from Playing to Paused", async () => {
    let lastEvent = null;
    ipc.listen("media://update", (ev) => {
      lastEvent = ev.payload;
    });

    await ipc.invoke("media_play_pause");
    expect(lastEvent).toBeTruthy();
    expect(lastEvent.playback_info.is_playing).toBe(false);
    expect(lastEvent.playback_info.status).toBe("Paused");
  });

  it("T1-F01-03: Timeline position and duration updates", async () => {
    let lastTimeline = null;
    ipc.listen("media://update", (ev) => {
      lastTimeline = ev.payload.timeline;
    });

    await ipc.invoke("seek_media", { positionMs: 120000 });
    expect(lastTimeline).toBeTruthy();
    expect(lastTimeline.position_ms).toBe(120000);
    expect(lastTimeline.duration_ms).toBe(354000);
  });

  it("T1-F01-04: Track metadata change event emission on track skip", async () => {
    let lastMedia = null;
    ipc.listen("media://update", (ev) => {
      lastMedia = ev.payload.media;
    });

    await ipc.invoke("media_next");
    expect(lastMedia).toBeTruthy();
    expect(lastMedia.title).toBe("Next Track");
    expect(lastMedia.artist).toBe("Next Artist");
  });

  it("T1-F01-05: Session termination emits null payload gracefully", () => {
    let lastPayload = null;
    ipc.listen("media://update", (ev) => {
      lastPayload = ev.payload;
    });

    ipc.mediaSession = null;
    ipc.broadcastMediaUpdate();

    expect(lastPayload).toBeTruthy();
    expect(lastPayload.media).toBeNull();
    expect(lastPayload.timeline).toBeNull();
    expect(lastPayload.playback_info).toBeNull();
  });
});
