# Contribuer à Obsidian Island

Merci pour votre intérêt !

## Prérequis

- **Node.js** `>=22.22.2 <23` et `npm`
- **Rust** épinglé dans `rust-toolchain.toml` (**1.99.1**) avec `rustfmt` et `clippy`
- **Windows 10/11** pour compiler et tester les services natifs Win32 / WinRT (l'interface React et les tests unitaires Vitest tournent aussi sous Linux/macOS)

## Commandes courantes

```bash
npm ci
npm run dev
npm run typecheck
npm run typecheck:tests
npm test
npm run build
```

Côté Rust (`src-tauri/`) :

```bash
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml -- --test-threads=1
```

## Conventions

- **Design system** : accent par défaut `#EB0028` ; réutiliser `src/components/ui/ToggleSwitch.tsx`, `SegmentedControl.tsx` et `icons.tsx`.
- **IPC** : toute nouvelle commande Tauri doit être déclarée dans `src-tauri/build.rs`, ajoutée aux capabilities minimales (`src-tauri/capabilities/*.json`) et reflétée dans `src-tauri/tests/acl_contract.rs`.
- **Journalisation** : utiliser `createLogger(...)` (`src/lib/logger.ts`) plutôt que `console.warn` / `console.error`.
- **Branches** : créer une branche dédiée et ouvrir une pull request avec la CI verte.
