//! Persistent atomic store for Sakura Island's Tamagotchi companions,
//! Refuge pets, per-pet custom rooms, shared inventory and cozy unlocks.
//!
//! Persisted atomically in `%APPDATA%/SakuraIsland/sakura-pets.json` under a
//! process-local mutex and synchronized across all windows via
//! `sakura://pets_updated`.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static PETS_IO_LOCK: Mutex<()> = Mutex::new(());
static PETS_TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub const VALID_SPECIES: &[&str] = &[
    "dog", "cat", "dragon", "fox", "bat", "owl", "rabbit", "wolf", "axolotl",
];

const MAX_PETS: usize = 40;
const MAX_INVENTORY_ITEMS: usize = 60;
const MAX_PET_NAME_CHARS: usize = 28;

fn default_schema_version() -> u32 {
    1
}
fn default_wall() -> String {
    "sakura_blush".to_string()
}
fn default_floor() -> String {
    "warm_wood".to_string()
}
fn default_bed() -> String {
    "pink_cushion".to_string()
}
fn default_decor_left() -> String {
    "potted_sakura".to_string()
}
fn default_decor_right() -> String {
    "window_day".to_string()
}
fn default_lighting() -> String {
    "soft_sun".to_string()
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PetRoomConfig {
    #[serde(default = "default_wall")]
    pub wall: String,
    #[serde(default = "default_floor")]
    pub floor: String,
    #[serde(default = "default_bed")]
    pub bed: String,
    #[serde(default = "default_decor_left")]
    pub decor_left: String,
    #[serde(default = "default_decor_right")]
    pub decor_right: String,
    #[serde(default = "default_lighting")]
    pub lighting: String,
}

impl Default for PetRoomConfig {
    fn default() -> Self {
        Self {
            wall: default_wall(),
            floor: default_floor(),
            bed: default_bed(),
            decor_left: default_decor_left(),
            decor_right: default_decor_right(),
            lighting: default_lighting(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PetRecord {
    pub id: String,
    pub name: String,
    pub species: String,
    pub gender: String,
    #[serde(default = "default_true")]
    pub show_gender_accent: bool,
    #[serde(default)]
    pub room: PetRoomConfig,
    #[serde(default)]
    pub discovered_foods: BTreeMap<String, String>,
    #[serde(default)]
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InventoryItem {
    pub id: String,
    pub item_key: String,
    pub name: String,
    #[serde(default)]
    pub species_origin: Option<String>,
    pub emoji: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub found_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct PetStats {
    #[serde(default)]
    pub play_count: u32,
    #[serde(default)]
    pub feed_count: u32,
    #[serde(default)]
    pub pet_count: u32,
    #[serde(default)]
    pub expedition_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SakuraPetStore {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub active_pet_id: Option<String>,
    #[serde(default)]
    pub pets: Vec<PetRecord>,
    #[serde(default)]
    pub inventory: Vec<InventoryItem>,
    #[serde(default)]
    pub unlocked_decor_ids: Vec<String>,
    #[serde(default)]
    pub unlocked_food_ids: Vec<String>,
    #[serde(default)]
    pub stats: PetStats,
}

impl Default for SakuraPetStore {
    fn default() -> Self {
        Self {
            schema_version: default_schema_version(),
            active_pet_id: None,
            pets: Vec::new(),
            inventory: vec![
                InventoryItem {
                    id: "starter-sakura-ball".to_string(),
                    item_key: "sakura_ball".to_string(),
                    name: "Balle Sakura".to_string(),
                    species_origin: None,
                    emoji: "🌸".to_string(),
                    category: "toy".to_string(),
                    found_at_ms: 0,
                },
                InventoryItem {
                    id: "starter-ribbon".to_string(),
                    item_key: "silk_ribbon".to_string(),
                    name: "Ruban Rose".to_string(),
                    species_origin: None,
                    emoji: "🎀".to_string(),
                    category: "toy".to_string(),
                    found_at_ms: 0,
                },
            ],
            unlocked_decor_ids: Vec::new(),
            unlocked_food_ids: Vec::new(),
            stats: PetStats::default(),
        }
    }
}

fn sanitize_id(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if clean.is_empty() {
        fallback.to_string()
    } else {
        clean
    }
}

fn sanitize_species(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if VALID_SPECIES.contains(&lower.as_str()) {
        lower
    } else {
        "cat".to_string()
    }
}

fn sanitize_gender(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "male" => "male".to_string(),
        _ => "female".to_string(),
    }
}

fn sanitize_name(raw: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_PET_NAME_CHARS)
        .collect();
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        "Mochi".to_string()
    } else {
        trimmed.to_string()
    }
}

fn dedup_clean_keys(list: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in list {
        let clean = sanitize_id(&raw, "");
        if !clean.is_empty() && seen.insert(clean.clone()) {
            out.push(clean);
        }
    }
    out
}

impl SakuraPetStore {
    pub fn sanitized(mut self) -> Self {
        self.schema_version = default_schema_version();

        let mut seen_pet_ids = HashSet::new();
        let mut clean_pets = Vec::new();
        for (idx, mut pet) in self.pets.into_iter().take(MAX_PETS).enumerate() {
            pet.id = sanitize_id(&pet.id, &format!("pet-{idx}"));
            if !seen_pet_ids.insert(pet.id.clone()) {
                continue;
            }
            pet.name = sanitize_name(&pet.name);
            pet.species = sanitize_species(&pet.species);
            pet.gender = sanitize_gender(&pet.gender);
            pet.room.wall = sanitize_id(&pet.room.wall, &default_wall());
            pet.room.floor = sanitize_id(&pet.room.floor, &default_floor());
            pet.room.bed = sanitize_id(&pet.room.bed, &default_bed());
            pet.room.decor_left = sanitize_id(&pet.room.decor_left, &default_decor_left());
            pet.room.decor_right = sanitize_id(&pet.room.decor_right, &default_decor_right());
            pet.room.lighting = sanitize_id(&pet.room.lighting, &default_lighting());
            pet.discovered_foods.retain(|k, v| {
                !k.trim().is_empty() && matches!(v.as_str(), "loved" | "liked" | "disliked")
            });
            clean_pets.push(pet);
        }
        self.pets = clean_pets;

        if let Some(ref active_id) = self.active_pet_id {
            if !self.pets.iter().any(|p| &p.id == active_id) {
                self.active_pet_id = self.pets.first().map(|p| p.id.clone());
            }
        }

        let mut seen_item_ids = HashSet::new();
        let mut clean_inv = Vec::new();
        for (idx, mut item) in self
            .inventory
            .into_iter()
            .take(MAX_INVENTORY_ITEMS)
            .enumerate()
        {
            item.id = sanitize_id(&item.id, &format!("item-{idx}"));
            if !seen_item_ids.insert(item.id.clone()) {
                continue;
            }
            item.item_key = sanitize_id(&item.item_key, "mystery_toy");
            item.name = sanitize_name(&item.name);
            item.species_origin = item
                .species_origin
                .as_deref()
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| VALID_SPECIES.contains(&s.as_str()));
            if item.emoji.trim().is_empty() {
                item.emoji = "✨".to_string();
            } else {
                item.emoji = item.emoji.chars().take(4).collect();
            }
            item.category = sanitize_id(&item.category, "toy");
            clean_inv.push(item);
        }
        self.inventory = clean_inv;

        self.unlocked_decor_ids = dedup_clean_keys(self.unlocked_decor_ids);
        self.unlocked_food_ids = dedup_clean_keys(self.unlocked_food_ids);
        self
    }
}

pub fn pets_path() -> PathBuf {
    crate::core::paths::pets_file_path()
}

fn temp_pets_path(path: &Path) -> PathBuf {
    let counter = PETS_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("sakura-pets.json");
    path.with_file_name(format!(
        "{}.{}.{}.tmp",
        file_name,
        std::process::id(),
        counter
    ))
}

fn load_pet_store_unlocked() -> Result<SakuraPetStore, String> {
    let path = pets_path();
    if !path.exists() {
        return Ok(SakuraPetStore::default());
    }
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let clean_content = content.trim_start_matches('\u{feff}');
    match serde_json::from_str::<SakuraPetStore>(clean_content) {
        Ok(store) => Ok(store.sanitized()),
        Err(e) => {
            let backup = path.with_extension("json.corrupt");
            log::warn!(
                "sakura-pets.json is corrupt ({e}); preserved as {} and loading defaults",
                backup.display()
            );
            let _ = std::fs::rename(&path, &backup);
            Ok(SakuraPetStore::default())
        }
    }
}

fn save_pet_store_unlocked(store: &SakuraPetStore) -> Result<SakuraPetStore, String> {
    let clean = store.clone().sanitized();
    let path = pets_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&clean).map_err(|e| e.to_string())?;
    let tmp = temp_pets_path(&path);
    if let Err(e) = std::fs::write(&tmp, json) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    crate::core::window::emit_global_event("sakura://pets_updated", clean.clone());
    Ok(clean)
}

#[tauri::command]
pub fn load_pet_store() -> Result<SakuraPetStore, String> {
    let _guard = PETS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    load_pet_store_unlocked()
}

#[tauri::command]
pub fn save_pet_store(store: SakuraPetStore) -> Result<SakuraPetStore, String> {
    let _guard = PETS_IO_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    save_pet_store_unlocked(&store)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    static PETS_TEST_MUTEX: Mutex<()> = Mutex::new(());

    struct TempAppData {
        _guard: std::sync::MutexGuard<'static, ()>,
        orig_appdata: Option<String>,
        dir: PathBuf,
    }

    impl TempAppData {
        fn new(suffix: &str) -> Self {
            let guard = PETS_TEST_MUTEX.lock().unwrap();
            let orig_appdata = std::env::var("APPDATA").ok();
            let dir = std::env::temp_dir().join(format!(
                "sakura_pets_unit_{}_{}_{}",
                suffix,
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            std::env::set_var("APPDATA", &dir);
            Self {
                _guard: guard,
                orig_appdata,
                dir,
            }
        }
    }

    impl Drop for TempAppData {
        fn drop(&mut self) {
            if let Some(ref orig) = self.orig_appdata {
                std::env::set_var("APPDATA", orig);
            } else {
                std::env::remove_var("APPDATA");
            }
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn test_pet_store_roundtrip_sanitization_and_refuge() {
        let _env = TempAppData::new("roundtrip");
        let mut store = SakuraPetStore::default();
        store.pets.push(PetRecord {
            id: "pet-1".to_string(),
            name: "  Sakura  ".to_string(),
            species: "dragon".to_string(),
            gender: "female".to_string(),
            show_gender_accent: true,
            room: PetRoomConfig {
                wall: "starry_night".to_string(),
                ..PetRoomConfig::default()
            },
            discovered_foods: BTreeMap::from([
                ("spicy_berry".to_string(), "loved".to_string()),
                ("invalid".to_string(), "bogus".to_string()),
            ]),
            created_at_ms: 1000,
        });
        store.pets.push(PetRecord {
            id: "pet-2".to_string(),
            name: "Yuki".to_string(),
            species: "unknown_monster".to_string(), // falls back to "cat"
            gender: "male".to_string(),
            show_gender_accent: false,
            room: PetRoomConfig::default(),
            discovered_foods: BTreeMap::new(),
            created_at_ms: 2000,
        });
        store.active_pet_id = Some("pet-1".to_string());
        store.stats.play_count = 4;

        let saved = save_pet_store(store).expect("save_pet_store must succeed");
        assert_eq!(saved.pets.len(), 2);
        assert_eq!(saved.pets[0].name, "Sakura");
        assert_eq!(saved.pets[0].discovered_foods.len(), 1);
        assert_eq!(saved.pets[1].species, "cat");

        let loaded = load_pet_store().expect("load_pet_store must succeed");
        assert_eq!(loaded, saved);
        assert_eq!(loaded.active_pet_id.as_deref(), Some("pet-1"));
        assert_eq!(loaded.pets[0].room.wall, "starry_night");
    }

    #[test]
    fn test_pet_store_corrupt_recovery() {
        let env = TempAppData::new("corrupt");
        let path = env.dir.join("SakuraIsland").join("sakura-pets.json");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{broken json").unwrap();

        let loaded = load_pet_store().expect("corrupt store should fall back to default");
        assert_eq!(loaded, SakuraPetStore::default());
        assert!(path.with_extension("json.corrupt").exists());
    }
}
