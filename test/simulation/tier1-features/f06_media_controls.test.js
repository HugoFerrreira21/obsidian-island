// test/simulation/tier1-features/f06_media_controls.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";

setTestScope("tier1", "F06");

describe("Feature 06: Media Transport Controls", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T1-F06-01: media_play_pause toggles play state", async () => {
    expect(ipc.mediaSession.isPlaying).toBe(true);
    await ipc.invoke("media_play_pause");
    expect(ipc.mediaSession.isPlaying).toBe(false);
    await ipc.invoke("media_play_pause");
    expect(ipc.mediaSession.isPlaying).toBe(true);
  });

  it("T1-F06-02: media_next advances track and resets position", async () => {
    ipc.mediaSession.positionMs = 150000;
    await ipc.invoke("media_next");
    expect(ipc.mediaSession.positionMs).toBe(0);
    expect(ipc.mediaSession.title).toBe("Next Track");
  });

  it("T1-F06-03: media_previous resets position to 0", async () => {
    ipc.mediaSession.positionMs = 150000;
    await ipc.invoke("media_previous");
    expect(ipc.mediaSession.positionMs).toBe(0);
  });

  it("T1-F06-04: seek_media updates current position in ms", async () => {
    await ipc.invoke("seek_media", { positionMs: 215000 });
    expect(ipc.mediaSession.positionMs).toBe(215000);
  });

  it("T1-F06-05: media_toggle_repeat cycles through none -> track -> list", async () => {
    expect(ipc.mediaSession.repeatMode).toBe("none");
    await ipc.invoke("media_toggle_repeat");
    expect(ipc.mediaSession.repeatMode).toBe("track");
    await ipc.invoke("media_toggle_repeat");
    expect(ipc.mediaSession.repeatMode).toBe("list");
    await ipc.invoke("media_toggle_repeat");
    expect(ipc.mediaSession.repeatMode).toBe("none");
  });
});
