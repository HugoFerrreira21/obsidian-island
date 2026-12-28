import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { useSpotifyPlayer } from "../../../hooks/useSpotifyPlayer";

export interface SpotifySettingsCardProps {
  spotifyPlayer: ReturnType<typeof useSpotifyPlayer>;
  spotifyClientIdInput: string;
  copiedRedirect: boolean;
  setSpotifyClientIdInput: Dispatch<SetStateAction<string>>;
  setCopiedRedirect: Dispatch<SetStateAction<boolean>>;
}

/**
 * Spotify Web API (PKCE OAuth) card — purely presentational.
 * spotifyClientIdInput/copiedRedirect states and their sync effect live in
 * SettingsPanel so they persist across category switches, as in the original.
 */
export function SpotifySettingsCard({
  spotifyPlayer,
  spotifyClientIdInput,
  copiedRedirect,
  setSpotifyClientIdInput,
  setCopiedRedirect,
}: SpotifySettingsCardProps) {
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  return (
    <div className="rounded-xl bg-emerald-500/[0.04] border border-emerald-500/15 p-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium text-white flex items-center gap-1.5">
            <span className="text-emerald-400">Spotify Web API</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide ${
                spotifyPlayer.state.connected
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                  : "bg-white/[0.06] text-white/45 border border-white/[0.08]"
              }`}
            >
              {spotifyPlayer.state.connected ? "Connecté" : "Non lié"}
            </span>
          </div>
          <div className="text-[10px] text-white/40 truncate">
            {spotifyPlayer.state.connected
              ? [
                  spotifyPlayer.state.accountName,
                  spotifyPlayer.state.deviceName,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Playlist, file d'attente, boucle & ❤️ actifs"
              : "Débloque playlist active, file d'attente, boucle & ❤️"}
          </div>
        </div>

        {spotifyPlayer.state.connected && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="spotify-refresh-btn"
              onClick={() => spotifyPlayer.refresh(true)}
              disabled={spotifyPlayer.isBusy}
              title="Rafraîchir l'état Spotify"
              className="px-2 py-1 rounded-md text-[10px] font-medium bg-white/[0.06] border border-white/[0.1] text-white/70 hover:text-white hover:bg-white/[0.12] transition-all cursor-pointer disabled:opacity-40"
            >
              ↻
            </button>
            <button
              type="button"
              data-testid="spotify-disconnect-btn"
              onClick={() => spotifyPlayer.disconnect()}
              disabled={spotifyPlayer.isBusy}
              className="px-2 py-1 rounded-md text-[10px] font-medium bg-red-500/15 border border-red-400/25 text-red-200 hover:bg-red-500/25 transition-all cursor-pointer disabled:opacity-40"
            >
              Délier
            </button>
          </div>
        )}
      </div>

      {!spotifyPlayer.state.connected && (
        <>
          <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.06]">
            <span className="text-[9.5px] font-mono text-white/60 truncate select-all">
              {spotifyPlayer.state.redirectUri || "http://127.0.0.1:43821/callback"}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="spotify-copy-redirect-btn"
                onClick={() => {
                  const uri =
                    spotifyPlayer.state.redirectUri ||
                    "http://127.0.0.1:43821/callback";
                  navigator.clipboard?.writeText(uri).catch(() => {});
                  setCopiedRedirect(true);
                  if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                  copyTimerRef.current = setTimeout(() => {
                    copyTimerRef.current = null;
                    setCopiedRedirect(false);
                  }, 1800);
                }}
                className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-white/[0.06] text-white/75 hover:bg-white/[0.12] cursor-pointer"
              >
                {copiedRedirect ? "Copié ✓" : "Copier URI"}
              </button>
              <button
                type="button"
                data-testid="spotify-dashboard-btn"
                onClick={() =>
                  spotifyPlayer.openUri("https://developer.spotify.com/dashboard")
                }
                className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 hover:bg-emerald-500/25 cursor-pointer"
              >
                Dashboard ↗
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              data-testid="spotify-client-id-input"
              value={spotifyClientIdInput}
              onChange={(e) => setSpotifyClientIdInput(e.target.value)}
              placeholder="Coller Spotify Client ID (32 caractères)..."
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-black/30 border border-white/[0.1] text-[10.5px] font-mono text-white placeholder-white/30 focus:outline-none focus:border-emerald-400/50"
            />
            <button
              type="button"
              data-testid="spotify-connect-btn"
              disabled={
                spotifyPlayer.isBusy || spotifyClientIdInput.trim().length < 10
              }
              onClick={() => spotifyPlayer.startAuth(spotifyClientIdInput.trim())}
              className="px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-emerald-500/25 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/35 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              {spotifyPlayer.isBusy ? "Connexion..." : "Connecter Spotify"}
            </button>
          </div>
        </>
      )}

      {(spotifyPlayer.error || spotifyPlayer.state.error) && (
        <div
          data-testid="spotify-error-banner"
          className="text-[10px] text-amber-300/90 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2 py-1 leading-snug"
        >
          {spotifyPlayer.error || spotifyPlayer.state.error}
        </div>
      )}
    </div>
  );
}
