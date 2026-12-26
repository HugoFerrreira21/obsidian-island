//! `core::window` — point d'entrée public du sous-système fenêtre d'Obsidian Island.
//!
//! Ce fichier est un **barrel** : le code vit dans les modules feuilles sous
//! `core/window/` et est réexporté ici afin que tous les chemins
//! `crate::core::window::X` (ainsi que `obsidian_island_lib::X` via les réexports de
//! `lib.rs` et `core/mod.rs`) restent valides, y compris les macros cachées
//! `__cmd__*` générées par `#[tauri::command]` pour `generate_handler!`.
//!
//! Modules feuilles :
//! - [`state`]          : singletons globaux (scale, offset X, blur, profil),
//!   handle d'application et bus d'événements.
//! - [`hit_test`]       : forme de hit-test, évaluation `WM_NCHITTEST` et
//!   commande `set_hit_test_shape`.
//! - [`monitor`]        : identité/ciblage des moniteurs, profils et commandes
//!   `list_monitors`, `set_target_monitor`, `get_scale_factor`.
//! - [`geometry`]       : positionnement (recentrage, métriques de drag).
//! - [`drag`]           : ancre de drag et commandes `begin/step/end_x_drag`.
//! - [`commands`]       : commandes IPC transversales (fenêtre de réglages,
//!   blur, offset X, resize/center, click-through, positionnement).
//! - [`win32_subclass`] : sous-classe Win32 (`WM_NCHITTEST`, `WM_DPICHANGED`,
//!   `WM_DISPLAYCHANGE`, `WM_DESTROY`) — Windows uniquement.

mod commands;
mod drag;
mod geometry;
mod hit_test;
mod monitor;
mod pet_overlay;
mod state;
#[cfg(target_os = "windows")]
mod win32_subclass;

pub use commands::*;
pub use drag::*;
pub use geometry::*;
pub use hit_test::*;
pub use monitor::*;
pub use pet_overlay::*;
pub use state::*;
#[cfg(target_os = "windows")]
pub use win32_subclass::*;
