// =============================================================================
// Crisp Apple-style Transport Icons
// =============================================================================

export function RepeatIcon({ mode }: { mode: "none" | "track" | "list" }) {
  return (
    <div className="relative flex items-center justify-center">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="17 1 21 5 17 9" />
        <path d="M3 11V9a4 4 0 0 1 4-4h14" />
        <polyline points="7 23 3 19 7 15" />
        <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      </svg>
      {mode === "track" && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[11px] h-[11px] px-0.5 rounded-full bg-[#1ED760] text-black font-extrabold text-[7.5px] leading-none flex items-center justify-center shadow-sm">
          1
        </span>
      )}
    </div>
  );
}

export function ShuffleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 3 21 3 21 8" />
      <line x1="4" y1="20" x2="21" y2="3" />
      <polyline points="21 16 21 21 16 21" />
      <line x1="15" y1="15" x2="21" y2="21" />
      <line x1="4" y1="4" x2="9" y2="9" />
    </svg>
  );
}
