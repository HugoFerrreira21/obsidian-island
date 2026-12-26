import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PillCollapsed } from "../../src/components/Pill/PillCollapsed";
import { getPillTargetStyle } from "../../src/components/Pill/hooks/useWindowSync";
import { mapGlanceToPupilPixels } from "../../src/components/Pet/SpeciesEyes";

describe("Sakura Pill Dual Navigation, Always-Visible Species Eyes & Dimensions", () => {
  it("keeps animal eyes visible and clickable on the left even while music is playing", () => {
    const onEyesClick = vi.fn();
    render(
      <PillCollapsed
        time="15:42"
        petSpecies="dragon"
        petName="Ignis"
        eyeGlance={{ x: 0.8, y: -0.5 }}
        isPlaying={true}
        showMediaInIdle={true}
        showMediaIndicator={true}
        onEyesClick={onEyesClick}
      />
    );

    // Both the dragon eyes and the media equalizer coexist cleanly!
    const eyesBtn = screen.getByTestId("pill-pet-eyes-btn");
    const mascot = screen.getByTestId("mascot-island");
    expect(mascot.getAttribute("data-species")).toBe("dragon");
    expect(screen.getByTestId("media-indicator")).toBeTruthy();

    fireEvent.click(eyesBtn);
    expect(onEyesClick).toHaveBeenCalledTimes(1);
  });

  it("displays outside indicator and quick recall button when the pet is on the desktop", () => {
    const onRecall = vi.fn();
    render(
      <PillCollapsed
        time="15:42"
        petSpecies="fox"
        isPetOutside={true}
        isPetExploring={true}
        onRecallPet={onRecall}
      />
    );

    expect(screen.getByTestId("mascot-outside-dot")).toBeTruthy();
    const recallBtn = screen.getByTestId("pill-quick-recall-btn");
    fireEvent.click(recallBtn);
    expect(onRecall).toHaveBeenCalledTimes(1);
  });

  it("bounds cursor glance vectors cleanly and computes split/full Sakura dimensions", () => {
    expect(mapGlanceToPupilPixels(5, -5, 2, 1.5)).toEqual({ x: 2, y: -1.5 });
    expect(mapGlanceToPupilPixels(NaN, Infinity, 2, 1.5)).toEqual({ x: 0, y: 0 });

    const split = getPillTargetStyle("expanded", { activeTab: "pet_split" });
    expect(split.width).toBe(544);
    expect(split.height).toBe(244);

    const fullPet = getPillTargetStyle("expanded", { activeTab: "pet_full" });
    expect(fullPet.width).toBe(468);
    expect(fullPet.height).toBe(356);
  });
});
