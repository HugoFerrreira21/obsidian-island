import { useEffect } from "react";
import { motion } from "motion/react";
import { Pill } from "./components/Pill/Pill";
import { tauriInvoke } from "./lib/tauri";

function App() {
  // Position window on mount and handle display changes
  useEffect(() => {
    const positionWindow = () => tauriInvoke("position_window");
    positionWindow();

    // Listen for display/resolution changes
    const handleResize = () => {
      positionWindow();
    };

    // Reposition when window regains focus (handles monitor switches)
    const handleFocus = () => {
      positionWindow();
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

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
