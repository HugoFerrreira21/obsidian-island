# Apple Dynamic Island (Custom Windows Edition)

Une encoche dynamique moderne, élégante et 100 % open-source pour Windows 10 & 11, basée sur Tauri 2 + React 18 + Rust, personnalisée sur-mesure dans le style **Apple Frosted Glass**.

---

## 🚀 Lancement rapide (1 clic)

Vous pouvez lancer l'application immédiatement sans ligne de commande en double-cliquant sur :
👉 **[`AppleDynamicIsland.exe`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/AppleDynamicIsland.exe)** *(à la racine de ce dossier)*

---

## ✨ Fonctionnalités & Personnalisations intégrées

1. **Mascotte animée style Cyber Pet / Nusa :**
   * Deux yeux expressifs OLED blanc pur avec reflets lumineux spéculaires dans les pupilles.
   * Clignotements et micro-regards curieux au repos.
   * **Sourire interactif au survol** : les yeux se transforment en petits arcs joyeux (`^ ^`) dès que le curseur approche de l'encoche !
   * Transition douce vers l'égaliseur audio dynamique dès qu'une musique démarre.

2. **Véritable esthétique Apple Frosted Glass (*Obsidian Dark*) :**
   * Fond noir profond OLED translucide (`rgba(10, 10, 14, 0.88)`).
   * Flou gaussien étendu (`blur(36px) saturate(200%)`).
   * Biseau supérieur spéculaire en verre et ombres portées soyeuses.
   * Typographie Apple monochrome ultra-nette (`text-[13px]`, blanc platine), **parfaitement centrée**.

3. **Modules utiles & Suppression des minuteurs :**
   * **Lecteur Média** : contrôles de lecture, pochette d'album, barre de progression interactive, égaliseur vibrant vert Apple Music.
   * **Notifications Windows** en direct.
   * **Réglages du système** (volume par application, luminosité, démarrage automatique).
   * **Tâches & Notes rapides**.
   * Minuteur / Pomodoro totalement désactivé pour garder une expérience épurée.

4. **Correction Multi-écrans & Plein écran :**
   * Calcul précis des coordonnées réelles sur votre écran principal sans décalage.
   * Désactivation du masquage intempestif : l'encoche reste toujours accessible même quand vos fenêtres sont maximisées.

---

## 🛠️ Structure du Projet

* **[`AppleDynamicIsland.exe`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/AppleDynamicIsland.exe)** : Binaire exécutable autonome optimisé (Release).
* **[`src/components/Pill/Pill.tsx`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/src/components/Pill/Pill.tsx)** : Composant React principal de l'encoche, animation des yeux et gestion des onglets.
* **[`src/components/Pill/animations.ts`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/src/components/Pill/animations.ts)** : Dimensions de l'encoche (`34px`), ressorts physiques et animations d'expansion.
* **[`src/components/Pill/themeTokens.ts`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/src/components/Pill/themeTokens.ts)** : Tokens graphiques (flou, transparence, bordures, ombres).
* **[`src-tauri/src/lib.rs`](file:///C:/Users/Hugo/.gemini/antigravity/scratch/pillar-custom/src-tauri/src/lib.rs)** : Moteur Rust de positionnement de la fenêtre, ancrage multi-écrans et gestion Windows Win32.

---

## 🔨 Recompilation (si vous modifiez le code)

```powershell
# 1. Compiler le frontend React
npm run build

# 2. Compiler l'exécutable Rust optimisé
& "$env:USERPROFILE\.cargo\bin\cargo.exe" build --release --manifest-path src-tauri/Cargo.toml

# 3. Copier le binaire mis à jour à la racine
Copy-Item src-tauri/target/release/pillar.exe AppleDynamicIsland.exe -Force
```
