# Simulation / Oracles

> **Cette suite simule le comportement natif via des oracles JS et un simulateur
> d'IPC. Ce ne sont PAS des tests E2E natifs** : aucune fenêtre Tauri réelle,
> aucun appel IPC réel, aucun code Rust réel n'est exécuté ici.

## Exécution

```bash
npm run test:simulation          # toute la suite
node test/simulation/runner.js --tier=1 --verbose
node test/simulation/runner.js --feature=F08
```

## Organisation

- `framework/` — moteur de test minimal (`test-engine.js`), oracles purs
  (`time-oracle.js`, `geometry-oracle.js`, `settings-oracle.js`,
  `hittest-oracle.js`) et simulateur d'IPC Tauri (`ipc-simulator.js`).
- `tier1-features/` — couverture par fonctionnalité (F01–F25).
- `tier2-boundaries/` — cas limites par groupe de fonctionnalités.
- `tier3-interactions/` — interactions entre fonctionnalités (simulées).
- `tier4-scenarios/` — scénarios métier simulés (boot, fullscreen, multi-écrans…).

## Validation native réelle (hors de cette suite)

- `npm test` — tests unitaires Vitest qui importent le **vrai code source**.
- `npm run test:cargo` — tests Rust réels (`cargo test --locked`).
- `npm run typecheck` / `npm run typecheck:tests` — vérification de types.

Les anciens harnais à base de regex/`new Function` ont été déplacés dans
[`../legacy-empirical/`](../legacy-empirical/README.md) et sont hors CI.
