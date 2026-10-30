import { motion, AnimatePresence } from "motion/react";
import { useMemo, useCallback } from "react";
import type { SystemNotification } from "../../../hooks/useNotifications";
import {
  notificationAnimations,
  microInteractions,
  PILL_DURATION_FAST,
  gpuLayerHints,
  prefersReducedMotion,
} from "../animations";

// =============================================================================
// Types
// =============================================================================

export type NotificationPhase = "idle" | "incoming" | "absorbing" | "showing";

interface AppVisuals {
  hex: string;
  rgb: string;
  gradient: string;
  solid: string;
  iconType: "chat" | "mail" | "browser" | "music" | "code" | "bell";
}

// =============================================================================
// App Theme & Icon Resolver (Apple-style per-app tinting)
// =============================================================================

const hashString = (str: string): number => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
};

const fallbackPalettes: Array<Omit<AppVisuals, "iconType">> = [
  { hex: "#3b82f6", rgb: "59, 130, 246", gradient: "from-blue-500/35 to-blue-600/20", solid: "bg-blue-500" },
  { hex: "#22c55e", rgb: "34, 197, 94", gradient: "from-emerald-500/35 to-emerald-600/20", solid: "bg-emerald-500" },
  { hex: "#a855f7", rgb: "168, 85, 247", gradient: "from-purple-500/35 to-purple-600/20", solid: "bg-purple-500" },
  { hex: "#ec4899", rgb: "236, 72, 153", gradient: "from-pink-500/35 to-pink-600/20", solid: "bg-pink-500" },
  { hex: "#f97316", rgb: "249, 115, 22", gradient: "from-orange-500/35 to-orange-600/20", solid: "bg-orange-500" },
  { hex: "#06b6d4", rgb: "6, 182, 212", gradient: "from-cyan-500/35 to-cyan-600/20", solid: "bg-cyan-500" },
];

const visualsCache = new Map<string, AppVisuals>();

function getAppVisuals(appName: string): AppVisuals {
  const key = appName || "Système";
  const cached = visualsCache.get(key);
  if (cached) return cached;

  const lower = key.toLowerCase();
  let result: AppVisuals;

  if (lower.includes("discord")) {
    result = {
      hex: "#818cf8",
      rgb: "129, 140, 248",
      gradient: "from-indigo-500/40 to-indigo-600/20",
      solid: "bg-indigo-500",
      iconType: "chat",
    };
  } else if (lower.includes("whatsapp")) {
    result = {
      hex: "#34d399",
      rgb: "52, 211, 153",
      gradient: "from-emerald-500/40 to-emerald-600/20",
      solid: "bg-emerald-500",
      iconType: "chat",
    };
  } else if (lower.includes("telegram") || lower.includes("signal") || lower.includes("messages")) {
    result = {
      hex: "#38bdf8",
      rgb: "56, 189, 248",
      gradient: "from-sky-500/40 to-sky-600/20",
      solid: "bg-sky-500",
      iconType: "chat",
    };
  } else if (lower.includes("slack") || lower.includes("teams")) {
    result = {
      hex: "#a78bfa",
      rgb: "167, 139, 250",
      gradient: "from-violet-500/40 to-violet-600/20",
      solid: "bg-violet-500",
      iconType: "chat",
    };
  } else if (lower.includes("mail") || lower.includes("outlook") || lower.includes("thunderbird") || lower.includes("gmail")) {
    result = {
      hex: "#60a5fa",
      rgb: "96, 165, 250",
      gradient: "from-blue-500/40 to-blue-600/20",
      solid: "bg-blue-500",
      iconType: "mail",
    };
  } else if (lower.includes("spotify") || lower.includes("music") || lower.includes("itunes")) {
    result = {
      hex: "#4ade80",
      rgb: "74, 222, 128",
      gradient: "from-green-500/40 to-green-600/20",
      solid: "bg-green-500",
      iconType: "music",
    };
  } else if (lower.includes("chrome") || lower.includes("edge") || lower.includes("firefox") || lower.includes("brave") || lower.includes("arc")) {
    result = {
      hex: "#38bdf8",
      rgb: "56, 189, 248",
      gradient: "from-cyan-500/35 to-blue-600/20",
      solid: "bg-sky-500",
      iconType: "browser",
    };
  } else if (lower.includes("code") || lower.includes("cursor") || lower.includes("terminal") || lower.includes("git")) {
    result = {
      hex: "#60a5fa",
      rgb: "96, 165, 250",
      gradient: "from-blue-500/35 to-indigo-600/20",
      solid: "bg-blue-500",
      iconType: "code",
    };
  } else {
    const palette = fallbackPalettes[hashString(key) % fallbackPalettes.length];
    result = { ...palette, iconType: "bell" };
  }

  if (visualsCache.size > 120) visualsCache.clear();
  visualsCache.set(key, result);
  return result;
}

function AppGlyph({ appName, visuals, size = "md" }: { appName: string; visuals: AppVisuals; size?: "sm" | "md" }) {
  const iconSize = size === "sm" ? 14 : 16;

  switch (visuals.iconType) {
    case "chat":
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
        </svg>
      );
    case "mail":
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <rect width="20" height="16" x="2" y="4" rx="3" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </svg>
      );
    case "browser":
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="2" x2="22" y1="12" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
      );
    case "music":
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      );
    case "code":
      return (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    default: {
      const initial = (appName || "N").trim().charAt(0).toUpperCase();
      return (
        <span className={`${size === "sm" ? "text-[12px]" : "text-[14px]"} font-bold text-white uppercase tracking-tight`}>
          {initial}
        </span>
      );
    }
  }
}

export function formatRelativeTimeFr(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 45_000) return "à l'instant";
  if (diff < 3_600_000) return `il y a ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `il y a ${Math.floor(diff / 3_600_000)} h`;
  if (diff < 172_800_000) return "hier";
  return new Date(timestamp).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

// =============================================================================
// Notification Indicator (Kept for compatibility)
// =============================================================================

interface NotificationIndicatorProps {
  count: number;
  appName: string;
  isNew?: boolean;
  layoutId?: string;
}

export function NotificationIndicator({
  count,
  appName,
  isNew = false,
  layoutId = "notification-badge",
}: NotificationIndicatorProps) {
  if (count === 0) return null;
  const visuals = getAppVisuals(appName);

  return (
    <motion.div
      {...(layoutId != null ? { layoutId } : {})}
      className="flex items-center gap-1"
      initial={notificationAnimations.badge.initial}
      animate={{
        ...notificationAnimations.badge.animate,
        ...(isNew ? { scale: [1, 1.15, 1] } : {}),
      }}
      exit={notificationAnimations.badge.exit}
      transition={notificationAnimations.spring}
    >
      <div className={`w-5 h-5 rounded-full ${visuals.solid} flex items-center justify-center text-white`}>
        <AppGlyph appName={appName} visuals={visuals} size="sm" />
      </div>
      <div className="bg-red-500 rounded-full px-1.5 min-w-[20px] h-[20px] flex items-center justify-center">
        <span className="text-[11px] text-white font-medium">{count > 9 ? "9+" : count}</span>
      </div>
    </motion.div>
  );
}

// =============================================================================
// Inline Island Notification Banner (Direct Morphing inside the Pill)
// =============================================================================

interface NotificationToastProps {
  notification: SystemNotification | null;
  onDismiss: () => void;
  onActivate?: (id: number) => void;
  phase?: NotificationPhase;
}

export function NotificationToast({
  notification,
  onDismiss,
  onActivate,
  phase = "incoming",
}: NotificationToastProps) {
  if (!notification || phase !== "incoming") return null;

  const visuals = getAppVisuals(notification.appName);

  return (
    <motion.div
      key={`island-notif-${notification.id}`}
      className="absolute inset-0 w-full h-full flex items-center gap-3 px-3.5 py-2.5 select-none cursor-pointer overflow-hidden rounded-[inherit]"
      style={{ width: "100%", height: "100%" }}
      initial={{ opacity: 0, scale: 0.92, filter: "blur(6px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, scale: 0.9, filter: "blur(6px)" }}
      transition={{ type: "spring", stiffness: 420, damping: 30, mass: 0.7 }}
      onClick={(e) => {
        e.stopPropagation();
        onActivate?.(notification.id);
        onDismiss();
      }}
      role="button"
      tabIndex={0}
      aria-label={`Notification de ${notification.appName}: ${notification.title}. Cliquer pour ouvrir.`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onActivate?.(notification.id);
          onDismiss();
        } else if (e.key === "Escape" || e.key === "Delete") {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
    >
      {/* Ambient radial glow from left icon */}
      <div
        className="absolute -left-6 top-1/2 -translate-y-1/2 w-28 h-28 rounded-full pointer-events-none"
        style={{
          background: `radial-gradient(circle, rgba(${visuals.rgb}, 0.22) 0%, transparent 70%)`,
        }}
      />

      {/* App Icon Badge */}
      <motion.div
        className={`relative w-10 h-10 rounded-[14px] bg-gradient-to-br ${visuals.gradient} flex items-center justify-center flex-shrink-0 text-white`}
        style={{
          border: `1px solid rgba(${visuals.rgb}, 0.35)`,
        }}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 26, delay: 0.04 }}
      >
        <AppGlyph appName={notification.appName} visuals={visuals} size="md" />
      </motion.div>

      {/* Notification Text */}
      <div className="flex-1 min-w-0 flex flex-col justify-center">
        <div className="flex items-center gap-1.5">
          <span
            className="text-[11px] font-semibold tracking-tight truncate max-w-[140px]"
            style={{ color: visuals.hex }}
          >
            {notification.appName || "Application"}
          </span>
          <span className="text-white/25 text-[10px]">•</span>
          <span className="text-white/45 text-[10px] font-medium flex-shrink-0">maintenant</span>
        </div>

        <h4
          className="text-white text-[13px] font-semibold truncate leading-tight mt-0.5"
          title={notification.title || undefined}
        >
          {notification.title || "Nouvelle notification"}
        </h4>

        {notification.body && (
          <p
            className="text-white/65 text-[11.5px] truncate leading-snug mt-0.5"
            title={notification.body}
          >
            {notification.body}
          </p>
        )}
      </div>

      {/* Dismiss (×) button */}
      <motion.button
        type="button"
        className="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] flex items-center justify-center text-white/50 hover:text-white transition-colors flex-shrink-0"
        aria-label="Ignorer la notification"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            onDismiss();
          }
        }}
        {...microInteractions.icon}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </motion.button>

      {/* Subtle bottom progress bar */}
      <motion.div
        className="absolute bottom-0 left-4 right-4 h-[2px] rounded-full pointer-events-none"
        style={{
          transformOrigin: "left",
          background: `linear-gradient(90deg, rgba(${visuals.rgb}, 0.75), rgba(${visuals.rgb}, 0.15))`,
        }}
        initial={{ scaleX: 1 }}
        animate={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
        transition={prefersReducedMotion ? { duration: 0 } : { duration: 3.5, ease: "linear" }}
      />
    </motion.div>
  );
}

// =============================================================================
// Notification Card (iOS / macOS Frosted Glass Card for Expanded Tab)
// =============================================================================

interface NotificationCardProps {
  notification: SystemNotification;
  onDismiss: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
}

export function NotificationCard({ notification, onDismiss, onActivate }: NotificationCardProps) {
  const formattedTime = useMemo(
    () => formatRelativeTimeFr(notification.timestamp),
    [notification.timestamp]
  );
  const visuals = useMemo(() => getAppVisuals(notification.appName), [notification.appName]);

  const handleActivate = useCallback(() => {
    onActivate?.(notification.id);
  }, [onActivate, notification.id]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
      transition={{ duration: PILL_DURATION_FAST }}
      className="relative flex-shrink-0 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] active:scale-[0.99] border border-white/[0.09] px-3 py-2.5 transition-all group cursor-pointer overflow-hidden select-none"
      style={{
        ...gpuLayerHints.transformAndOpacity,
      }}
      onClick={handleActivate}
      role="button"
      tabIndex={0}
      aria-label={`${notification.appName}: ${notification.title || "Notification"}. ${notification.body || ""}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleActivate();
        } else if (e.key === "Delete" || e.key === "Escape") {
          e.preventDefault();
          void onDismiss(notification.id);
        }
      }}
    >
      <div className="relative flex items-start gap-2.5">
        {/* App Icon */}
        <div
          className={`w-8 h-8 rounded-xl bg-gradient-to-br ${visuals.gradient} flex items-center justify-center flex-shrink-0 text-white mt-0.5`}
          style={{
            border: `1px solid rgba(${visuals.rgb}, 0.3)`,
          }}
        >
          <AppGlyph appName={notification.appName} visuals={visuals} size="sm" />
        </div>

        {/* Text body */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-semibold tracking-tight truncate"
              style={{ color: visuals.hex }}
              title={notification.appName}
            >
              {notification.appName || "Application"}
            </span>
            <span className="text-white/40 text-[10px] font-medium tabular-nums flex-shrink-0 group-hover:opacity-0 transition-opacity">
              {formattedTime}
            </span>
          </div>

          <h4
            className="text-white/95 text-[12.5px] font-semibold truncate mt-0.5 leading-snug"
            title={notification.title || undefined}
          >
            {notification.title || "Notification"}
          </h4>

          {notification.body && (
            <p
              className="text-white/65 text-[11.5px] line-clamp-2 mt-0.5 leading-relaxed"
              title={notification.body}
            >
              {notification.body}
            </p>
          )}
        </div>

        {/* Hover dismiss button (top-right) */}
        <motion.button
          type="button"
          className="absolute right-0 top-0 w-6 h-6 rounded-full bg-white/[0.08] hover:bg-white/[0.2] border border-white/[0.1] flex items-center justify-center text-white/60 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all"
          aria-label="Supprimer la notification"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            void onDismiss(notification.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              void onDismiss(notification.id);
            }
          }}
          {...microInteractions.icon}
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </motion.button>
      </div>
    </motion.div>
  );
}

// =============================================================================
// Notifications List (Chronological iOS / macOS Notification Center)
// =============================================================================

interface NotificationsListProps {
  notifications: SystemNotification[];
  hasAccess: boolean;
  onDismiss: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
}

export function NotificationsList({
  notifications,
  hasAccess,
  onDismiss,
  onActivate,
}: NotificationsListProps) {
  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
        <div className="w-10 h-10 rounded-2xl bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-white/60 mb-2.5">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </div>
        <span className="text-white/90 text-[13px] font-medium">Accès aux notifications requis</span>
        <span className="text-white/50 text-[11px] mt-1 max-w-[240px] leading-relaxed">
          Activez l'accès dans les Paramètres Windows → Confidentialité → Notifications.
        </span>
      </div>
    );
  }

  if (notifications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-9 px-4 text-center select-none">
        <div className="w-10 h-10 rounded-2xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-white/45 mb-2.5">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </div>
        <span className="text-white/85 text-[13px] font-medium">Aucune notification</span>
        <span className="text-white/45 text-[11px] mt-0.5">Vous êtes à jour</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto pr-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      <AnimatePresence mode="popLayout">
        {notifications.map((notification) => (
          <NotificationCard
            key={notification.id}
            notification={notification}
            onDismiss={onDismiss}
            onActivate={onActivate}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
