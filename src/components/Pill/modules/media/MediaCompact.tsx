import type { MediaInfo } from "../../../../hooks/useMediaSession";
import { MediaIndicator } from "./MediaIndicator";

// =============================================================================
// Media Compact View (for idle/hover state)
// =============================================================================

interface MediaCompactProps {
  media: MediaInfo;
  onPlayPause?: () => void;
}

export function MediaCompact({ media, onPlayPause }: MediaCompactProps) {
  return (
    <div className="flex items-center gap-2 px-1 cursor-pointer" onClick={onPlayPause}>
      <MediaIndicator isPlaying={media.isPlaying} />
      <span className="text-[12px] text-white/90 truncate max-w-[80px]">
        {media.title || "Inconnu"}
      </span>
    </div>
  );
}
