import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { usePetStore } from "../../src/hooks/usePetStore";
import { DEFAULT_PET_STORE } from "../../src/types/pet";
import {
  addInventoryItem,
  describeItemInteraction,
  discardInventoryItem,
  pickExpeditionItem,
} from "../../src/lib/pet/inventory";

describe("Sakura Inventory, Refuge & Per-Pet Room Preservation", () => {
  beforeEach(() => {
    localStorage.clear();
    const invoke = (window as unknown as { __TAURI__?: { core?: { invoke?: { mockImplementation: (fn: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) => void } } } }).__TAURI__?.core?.invoke;
    if (invoke) {
      let persisted = structuredClone(DEFAULT_PET_STORE);
      invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "load_pet_store") return persisted;
        if (cmd === "save_pet_store" && args?.store) {
          persisted = structuredClone(args.store as typeof DEFAULT_PET_STORE);
          return persisted;
        }
        return null;
      });
    }
  });

  it("picks species-themed expedition items only for explorer species", () => {
    const dogLoot = pickExpeditionItem("dog", () => 0, 1234);
    expect(dogLoot).not.toBeNull();
    expect(dogLoot!.name).toBe("Os Doré");
    expect(dogLoot!.species_origin).toBe("dog");

    const catLoot = pickExpeditionItem("cat", () => 0, 1235);
    expect(catLoot).not.toBeNull();
    expect(catLoot!.name).toBe("Petite Souris");

    // Homebody species do not leave the screen on expeditions
    expect(pickExpeditionItem("rabbit", () => 0, 1236)).toBeNull();
    expect(pickExpeditionItem("axolotl", () => 0, 1237)).toBeNull();

    // Inventory add & permanent discard
    const added = addInventoryItem([], dogLoot!);
    expect(added).toHaveLength(1);
    expect(describeItemInteraction("Rex", "dog", dogLoot!)).toContain("Os Doré");
    expect(discardInventoryItem(added, dogLoot!.id)).toHaveLength(0);
  });

  it("preserves each pet's custom room in the Refuge when switching or retiring anytime", async () => {
    const { result } = renderHook(() => usePetStore());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    expect(result.current.needsOnboarding).toBe(true);

    // Adopt first pet (Cat) and customize its room
    let catId = "";
    await act(async () => {
      const cat = await result.current.adoptPet({
        name: "Mochi",
        species: "cat",
        gender: "female",
      });
      catId = cat.id;
    });
    expect(result.current.activePet?.name).toBe("Mochi");

    await act(async () => {
      await result.current.updateActivePetRoom("wall", "pastel_mint");
      await result.current.updateActivePetRoom("bed", "wicker_basket");
    });
    expect(result.current.activePet?.room.wall).toBe("pastel_mint");

    // Adopt second pet (Dragon): Mochi automatically moves to the Refuge intact!
    let dragonId = "";
    await act(async () => {
      const dragon = await result.current.adoptPet({
        name: "Ignis",
        species: "dragon",
        gender: "male",
      });
      dragonId = dragon.id;
    });

    expect(result.current.activePet?.id).toBe(dragonId);
    expect(result.current.refugePets).toHaveLength(1);
    expect(result.current.refugePets[0].id).toBe(catId);
    expect(result.current.refugePets[0].room.wall).toBe("pastel_mint");

    // Customize Dragon's own room differently
    await act(async () => {
      await result.current.updateActivePetRoom("wall", "cloud_cream");
    });

    // Recall Mochi from Refuge -> Mochi's mint room is restored and Ignis stays in Refuge!
    await act(async () => {
      await result.current.selectPetFromRefuge(catId);
    });
    expect(result.current.activePet?.id).toBe(catId);
    expect(result.current.activePet?.room.wall).toBe("pastel_mint");
    expect(result.current.refugePets[0].id).toBe(dragonId);
    expect(result.current.refugePets[0].room.wall).toBe("cloud_cream");

    // Retiring active pet moves everyone into the Refuge without deleting anyone
    await act(async () => {
      await result.current.sendActivePetToRefuge();
    });
    expect(result.current.activePet).toBeNull();
    expect(result.current.refugePets).toHaveLength(2);
  });

  it("shares inventory across pets and supports discarding items", async () => {
    const { result } = renderHook(() => usePetStore());
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    const initialCount = result.current.store.inventory.length;
    const loot = pickExpeditionItem("dog", () => 0, 5000)!;

    await act(async () => {
      await result.current.adoptPet({ name: "Rex", species: "dog", gender: "male" });
      await result.current.addExpeditionLoot(loot);
    });
    expect(result.current.store.inventory).toHaveLength(initialCount + 1);

    // Switch to Rabbit -> Rabbit still sees the bone in shared inventory!
    await act(async () => {
      await result.current.adoptPet({ name: "Flocon", species: "rabbit", gender: "female" });
    });
    expect(result.current.store.inventory.some((i) => i.id === loot.id)).toBe(true);

    // Discard item permanently
    await act(async () => {
      await result.current.removeInventoryItem(loot.id);
    });
    expect(result.current.store.inventory.some((i) => i.id === loot.id)).toBe(false);
  });
});
