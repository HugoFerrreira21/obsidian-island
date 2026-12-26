import { forwardRef, type MutableRefObject, type Ref } from "react";
import { motion } from "motion/react";
import { SpeciesEyes } from "../Pet/SpeciesEyes";
import { MediaIndicator } from "./modules/MediaModule";
import { useAudioLevel } from "../../hooks/useAudioLevel";
import type { DownloadActivityItem, PrivacyActivityState } from "../../hooks/useLiveActivities";
import type { PetSpeciesId } from "../../types/pet";

export interface PillCollapsedProps {
  time?: string;
  date?: string | null;
  showClock?: boolean;
  isHovering?: boolean;
  isPeeking?: boolean;
  isSleeping?: boolean;
  petSpecies?: PetSpeciesId;
  petName?: string | null;
  eyeGlance?: { x: number; y: number };
  isPetOutside?: boolean;
  isPetExploring?: boolean;
  onEyesClick?: () => void;
  onRecallPet?: () => void;
  /** Niveau audio imposé (tests/compat) — désactive l'abonnement interne s'il est fourni. */
  audioLevel?: number;
  /** Abonne ce composant aux events audio natifs pour ne pas re-rendre tout Pill. */
  audioLevelEnabled?: boolean;
  accentColor?: string;
  hasMediaPlaying?: boolean;
  isPlaying?: boolean;
  showMediaInIdle?: boolean;
  mediaTitle?: string | null;
  showMediaIndicator?: boolean;
  showNotificationIndicator?: boolean;
  unreadCount?: number;
  notificationCount?: number;
  privacy?: PrivacyActivityState;
  downloads?: DownloadActivityItem[];
  onToggleMicMute?: () => void;
  onOpenDownload?: (fullPath?: string) => void;
  toggleRef?: Ref<HTMLDivElement>;
  reducedMotion?: boolean;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(value);
  } else {
    (ref as MutableRefObject<T | null>).current = value;
  }
}

/**
 * Returns formatted notification badge text, capping at "99+" for overflows.
 */
export function getBadgeDisplay(unreadCount: number): string | null {
  if (unreadCount <= 0) return null;
  if (unreadCount > 99) return "99+";
  return String(unreadCount);
}

export function formatDownloadSpeedCompact(item: DownloadActivityItem): string {
  if (item.state === "completed") return "✓";
  const bps = item.bytes_per_sec;
  if (!Number.isFinite(bps) || bps <= 0) return "↓";
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)}M`;
  if (bps >= 1_000) return `${Math.round(bps / 1_000)}K`;
  return "↓";
}

export const PillCollapsed = forwardRef<HTMLDivElement, PillCollapsedProps>(function PillCollapsed(
  {
    time = "",
    date = null,
    showClock = true,
    isHovering = false,
    isPeeking = false,
    isSleeping = false,
    petSpecies = "cat",
    petName = null,
    eyeGlance = { x: 0, y: 0 },
    isPetOutside = false,
    isPetExploring = false,
    onEyesClick,
    onRecallPet,
    audioLevel,
    audioLevelEnabled = false,
    accentColor = "#EC4899",
    hasMediaPlaying,
    isPlaying,
    showMediaInIdle,
    mediaTitle,
    showMediaIndicator,
    showNotificationIndicator,
    unreadCount,
    notificationCount,
    privacy,
    downloads = [],
    onToggleMicMute,
    onOpenDownload,
    toggleRef,
    reducedMotion = false,
  },
  forwardedRef
) {
  // Abonnement audio local : les events « audio-level » ne re-rendent que
  // PillCollapsed (plus tout Pill). Désactivé si un niveau est imposé par prop
  // ou si la pill est repliée en mode peek (indicateur non visible).
  const liveAudioLevel = useAudioLevel(
    Boolean(audioLevelEnabled) && audioLevel === undefined && !isPeeking
  );
  const effectiveAudioLevel = audioLevel ?? liveAudioLevel;
  const effectiveUnreadCount = unreadCount ?? notificationCount ?? 0;
  const badgeText =
    showNotificationIndicator !== false ? getBadgeDisplay(effectiveUnreadCount) : null;
  const effectiveIsPlaying = Boolean(isPlaying ?? hasMediaPlaying ?? showMediaInIdle);
  const shouldShowMedia = effectiveIsPlaying && showMediaIndicator !== false;
  const showPrivacy = Boolean(privacy && (privacy.mic_active || privacy.cam_active));
  const activeDownload = downloads.length > 0 ? downloads[0] : null;
  const privacyTitle = privacy?.mic_active
    ? `${privacy.mic_muted ? "Micro coupé" : "Micro actif"} (${privacy.mic_apps.join(", ") || "App"}) — Cliquer pour basculer muet`
    : `Caméra active (${privacy?.cam_apps.join(", ") || "App"})`;
  const privacyAriaLabel = privacy?.mic_active
    ? privacy.mic_muted
      ? "Micro coupé, cliquer pour réactiver"
      : "Micro actif, cliquer pour couper"
    : `Caméra active (${privacy?.cam_apps.join(", ") || "App"})`;
  const privacyIndicators = privacy && (
    <>
      {privacy.mic_active && (
        <span
          data-testid="live-mic-indicator"
          className={`w-[7px] h-[7px] rounded-full ${
            privacy.mic_muted
              ? "bg-rose-500 ring-1 ring-rose-300/70"
              : "bg-amber-400 animate-pulse"
          }`}
        />
      )}
      {privacy.cam_active && (
        <span
          data-testid="live-cam-indicator"
          className="w-[7px] h-[7px] rounded-full bg-emerald-400 animate-pulse"
        />
      )}
    </>
  );

  if (isPeeking) {
    return (
      <motion.div
        key="peek-pill-content"
        data-testid="pill-auto-peek-strip"
        ref={(node) => {
          assignRef(forwardedRef, node);
          assignRef(toggleRef, node);
        }}
        className="absolute inset-0 w-full h-full flex items-center justify-center pointer-events-none select-none px-3"
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.9 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reducedMotion ? 0.08 : 0.2 }}
      >
        <div
          className="w-full h-[2.5px] rounded-full"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${accentColor} 50%, transparent 100%)`,
            boxShadow: `0 0 8px ${accentColor}`,
          }}
        />
      </motion.div>
    );
  }

  return (
    <motion.div
      key="idle-pill-content"
      ref={(node) => {
        assignRef(forwardedRef, node);
        assignRef(toggleRef, node);
      }}
      className="absolute inset-0 w-full h-full flex items-center justify-between pointer-events-none select-none px-3.5 gap-1.5"
      style={{ transformOrigin: "top center" }}
      initial={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.75, y: -6, filter: "blur(4px)" }
      }
      animate={
        reducedMotion
          ? { opacity: 1 }
          : {
              opacity: 1,
              scale: 1,
              y: 0,
              filter: "blur(0px)",
              transition: {
                type: "spring",
                stiffness: 280,
                damping: 22,
                mass: 0.8,
                delay: 0.18,
              },
            }
      }
      exit={
        reducedMotion
          ? { opacity: 0 }
          : {
              opacity: 0,
              scale: 0.75,
              y: -4,
              filter: "blur(4px)",
              transition: {
                duration: 0.14,
                ease: [0.32, 0.72, 0, 1],
              },
            }
      }
    >
      {/* Left slot: Always-visible clickable Animal Eyes + optional outside badge + Privacy */}
      <div className="flex items-center justify-start gap-1.5 min-w-[32px] h-full flex-shrink-0">
        <div className="flex items-center justify-start min-w-[28px] h-full flex-shrink-0 gap-1">
          <button
            type="button"
            data-testid="pill-pet-eyes-btn"
            className="pointer-events-auto flex items-center justify-center px-1 py-0.5 rounded-full hover:bg-pink-500/12 active:scale-95 transition-all cursor-pointer"
            title={
              petName
                ? `Ouvrir ${petName} (vue compagnon)`
                : "Ouvrir ton compagnon Sakura"
            }
            aria-label={
              petName
                ? `Yeux de ${petName} — ouvrir la vue animal`
                : "Ouvrir la vue animal"
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onEyesClick?.();
            }}
          >
            <SpeciesEyes
              species={petSpecies}
              glance={eyeGlance}
              isHovering={isHovering}
              isSleeping={isSleeping}
              isOutside={isPetOutside}
              isExploring={isPetExploring}
              audioLevel={effectiveAudioLevel}
              reducedMotion={reducedMotion}
            />
          </button>

          {isPetOutside && onRecallPet && (
            <button
              type="button"
              data-testid="pill-quick-recall-btn"
              className="pointer-events-auto px-1.5 h-[17px] rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[9px] font-bold text-emerald-700 cursor-pointer transition-colors"
              title={isPetExploring ? "Rappeler immédiatement d'expédition" : "Remettre l'animal dans l'app"}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRecallPet();
              }}
            >
              {isPetExploring ? "↩" : "🏠"}
            </button>
          )}
        </div>

        {showPrivacy && privacy && (
          privacy.mic_active ? (
            <button
              type="button"
              data-testid="live-privacy-badge"
              className="pointer-events-auto flex items-center gap-1 px-1.5 h-[18px] rounded-full bg-pink-500/10 hover:bg-pink-500/20 border border-pink-300/40 transition-colors cursor-pointer"
              title={privacyTitle}
              aria-label={privacyAriaLabel}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleMicMute?.();
              }}
            >
              {privacyIndicators}
            </button>
          ) : (
            <div
              data-testid="live-privacy-badge"
              role="status"
              className="pointer-events-auto flex items-center gap-1 px-1.5 h-[18px] rounded-full bg-pink-500/10 border border-pink-300/40"
              title={privacyTitle}
              aria-label={privacyAriaLabel}
            >
              {privacyIndicators}
            </div>
          )
        )}
      </div>

      {/* Center slot: Clean Sakura Time */}
      <div className="flex items-center justify-center flex-1 h-full min-w-0">
        {showClock && (
          <div
            data-testid="idle-clock"
            className="flex flex-col items-center justify-center min-w-0 leading-none"
          >
            <span
              className="text-[13px] font-semibold tracking-[-0.02em] text-[#2A1823] tabular-nums"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {time}
            </span>
            {date && (
              <span
                data-testid="idle-clock-date"
                className="mt-0.5 text-[8px] font-medium text-[#6B4A5F] leading-none truncate max-w-[72px]"
              >
                {date}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Right slot: Equalizer (when playing) + Download badge + Notification badge or Sakura blossom dot */}
      <div className="flex items-center justify-end gap-1.5 min-w-[32px] h-full flex-shrink-0">
        {shouldShowMedia && (
          <div className="flex items-center gap-1">
            {isHovering && mediaTitle && (
              <span
                data-testid="collapsed-track-preview"
                className="max-w-[78px] truncate text-[10px] font-medium text-[#5A354D]"
              >
                {mediaTitle}
              </span>
            )}
            <MediaIndicator isPlaying={true} color={accentColor} audioLevel={effectiveAudioLevel} />
          </div>
        )}

        {activeDownload && (
          <button
            type="button"
            data-testid="live-download-badge"
            className={`pointer-events-auto flex items-center gap-1 px-1.5 h-[18px] rounded-full border text-[10px] font-semibold tabular-nums cursor-pointer transition-colors ${
              activeDownload.state === "completed"
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 hover:bg-emerald-500/25"
                : "bg-sky-500/15 border-sky-500/35 text-sky-700 hover:bg-sky-500/25"
            }`}
            title={`${activeDownload.file_name} — Cliquer pour ouvrir`}
            aria-label={`Téléchargement : ${activeDownload.file_name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDownload?.(activeDownload.full_path);
            }}
          >
            {activeDownload.state !== "completed" && (
              <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-sky-500 border-t-transparent animate-spin" />
            )}
            <span>{formatDownloadSpeedCompact(activeDownload)}</span>
          </button>
        )}

        {!shouldShowMedia && (
          <div className="flex items-center justify-end w-[26px] h-full flex-shrink-0">
            {badgeText ? (
              <span
                data-testid="collapsed-notification-badge"
                className="px-1.5 min-w-[16px] h-[15px] bg-pink-500 rounded-full text-[10px] text-white font-semibold flex items-center justify-center tabular-nums shadow-sm"
                aria-label={`${effectiveUnreadCount} notifications`}
              >
                {badgeText}
              </span>
            ) : (
              <span
                className="w-[9px] h-[9px] rounded-full relative flex items-center justify-center"
                style={{
                  background: "radial-gradient(circle at 35% 35%, #F9A8D4 0%, #EC4899 80%)",
                  boxShadow: "0 0 6px rgba(236, 72, 153, 0.45)",
                }}
              >
                <span className="w-[3px] h-[3px] rounded-full bg-white/90" />
              </span>
            )}
          </div>
        )}

        {shouldShowMedia && badgeText && (
          <span
            data-testid="collapsed-notification-badge"
            className="px-1.5 min-w-[16px] h-[15px] bg-pink-500 rounded-full text-[10px] text-white font-semibold flex items-center justify-center tabular-nums shadow-sm"
            aria-label={`${effectiveUnreadCount} notifications`}
          >
            {badgeText}
          </span>
        )}
      </div>
    </motion.div>
  );
});
