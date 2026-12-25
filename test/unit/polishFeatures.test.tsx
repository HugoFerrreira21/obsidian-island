import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  hexToRgba,
  pickDominantRgbFromRgbaPixels,
} from "../../src/lib/albumAmbilight";
import { normalizeAudioPeak } from "../../src/hooks/useAudioLevel";
import {
  MediaExpanded,
  MediaIndicator,
  computeReactiveBarHeight,
} from "../../src/components/Pill/modules/MediaModule";
import { MascotIsland } from "../../src/components/Pill/MascotIsland";
import { PillCollapsed } from "../../src/components/Pill/PillCollapsed";

describe("Polish Features: Ambilight, Vinyl, WASAPI Equalizer, Cozy Nap & Auto-Peek", () => {
  it("extracts dominant vibrant color from RGBA pixel buffer and converts hex->rgba cleanly", () => {
    // 4 vibrant cyan-blue pixels mixed with dark pixels -> should prioritize cyan-blue instead of near-black
    const pixels = new Uint8ClampedArray([
      12, 12, 16, 255, // near-black ignored when vibrant present
      30, 144, 255, 255, // vibrant blue
      34, 150, 255, 255, // vibrant blue
      250, 250, 250, 255, // near-white ignored
    ]);
    const hex = pickDominantRgbFromRgbaPixels(pixels);
    expect(hex.toLowerCase()).toBe("#2093ff");
    expect(hexToRgba(hex, 0.4)).toBe("rgba(32, 147, 255, 0.4)");

    // Fallback when empty/transparent
    expect(pickDominantRgbFromRgbaPixels(new Uint8ClampedArray([0, 0, 0, 0]))).toBe("#EB0028");
  });

  it("normalizes audio peaks and computes reactive equalizer bar heights", () => {
    expect(normalizeAudioPeak(NaN)).toBe(0);
    expect(normalizeAudioPeak(-0.4)).toBe(0);
    expect(normalizeAudioPeak(0.55)).toBe(0.55);
    expect(normalizeAudioPeak(1.8)).toBe(1);

    const low = computeReactiveBarHeight(1, 0.1);
    const high = computeReactiveBarHeight(1, 0.9);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(14);

    render(<MediaIndicator isPlaying={true} color="#2093FF" audioLevel={0.72} />);
    const ind = screen.getByTestId("media-indicator");
    expect(ind.getAttribute("data-audio-reactive")).toBe("true");
  });

  it("renders spinning Vinyl disc when vinylCover=true and square cover when vinylCover=false", () => {
    const mockMedia = {
      title: "Midnight City",
      artist: "M83",
      album: "Hurry Up",
      appName: "Spotify.exe",
      isPlaying: true,
    };

    const { rerender } = render(
      <MediaExpanded
        media={mockMedia}
        accentColor="#2093FF"
        vinylCover={true}
        onPlayPause={() => {}}
        onNext={() => {}}
        onPrevious={() => {}}
      />
    );

    const vinyl = screen.getByTestId("media-vinyl-disc");
    expect(vinyl.getAttribute("data-spinning")).toBe("running");
    expect(screen.getByTestId("media-ambilight-glow")).toBeTruthy();

    rerender(
      <MediaExpanded
        media={{ ...mockMedia, isPlaying: false }}
        accentColor="#2093FF"
        vinylCover={true}
        onPlayPause={() => {}}
        onNext={() => {}}
        onPrevious={() => {}}
      />
    );
    expect(screen.getByTestId("media-vinyl-disc").getAttribute("data-spinning")).toBe("paused");

    rerender(
      <MediaExpanded
        media={mockMedia}
        accentColor="#2093FF"
        vinylCover={false}
        onPlayPause={() => {}}
        onNext={() => {}}
        onPrevious={() => {}}
      />
    );
    expect(screen.getByTestId("media-square-cover")).toBeTruthy();
  });

  it("renders Mascot cozy sleep eyelids after inactivity and wakes on hover", () => {
    const { rerender } = render(<MascotIsland isHovering={false} isSleeping={true} />);
    const mascot = screen.getByTestId("mascot-island");
    expect(mascot.getAttribute("data-mascot-state")).toBe("sleeping");
    expect(screen.getByTestId("mascot-sleep-z")).toBeTruthy();

    rerender(<MascotIsland isHovering={true} isSleeping={true} />);
    expect(screen.getByTestId("mascot-island").getAttribute("data-mascot-state")).toBe("hover");
    expect(screen.queryByTestId("mascot-sleep-z")).toBeNull();
  });

  it("renders luminous Auto-peek strip in PillCollapsed when retracted", () => {
    const { rerender } = render(
      <PillCollapsed
        time="12:30"
        isHovering={false}
        isPeeking={true}
        showMediaInIdle={false}
        accentColor="#2093FF"
      />
    );
    expect(screen.getByTestId("pill-auto-peek-strip")).toBeTruthy();
    expect(screen.queryByText("12:30")).toBeNull();

    rerender(
      <PillCollapsed
        time="12:30"
        isHovering={false}
        isPeeking={false}
        showMediaInIdle={false}
        accentColor="#2093FF"
      />
    );
    expect(screen.queryByTestId("pill-auto-peek-strip")).toBeNull();
    expect(screen.getByText("12:30")).toBeTruthy();
  });
});
