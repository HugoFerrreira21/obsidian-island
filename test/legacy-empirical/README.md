# Legacy Empirical Harnesses (NOT CI, NOT native validation)

> **Statut : LEGACY / hors CI.** Ces fichiers sont conservés pour référence
> historique uniquement. Ils ne sont exécutés ni par `npm test`, ni par
> `npm run test:simulation`, ni par la CI (`.github/workflows/ci.yml`).

## Ce que sont ces fichiers

Anciens harnais de vérification « empirique » (milestones M1–M6) qui :

- extraient du code source par **regex** puis l'évaluent avec **`new Function`**
  (ex. `empirical_m4_challenger1.js`, `empirical_m5_challenger1.js`) ;
- comparent ce code extrait à des oracles JS ;
- ou lancent des sous-processus (`npm test`, `node test/simulation/runner.js`).

Les anciens harnais Rust basés sur des assertions de texte source sont conservés
dans `rust/`. Ils sont volontairement hors de `src-tauri/tests/` : `cargo test`
et la CI ne les exécutent donc plus comme s'il s'agissait de tests comportementaux.

## Pourquoi ils ne sont plus une validation

- Ils ne testent **pas le vrai code compilé** : une regex peut extraire un
  extrait obsolète ou hors contexte, et `new Function` l'évalue hors de son
  module réel (imports, état, types ignorés).
- Ils ne constituent **pas des tests E2E natifs** : aucune fenêtre Tauri réelle,
  aucun IPC réel, aucun processus Rust réel n'est exercé.
- Ils sont **fragiles** : tout renommage dans `src/**` les casse silencieusement.

## Validation réelle à utiliser à la place

| Besoin | Commande | Ce que ça valide |
| --- | --- | --- |
| Tests unitaires réels (code source importé) | `npm test` | Fonctions/composants React réels via Vitest |
| Simulation / oracles | `npm run test:simulation` | Contrats simulés (IPC simulé, oracles JS) |
| Tests Rust réels | `npm run test:cargo` | `cargo test --locked` dans `src-tauri` |
| Types | `npm run typecheck` / `npm run typecheck:tests` | `tsc --noEmit` sur src et tests |

Si un de ces harnais doit être exécuté manuellement, le faire depuis la racine
du projet, en sachant que le résultat n'a **aucune valeur de validation native**.
