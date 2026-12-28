# Politique de sécurité

## Versions prises en charge

Seule la dernière version publiée sur la branche `main` (v1.x) reçoit des correctifs de sécurité.

## Signaler une vulnérabilité

Merci de ne **pas** ouvrir d'issue publique pour une faille de sécurité sensible (IPC Tauri, permissions/capabilities, stockage DPAPI Spotify, activation AUMID ou requêtes WinHTTP).

Utilisez l'onglet **Security > Advisories** du dépôt GitHub (`Report a vulnerability`) ou contactez directement le mainteneur en précisant :

- La version / le commit concerné
- Les étapes de reproduction
- L'impact estimé

## Mesures en place

- Liste blanche stricte des 60 commandes IPC dans `src-tauri/build.rs` et filtrage par fenêtre (`capabilities/main.json`, `capabilities/settings.json`), verrouillés par `src-tauri/tests/acl_contract.rs`.
- `withGlobalTauri: false` et CSP restrictive (`src-tauri/tauri.conf.json`).
- Chiffrement DPAPI (scope utilisateur) pour les identifiants Spotify sous Windows.
- Validation des identifiants Spotify, des URLs externes (`*.spotify.com` / `spotify:`) et des AUMID avant activation système.
