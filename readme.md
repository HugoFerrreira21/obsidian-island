# Obsidian Island (Custom Windows Edition)

Une encoche dynamique moderne, élégante et 100 % open-source pour Windows 10 & 11, basée sur Tauri 2 + React 18 + Rust, personnalisée sur-mesure dans le style **Obsidian Dark Frosted Glass**.

---

## 🚀 Lancement rapide

L'exécutable n'est **pas versionné** dans ce dépôt (`*.exe` figure dans `.gitignore`) : il n'existe donc pas dans un clone frais. Deux options pour lancer l'application :

* **Via une Release** : téléchargez le binaire `ObsidianIsland.exe` depuis la page **Releases** du projet sur GitHub, puis double-cliquez dessus.
* **Après compilation** : suivez la section [🔨 Recompilation](#-recompilation-si-vous-modifiez-le-code) ; le binaire est alors produit dans `src-tauri/target/release/obsidian-island.exe` (copiable à la racine du dossier en `ObsidianIsland.exe` si vous le souhaitez).

---

## ✨ Fonctionnalités & Personnalisations intégrées

1. **Mascotte animée style Cyber Pet / Nusa :**
   * Deux yeux expressifs OLED blanc pur avec reflets lumineux spéculaires dans les pupilles.
   * Clignotements, micro-regards curieux et **mode Sieste** (paupières mi-closes après 3 min d'inactivité sans média).
   * **Sourire interactif au survol** : les yeux se transforment en petits arcs joyeux (`^ ^`) dès que le curseur approche de l'encoche !
   * Transition vers l'égaliseur audio **réactif au niveau audio réel (WASAPI)** dès qu'une musique joue.

2. **Véritable esthétique *Obsidian Dark* Frosted Glass :**
   * Fond noir profond OLED translucide (`rgba(10, 10, 14, 0.88)`).
   * Flou gaussien étendu (`blur(36px) saturate(200%)`) et modes de flou Windows natifs (`Acrylic` / `Mica`).
   * Biseau supérieur spéculaire en verre, ombres portées soyeuses et micro-sons Web Audio subtils lors du morphing (`sound_on_morph`).
   * Typographie monochrome ultra-nette (`text-[13px]`, blanc platine), **parfaitement centrée**.

3. **Architecture épurée à 2 onglets (*Média*, *Notifications*) + une fenêtre Réglages dédiée :**
   * **Média** : contrôles de lecture SMTC Windows, **mode Disque Vinyle rotatif** (`vinyl_cover`), halo **Ambilight adaptatif** extrait des vrais pixels de la pochette (`use_album_accent`), barre de progression interactive, égaliseur WASAPI et volume système. Le **minuteur de veille** (5/15/30/60 min) affiche un compte à rebours et utilise une commande `media_pause` dédiée : il ne peut jamais relancer une lecture déjà en pause. Il est propre à la session et s'annule à la fermeture d'Obsidian Island.
   * **Notifications Windows** en direct avec badges et actions de nettoyage rapide. Par défaut, elles restent également dans le Centre de notifications Windows ; l’option **Retirer les notifications de Windows** (`remove_notifications_from_windows`, désactivée par défaut) permet d’assumer explicitement leur suppression côté OS.
   * **Réglages dans une fenêtre séparée** : mode (`notch` / `island` / `pill`), opacité, couleur d'accentuation (`#EB0028` par défaut), marge haute (`y_offset`), mode *Auto-peek*, démarrage Windows, masquage plein écran + règles par application, effets sonores et réinitialisation en un clic. L'horloge de la capsule peut être masquée, passer en **12/24 h** et afficher une **date courte** ; ces préférences sont persistées dans `settings.json`.

4. **Multi-écrans, Profils par Résolution & Détection Plein écran (Borderless + Règles) :**
   * **Sélecteur d'écran cible** dans l'onglet *Réglages* (`list_monitors` / `set_target_monitor`) et détection `WM_DISPLAYCHANGE` avec **mémorisation par profil écran** (`x_offsets_by_monitor`, clé `moniteur|largeur×hauteur`) entre écran externe et PC portable.
   * **Détection plein écran & Borderless Fullscreen** via `SetWinEventHook` (`fullscreen-changed`) combinée aux listes d'applications **Toujours masquer** / **Exceptions** (avec bouton de capture à 3 s de l'application active).

5. **Déplacement libre, Marge haute (`y_offset`), Auto-peek & Persistance unifiée (`settings.json`) :**
   * **Glisser-déposer direct à la souris** et curseurs horizontaux/verticaux (`window.x_offset`, `window.y_offset` 0–40 px).
   * **Mode Auto-peek (`auto_peek`)** : rétracte la capsule au repos en fine ligne lumineuse (`110×6 px`) après 2,5 s et se réveille instantanément au survol ou lors d'un toast Live Activity.
   * **Recentrage en 1 clic** via le menu contextuel (clic droit sur l'encoche) ou la zone de notification système.
   * **Source de vérité unique** : préférences persistées de façon atomique (`write_atomic_bytes` + `sync_all`) dans `%APPDATA%\ObsidianIsland\settings.json` (versionné via `schema_version`, avec migration automatique non destructive depuis un éventuel ancien dossier `%APPDATA%\PILLAR`).

6. **Live Activities événementielles au repos (multi-badges dynamiques) :**
   * **HUD Volume OLED (`240×38 px`)** : barre de volume fluide déclenchée par les touches clavier (`IAudioEndpointVolumeCallback`) ou directement via la **molette souris sur la capsule**.
   * **Toast Bluetooth style AirPods (`310×68 px`)** : carte animée à la connexion/déconnexion avec niveau de batterie lorsque Windows l'expose (`DeviceWatcher`).
   * **Voyants Micro / Caméra & mute rapide** : indicateurs orange/vert via `ConsentStore` ; un clic sur le badge micro coupe ou réactive le micro système en 1 clic.
   * **Suivi Téléchargements** : spinner de débit (`ReadDirectoryChangesW` sur *Téléchargements*) puis badge `✓` cliquable pour révéler le fichier dans l'Explorateur.
   * Chaque activité est activable indépendamment dans la section **Live Activities** de l'onglet *Réglages* (et suspendue côté natif via `ServiceSupervisor` lorsque désactivée ou à la fermeture).

---

## 🛠️ Structure du Projet

* **`src-tauri/target/release/obsidian-island.exe`** : binaire exécutable produit localement par la compilation Release (non versionné — voir [Lancement rapide](#-lancement-rapide)).
* **[`src/components/Pill/Pill.tsx`](./src/components/Pill/Pill.tsx)** : Orchestrateur React principal de l'encoche, gestes de glissement, sons de morphing et synchronisation fenêtre.
* **[`src/components/ui/`](./src/components/ui/)** : Primitives UI partagées (`ToggleSwitch`, `SegmentedControl`, `icons`).
* **[`src/hooks/useLiveActivities.ts`](./src/hooks/useLiveActivities.ts)** & **[`src-tauri/src/services/live_activities/`](./src-tauri/src/services/live_activities/mod.rs)** : Watchers Windows événementiels (Volume COM, Bluetooth WinRT, Confidentialité registre, Téléchargements) supervisés par [`src-tauri/src/services/supervisor.rs`](./src-tauri/src/services/supervisor.rs).
* **[`src/components/Pill/SettingsPanel.tsx`](./src/components/Pill/SettingsPanel.tsx)** & **[`src/components/Pill/settings/`](./src/components/Pill/settings/)** : Panneau de réglages et sections dédiées (apparence, multi-écrans, position, Spotify, règles plein écran, sons & Live Activities), avec patches incrémentaux minimaux.
* **[`src/components/Pill/modules/MediaModule.tsx`](./src/components/Pill/modules/MediaModule.tsx)** & **[`src/components/Pill/modules/media/`](./src/components/Pill/modules/media/)** : Vue média expanded et modules feuilles (indicateur GPU `scaleY`, seekbar, icônes de transport, volume et formatage du temps), avec exports publics inchangés.
* **[`src/components/Pill/animations.ts`](./src/components/Pill/animations.ts)** : Dimensions de l'encoche (`34px`), ressorts physiques et animations d'expansion (respectant `reduced_motion_override` et `animation_speed`).
* **[`src/lib/sound.ts`](./src/lib/sound.ts)** : Synthétiseur Web Audio zéro-dépendance pour les micro-sons de transition.
* **[`src-tauri/src/core/window.rs`](./src-tauri/src/core/window.rs)** (barrel) & **[`src-tauri/src/core/window/`](./src-tauri/src/core/window/)** : modules fenêtre (état, hit-test, moniteurs, drag, commandes et sous-classe Win32). **[`src-tauri/src/core/fullscreen.rs`](./src-tauri/src/core/fullscreen.rs)** gère la détection plein écran / borderless + règles d'apps.
* **[`src-tauri/src/services/audio/meter.rs`](./src-tauri/src/services/audio/meter.rs)** & **[`src/lib/albumAmbilight.ts`](./src/lib/albumAmbilight.ts)** : Crête audio WASAPI temps réel (`IAudioMeterInformation`) et extraction RGB Ambilight depuis la pochette.
* **[`src-tauri/src/core/settings.rs`](./src-tauri/src/core/settings.rs)** : Persistance JSON atomique, patches incrémentaux anti-écrasement entre fenêtres et migration transparente de `position.json`.

---

## 🔐 Sécurité & diagnostic

* Les tokens Spotify sont chiffrés sous Windows avec **DPAPI (scope utilisateur)** dans `%APPDATA%\ObsidianIsland\spotify.json`. Les anciens fichiers en clair (ainsi que les données de l'ancien dossier `%APPDATA%\PILLAR`) sont migrés automatiquement au premier chargement. Le refresh OAuth est sérialisé pour éviter les rotations concurrentes.
* Les réglages et credentials utilisent un répertoire de données utilisateur propre à chaque OS ; le dossier courant n’est jamais utilisé comme fallback. Les écritures atomiques utilisent des fichiers temporaires uniques par PID/compteur avec `sync_all()` et une seule instance d'Obsidian Island peut être active ; une seconde ouverture redonne le focus à la première.
* Les erreurs frontend et backend sont journalisées dans le dossier de logs de l’application, avec rotation de **5 fichiers** (`obsidian-island.log`). La commande `log_frontend_error` borne la taille des champs reçus.
* La CSP autorise uniquement les images locales/`data:`/`blob:` et les domaines Spotify nécessaires aux pochettes. `withGlobalTauri` est désactivé : le frontend utilise l’API importée `@tauri-apps/api`.
* Les **60 commandes IPC** sont déclarées dans `src-tauri/build.rs` puis filtrées par fenêtre dans `capabilities/main.json` et `capabilities/settings.json`. `core:default` et `core:event:allow-emit` ne sont plus utilisés ; un test de contrat Rust verrouille l’inventaire et les permissions minimales de chaque fenêtre.
* Voir aussi [`SECURITY.md`](./SECURITY.md) et [`CONTRIBUTING.md`](./CONTRIBUTING.md).

---

## 🧪 Tests

Plusieurs suites complémentaires, à ne pas confondre :

| Commande | Ce que ça valide | Portée |
| --- | --- | --- |
| `npm run typecheck` | Types de `src/**` et de `vite.config.ts` (`tsc --noEmit`) | — |
| `npm run typecheck:tests` | Types de `src/**`, des tests TS et de `vite.config.ts` (sans émission) | — |
| `npm test` | Tests unitaires Vitest (`test/unit/**`) qui importent le **vrai code source** | Code réel ; DOM jsdom simulé, pas de fenêtre native |
| `npm run test:cargo` | Tests Rust réels : `cargo test --locked -- --test-threads=1` (dans `src-tauri`) | Oui |
| `npm run test:all` | Enchaîne typecheck, typecheck:tests, tests unitaires et cargo | — |
| `npm run test:simulation` | Suite **Simulation / Oracles** (`test/simulation/**`, manuelle, hors CI) | **Non** — oracles JS simulés |
| `npm run bench` | Benchmarks Vitest (`test/bench/**`) — hors CI | — |

Notes :

* La CI (`.github/workflows/ci.yml`) exécute le job `frontend` sur **`ubuntu-latest`** (`npm ci`, `typecheck`, `typecheck:tests`, `npm test`, `npm run build`), partage `dist/` par artefact, puis exécute le job `rust` sur **`windows-latest`** avec `Swatinem/rust-cache`, `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` et `cargo test --locked -- --test-threads=1`.
* Prérequis : **Node `>=22.22.2 <23`** (voir `engines` / `packageManager` dans `package.json`) et la toolchain Rust épinglée dans `rust-toolchain.toml` (**1.99.1**) avec les composants `rustfmt` et `clippy`.
* Les releases Windows (`nsis` + `msi`) sont automatisées via `.github/workflows/release.yml` sur les tags `v*`.

---

## 🔨 Recompilation (si vous modifiez le code)

```powershell
# 1. Compiler le frontend React
npm run build

# 2. Compiler l'exécutable Rust optimisé
& "$env:USERPROFILE\.cargo\bin\cargo.exe" build --release --locked --manifest-path src-tauri/Cargo.toml

# 3. Copier le binaire mis à jour à la racine
Copy-Item src-tauri/target/release/obsidian-island.exe ObsidianIsland.exe -Force
```
