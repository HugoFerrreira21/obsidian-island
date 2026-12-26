import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  DEFAULT_PET_STORE,
  DEFAULT_ROOM_CONFIG,
  type FoodReaction,
  type InventoryItem,
  type PetGender,
  type PetRecord,
  type PetRoomConfig,
  type PetSpeciesId,
  type RoomZone,
  type SakuraPetStore,
} from "../types/pet";
import { isTauriAvailable, tauriInvoke } from "../lib/tauri";
import { getFoodReactionForSpecies } from "../lib/pet/speciesCatalog";
import { addInventoryItem, discardInventoryItem } from "../lib/pet/inventory";
import { applySoftProgressionUnlocks, type UnlockReward } from "../lib/pet/progression";

const LOCAL_STORAGE_KEY = "sakura_island_pet_store_v1";

function loadFallbackStore(): SakuraPetStore {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return DEFAULT_PET_STORE;
    const parsed = JSON.parse(raw) as Partial<SakuraPetStore>;
    return {
      ...DEFAULT_PET_STORE,
      ...parsed,
      pets: Array.isArray(parsed.pets) ? parsed.pets : [],
      inventory: Array.isArray(parsed.inventory)
        ? parsed.inventory
        : DEFAULT_PET_STORE.inventory,
      unlocked_decor_ids: Array.isArray(parsed.unlocked_decor_ids)
        ? parsed.unlocked_decor_ids
        : [],
      unlocked_food_ids: Array.isArray(parsed.unlocked_food_ids)
        ? parsed.unlocked_food_ids
        : [],
      stats: {
        ...DEFAULT_PET_STORE.stats,
        ...(parsed.stats ?? {}),
      },
    };
  } catch {
    return DEFAULT_PET_STORE;
  }
}

function saveFallbackStore(store: SakuraPetStore): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota/storage errors in restricted contexts
  }
}

export interface UsePetStoreReturn {
  store: SakuraPetStore;
  isLoaded: boolean;
  activePet: PetRecord | null;
  refugePets: PetRecord[];
  needsOnboarding: boolean;
  lastUnlocks: UnlockReward[];
  clearLastUnlocks: () => void;
  adoptPet: (params: {
    name: string;
    species: PetSpeciesId;
    gender: PetGender;
    showGenderAccent?: boolean;
  }) => Promise<PetRecord>;
  selectPetFromRefuge: (petId: string) => Promise<void>;
  sendActivePetToRefuge: () => Promise<void>;
  renamePet: (petId: string, nextName: string) => Promise<void>;
  updatePetGender: (
    petId: string,
    gender: PetGender,
    showGenderAccent?: boolean
  ) => Promise<void>;
  updateActivePetRoom: (zone: RoomZone, decorId: string) => Promise<void>;
  feedActivePet: (foodId: string) => Promise<FoodReaction | null>;
  recordPetting: () => Promise<void>;
  recordPlay: () => Promise<void>;
  addExpeditionLoot: (item: InventoryItem) => Promise<void>;
  removeInventoryItem: (itemId: string) => Promise<void>;
}

export function usePetStore(): UsePetStoreReturn {
  const [store, setStore] = useState<SakuraPetStore>(() =>
    isTauriAvailable() ? DEFAULT_PET_STORE : loadFallbackStore()
  );
  const [isLoaded, setIsLoaded] = useState<boolean>(() => !isTauriAvailable());
  const [hasAuthoritativeStore, setHasAuthoritativeStore] = useState<boolean>(
    () => !isTauriAvailable()
  );
  const [lastUnlocks, setLastUnlocks] = useState<UnlockReward[]>([]);
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    if (!isTauriAvailable()) {
      setIsLoaded(true);
      setHasAuthoritativeStore(true);
      return;
    }

    let cancelled = false;
    let unlisten: (() => void) | null = null;

    void tauriInvoke<SakuraPetStore | null>("load_pet_store")
      .then((loaded) => {
        if (cancelled) return;
        if (loaded && typeof loaded === "object" && Array.isArray(loaded.pets)) {
          setStore(loaded);
          storeRef.current = loaded;
          setHasAuthoritativeStore(true);
        } else {
          const fallback = loadFallbackStore();
          setStore(fallback);
          storeRef.current = fallback;
          setHasAuthoritativeStore(false);
        }
        setIsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          const fallback = loadFallbackStore();
          setStore(fallback);
          storeRef.current = fallback;
          setHasAuthoritativeStore(false);
          setIsLoaded(true);
        }
      });

    listen<SakuraPetStore>("sakura://pets_updated", (event) => {
      if (cancelled || !event.payload) return;
      setStore(event.payload);
      storeRef.current = event.payload;
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  const commitStore = useCallback(
    async (updater: (prev: SakuraPetStore) => SakuraPetStore): Promise<SakuraPetStore> => {
      const updated = updater(storeRef.current);
      const { nextStore, newlyUnlocked } = applySoftProgressionUnlocks(updated);
      setStore(nextStore);
      storeRef.current = nextStore;
      if (newlyUnlocked.length > 0) {
        setLastUnlocks(newlyUnlocked);
      }
      saveFallbackStore(nextStore);
      if (isTauriAvailable()) {
        try {
          const persisted = await tauriInvoke<SakuraPetStore>("save_pet_store", {
            store: nextStore,
          });
          if (persisted) {
            setStore(persisted);
            storeRef.current = persisted;
            return persisted;
          }
        } catch (err) {
          console.warn("[usePetStore] Failed to persist pet store", err);
        }
      }
      return nextStore;
    },
    []
  );

  const activePet = useMemo(() => {
    if (!store.active_pet_id) return null;
    return store.pets.find((p) => p.id === store.active_pet_id) ?? null;
  }, [store.active_pet_id, store.pets]);

  const refugePets = useMemo(() => {
    return store.pets.filter((p) => p.id !== store.active_pet_id);
  }, [store.active_pet_id, store.pets]);

  const needsOnboarding = isLoaded && hasAuthoritativeStore && store.pets.length === 0;

  const adoptPet = useCallback(
    async ({
      name,
      species,
      gender,
      showGenderAccent = true,
    }: {
      name: string;
      species: PetSpeciesId;
      gender: PetGender;
      showGenderAccent?: boolean;
    }): Promise<PetRecord> => {
      const trimmed = name.trim().slice(0, 28) || "Mochi";
      const created: PetRecord = {
        id: `pet-${Date.now()}-${Math.floor(Math.random() * 10_000)}`,
        name: trimmed,
        species,
        gender,
        show_gender_accent: showGenderAccent,
        room: { ...DEFAULT_ROOM_CONFIG },
        discovered_foods: {},
        created_at_ms: Date.now(),
      };
      await commitStore((prev) => ({
        ...prev,
        active_pet_id: created.id,
        pets: [created, ...prev.pets],
      }));
      return created;
    },
    [commitStore]
  );

  const selectPetFromRefuge = useCallback(
    async (petId: string) => {
      await commitStore((prev) => {
        if (!prev.pets.some((p) => p.id === petId)) return prev;
        return { ...prev, active_pet_id: petId };
      });
    },
    [commitStore]
  );

  const sendActivePetToRefuge = useCallback(async () => {
    await commitStore((prev) => ({
      ...prev,
      active_pet_id: null,
    }));
  }, [commitStore]);

  const renamePet = useCallback(
    async (petId: string, nextName: string) => {
      const clean = nextName.trim().slice(0, 28);
      if (!clean) return;
      await commitStore((prev) => ({
        ...prev,
        pets: prev.pets.map((p) => (p.id === petId ? { ...p, name: clean } : p)),
      }));
    },
    [commitStore]
  );

  const updatePetGender = useCallback(
    async (petId: string, gender: PetGender, showGenderAccent?: boolean) => {
      await commitStore((prev) => ({
        ...prev,
        pets: prev.pets.map((p) =>
          p.id === petId
            ? {
                ...p,
                gender,
                show_gender_accent: showGenderAccent ?? p.show_gender_accent,
              }
            : p
        ),
      }));
    },
    [commitStore]
  );

  const updateActivePetRoom = useCallback(
    async (zone: RoomZone, decorId: string) => {
      await commitStore((prev) => {
        if (!prev.active_pet_id) return prev;
        return {
          ...prev,
          pets: prev.pets.map((p) =>
            p.id === prev.active_pet_id
              ? {
                  ...p,
                  room: {
                    ...p.room,
                    [zone]: decorId,
                  } as PetRoomConfig,
                }
              : p
          ),
        };
      });
    },
    [commitStore]
  );

  const feedActivePet = useCallback(
    async (foodId: string): Promise<FoodReaction | null> => {
      const currentActive = storeRef.current.pets.find(
        (p) => p.id === storeRef.current.active_pet_id
      );
      if (!currentActive) return null;
      const reaction = getFoodReactionForSpecies(currentActive.species, foodId);
      await commitStore((prev) => ({
        ...prev,
        pets: prev.pets.map((p) =>
          p.id === currentActive.id
            ? {
                ...p,
                discovered_foods: {
                  ...p.discovered_foods,
                  [foodId]: reaction,
                },
              }
            : p
        ),
        stats: {
          ...prev.stats,
          feed_count: prev.stats.feed_count + 1,
        },
      }));
      return reaction;
    },
    [commitStore]
  );

  const recordPetting = useCallback(async () => {
    await commitStore((prev) => ({
      ...prev,
      stats: {
        ...prev.stats,
        pet_count: prev.stats.pet_count + 1,
      },
    }));
  }, [commitStore]);

  const recordPlay = useCallback(async () => {
    await commitStore((prev) => ({
      ...prev,
      stats: {
        ...prev.stats,
        play_count: prev.stats.play_count + 1,
      },
    }));
  }, [commitStore]);

  const addExpeditionLoot = useCallback(
    async (item: InventoryItem) => {
      await commitStore((prev) => ({
        ...prev,
        inventory: addInventoryItem(prev.inventory, item),
        stats: {
          ...prev.stats,
          expedition_count: prev.stats.expedition_count + 1,
        },
      }));
    },
    [commitStore]
  );

  const removeInventoryItem = useCallback(
    async (itemId: string) => {
      await commitStore((prev) => ({
        ...prev,
        inventory: discardInventoryItem(prev.inventory, itemId),
      }));
    },
    [commitStore]
  );

  const clearLastUnlocks = useCallback(() => setLastUnlocks([]), []);

  return {
    store,
    isLoaded,
    activePet,
    refugePets,
    needsOnboarding,
    lastUnlocks,
    clearLastUnlocks,
    adoptPet,
    selectPetFromRefuge,
    sendActivePetToRefuge,
    renamePet,
    updatePetGender,
    updateActivePetRoom,
    feedActivePet,
    recordPetting,
    recordPlay,
    addExpeditionLoot,
    removeInventoryItem,
  };
}
