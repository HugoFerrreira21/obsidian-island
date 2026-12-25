// test/simulation/tier4-scenarios/scenario_cold_boot_to_playback.test.js
import { describe, it, expect, beforeEach, setTestScope } from "../framework/test-engine.js";
import { IpcSimulator } from "../framework/ipc-simulator.js";
import { getPillTargetStyle } from "../framework/geometry-oracle.js";
import { formatTime } from "../framework/time-oracle.js";
import { HTCLIENT } from "../framework/hittest-oracle.js";

setTestScope("tier4", "Scenario-ColdBoot");

describe("Tier 4 Scenario: Cold Boot to Media Playback Journey", () => {
  let ipc;

  beforeEach(() => {
    ipc = new IpcSimulator();
  });

  it("T4-SCN-01: Cold boot with existing BOM settings -> idle collapsed mascot -> media starts -> expands to music controls", async () => {
    // 1. Cold Boot: Load settings with UTF-8 BOM
    const custom = { appearance: { mode: "notch", opacity: 92, accent_color: "#EB0028" } };
    ipc.settingsStorage.saveSettings("settings.json", custom, true);
    const settings = await ipc.invoke("load_settings");
    expect(settings.appearance.opacity).toBe(92);

    // 2. Initial state: idle without active media
    let targetStyle = getPillTargetStyle("idle", { hasMedia: false });
    expect(targetStyle.width).toBe(140);
    await ipc.invoke("set_hit_test_shape", {
      shape: { width: targetStyle.width, height: targetStyle.height, border_radius: targetStyle.borderRadius, top_offset: 0 },
    });
    expect(ipc.hitTestOracle.evaluateClientPoint(70, 17)).toBe(HTCLIENT);

    // 3. Spotify starts playback -> media://update emitted
    let receivedMedia = null;
    ipc.listen("media://update", (ev) => { receivedMedia = ev.payload; });

    ipc.mediaSession = {
      title: "Starman",
      artist: "David Bowie",
      album: "The Rise and Fall of Ziggy Stardust",
      album_art: "data:image/png;base64,starman",
      accent_color: [235, 0, 40],
      isPlaying: true,
      positionMs: 12000,
      durationMs: 256000,
      canSeek: true,
      repeatMode: "none",
      isShuffle: false,
    };
    ipc.broadcastMediaUpdate();

    expect(receivedMedia).toBeTruthy();
    expect(receivedMedia.media.title).toBe("Starman");

    // 4. Collapsed pill smoothly widens to accommodate waveform indicator (+32px)
    targetStyle = getPillTargetStyle("idle", { hasMedia: true });
    expect(targetStyle.width).toBe(172);

    // 5. User clicks island to expand -> expanded music controls displayed
    targetStyle = getPillTargetStyle("expanded");
    expect(targetStyle.width).toBe(388);
    expect(targetStyle.height).toBe(236);

    const formattedProgress = formatTime(ipc.mediaSession.positionMs);
    const formattedDuration = formatTime(ipc.mediaSession.durationMs);
    expect(formattedProgress).toBe("0:12");
    expect(formattedDuration).toBe("4:16");
  });

  it("T4-SCN-02: Natural track completion auto-advances to next track with new cached album art", async () => {
    // 1. Seek to end of track
    await ipc.invoke("seek_media", { positionMs: ipc.mediaSession.durationMs });

    // 2. Track ends, advance to next track
    await ipc.invoke("media_next");
    expect(ipc.mediaSession.positionMs).toBe(0);
    expect(ipc.mediaSession.title).toBe("Next Track");

    // 3. Extract and cache album art
    const art = await ipc.invoke("extract_accent_color", {
      title: ipc.mediaSession.title,
      artist: ipc.mediaSession.artist,
      thumbnail: "data:image/png;base64,nextArt",
    });
    expect(art).toBeTruthy();
    expect(ipc.mediaCache.has("Next Track::Next Artist")).toBe(true);
  });
});
