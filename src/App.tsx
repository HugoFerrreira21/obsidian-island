import { useEffect } from "react";
import { motion } from "motion/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pill } from "./components/Pill/Pill";
import { SettingsWindow } from "./components/SettingsWindow/SettingsWindow";
import { isTauriAvailable, tauriInvoke } from "./lib/tauri";

export function isSettingsWindowMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const win = window as unknown as {
      __OBSIDIAN_ISLAND_WINDOW__?: string;
      __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } };
    };
    if (win.__OBSIDIAN_ISLAND_WINDOW__ === "settings") {
      return true;
    }
    if (win.__TAURI_INTERNALS__?.metadata?.currentWindow?.label === "settings") {
      return true;
    }
    if (isTauriAvailable() && getCurrentWindow().label === "settings") {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    return params.get("window") === "settings";
  } catch {
    return false;
  }
}

function App() {
  const isSettingsWin = isSettingsWindowMode();

  // Position main Dynamic Island window on mount and handle display changes
  useEffect(() => {
    if (isSettingsWin) return;
    const positionWindow = () => tauriInvoke("position_window");
    positionWindow();

    // Reposition when window regains focus (handles monitor switches)
    const handleFocus = () => {
      positionWindow();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("focus", handleFocus);
    };
  }, [isSettingsWin]);

  if (isSettingsWin) {
    return <SettingsWindow />;
  }

  return (
    <>
      <motion.div
        className="w-full h-screen flex items-start justify-center pt-0"
        style={{ minHeight: "100vh", overflow: "visible" }}
        animate={{ y: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 30 }}
      >
        <Pill />
      </motion.div>
    </>
  );
}

export default App;
