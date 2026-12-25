import { motion, AnimatePresence } from "motion/react";
import { forwardRef, useMemo, useCallback, useState, useEffect, type CSSProperties } from "react";
import type { SystemNotification } from "../../../hooks/useNotifications";
import {
  createMicroInteractions,
  createNotificationAnimations,
  getPillDurations,
  gpuLayerHints,
} from "../animations";

// =============================================================================
// Types
// =============================================================================

export type NotificationPhase = "idle" | "incoming" | "absorbing" | "showing";

export interface AppVisuals {
  hex: string;
  rgb: string;
  gradient: string;
  solid: string;
  iconType:
    | "antigravity"
    | "discord"
    | "whatsapp"
    | "telegram"
    | "spotify"
    | "steam"
    | "windows"
    | "chat"
    | "mail"
    | "browser"
    | "music"
    | "code"
    | "bell";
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

/** Splits a display name or AUMID into lowercase alphanumeric tokens. */
function tokenizeAppIdentity(value: string): Set<string> {
  const tokens = new Set<string>();
  for (const token of value.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (token) tokens.add(token);
  }
  return tokens;
}

export function getAppVisuals(appName: string, aumid?: string): AppVisuals {
  const key = appName || "Système";
  const cacheKey = aumid ? `${key}::${aumid}` : key;
  const cached = visualsCache.get(cacheKey);
  if (cached) return cached;

  const nameTokens = tokenizeAppIdentity(key);
  const aumidTokens = aumid ? tokenizeAppIdentity(aumid) : null;
  // Exact token matching only (display name or AUMID): substring matching
  // caused collisions such as "arc" in "Search", "edge" in "Knowledge" and
  // "git" in "Digital".
  const matches = (...tokens: string[]): boolean =>
    tokens.some(
      (token) => nameTokens.has(token) || (aumidTokens !== null && aumidTokens.has(token))
    );
  let result: AppVisuals;

  if (matches("antigravity", "gemini")) {
    result = {
      hex: "#c084fc",
      rgb: "192, 132, 252",
      gradient: "from-purple-500/40 via-indigo-500/35 to-cyan-500/30",
      solid: "bg-purple-500",
      iconType: "antigravity" as const,
    };
  } else if (matches("discord")) {
    result = {
      hex: "#5865F2",
      rgb: "88, 101, 242",
      gradient: "from-indigo-500/45 to-indigo-600/25",
      solid: "bg-[#5865F2]",
      iconType: "discord" as const,
    };
  } else if (matches("whatsapp")) {
    result = {
      hex: "#25D366",
      rgb: "37, 211, 102",
      gradient: "from-emerald-500/45 to-emerald-600/25",
      solid: "bg-[#25D366]",
      iconType: "whatsapp" as const,
    };
  } else if (matches("telegram")) {
    result = {
      hex: "#229ED9",
      rgb: "34, 158, 217",
      gradient: "from-sky-500/45 to-sky-600/25",
      solid: "bg-[#229ED9]",
      iconType: "telegram" as const,
    };
  } else if (matches("spotify", "deezer")) {
    result = {
      hex: "#1DB954",
      rgb: "29, 185, 84",
      gradient: "from-green-500/45 to-green-600/25",
      solid: "bg-[#1DB954]",
      iconType: "spotify" as const,
    };
  } else if (matches("steam")) {
    result = {
      hex: "#38bdf8",
      rgb: "56, 189, 248",
      gradient: "from-slate-700/60 to-sky-600/30",
      solid: "bg-sky-600",
      iconType: "steam" as const,
    };
  } else if (matches("windows", "système", "system", "defender")) {
    result = {
      hex: "#0078D4",
      rgb: "0, 120, 212",
      gradient: "from-blue-500/45 to-cyan-600/25",
      solid: "bg-[#0078D4]",
      iconType: "windows" as const,
    };
  } else if (matches("signal", "messages")) {
    result = {
      hex: "#38bdf8",
      rgb: "56, 189, 248",
      gradient: "from-sky-500/40 to-sky-600/20",
      solid: "bg-sky-500",
      iconType: "chat",
    };
  } else if (matches("slack", "teams")) {
    result = {
      hex: "#a78bfa",
      rgb: "167, 139, 250",
      gradient: "from-violet-500/40 to-violet-600/20",
      solid: "bg-violet-500",
      iconType: "chat",
    };
  } else if (matches("mail", "outlook", "thunderbird", "gmail")) {
    result = {
      hex: "#60a5fa",
      rgb: "96, 165, 250",
      gradient: "from-blue-500/40 to-blue-600/20",
      solid: "bg-blue-500",
      iconType: "mail",
    };
  } else if (matches("chrome", "edge", "firefox", "brave", "arc")) {
    result = {
      hex: "#38bdf8",
      rgb: "56, 189, 248",
      gradient: "from-cyan-500/35 to-blue-600/20",
      solid: "bg-sky-500",
      iconType: "browser",
    };
  } else if (matches("code", "cursor", "terminal", "git", "github", "powershell")) {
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
  visualsCache.set(cacheKey, result);
  return result;
}

function AppInitial({
  appName,
  visuals,
  className,
}: {
  appName: string;
  visuals: AppVisuals;
  className: string;
}) {
  const initial = Array.from(appName.trim())[0]?.toLocaleUpperCase() || "?";
  return (
    <span
      data-testid="notification-app-initial"
      aria-hidden="true"
      className={`flex items-center justify-center font-bold leading-none text-white ${className}`}
      style={{ textShadow: `0 1px 8px rgba(${visuals.rgb}, 0.45)` }}
    >
      {initial}
    </span>
  );
}

const SAFE_NOTIFICATION_ICON = /^data:image\/(?:png|jpeg|gif|bmp);base64,[a-z0-9+/=]+$/i;

function getNotificationTint(visuals: AppVisuals, intense = false): string {
  const startAlpha = intense ? 0.24 : 0.16;
  const endAlpha = intense ? 0.08 : 0.045;
  return `linear-gradient(135deg, rgba(${visuals.rgb}, ${startAlpha}) 0%, rgba(${visuals.rgb}, ${endAlpha}) 62%, rgba(255, 255, 255, 0.025) 100%)`;
}

interface NotificationIconProps {
  icon?: string;
  appName: string;
  visuals: AppVisuals;
  badgeClassName: string;
  badgeStyle?: CSSProperties;
  initialClassName: string;
  imageClassName: string;
}

function NotificationIcon({
  icon,
  appName,
  visuals,
  badgeClassName,
  badgeStyle,
  initialClassName,
  imageClassName,
}: NotificationIconProps) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);

  useEffect(() => {
    setFailedIcon(null);
  }, [icon]);

  if (icon && failedIcon !== icon && SAFE_NOTIFICATION_ICON.test(icon)) {
    return (
      <img
        data-testid="notification-native-icon"
        src={icon}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`${imageClassName} object-contain pointer-events-none select-none`}
        onError={() => setFailedIcon(icon)}
      />
    );
  }

  return (
    <span
      className={`flex items-center justify-center ${badgeClassName}`}
      style={badgeStyle}
    >
      <AppInitial
        appName={appName}
        visuals={visuals}
        className={initialClassName}
      />
    </span>
  );
}

export function formatRelativeTimeFr(timestamp: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  if (diff < 45_000) return "à l'instant";
  if (diff < 3_600_000) return `il y a ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `il y a ${Math.floor(diff / 3_600_000)} h`;
  if (diff < 172_800_000) return "hier";
  return new Date(timestamp).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/**
 * Slow clock tick so relative times re-render periodically instead of being
 * memoized forever on the notification timestamp alone.
 */
export function useClockTick(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(interval);
  }, [intervalMs]);
  return now;
}

// =============================================================================
// Notification Indicator (Kept for compatibility)
// =============================================================================

interface NotificationIndicatorProps {
  count: number;
  appName: string;
  icon?: string;
  isNew?: boolean;
  layoutId?: string;
  reducedMotion?: boolean;
}

export function NotificationIndicator({
  count,
  appName,
  icon,
  isNew = false,
  layoutId = "notification-badge",
  reducedMotion = false,
}: NotificationIndicatorProps) {
  const animations = useMemo(() => createNotificationAnimations(reducedMotion), [reducedMotion]);
  if (count === 0) return null;
  const visuals = getAppVisuals(appName);

  return (
    <motion.div
      {...(layoutId != null ? { layoutId } : {})}
      className="flex items-center gap-1"
      initial={animations.badge.initial}
      animate={{
        ...animations.badge.animate,
        ...(isNew ? { scale: [1, 1.15, 1] } : {}),
      }}
      exit={animations.badge.exit}
      transition={animations.spring}
    >
      <div className="w-5 h-5 flex items-center justify-center text-white">
        <NotificationIcon
          icon={icon}
          appName={appName}
          visuals={visuals}
          badgeClassName={`w-5 h-5 rounded-full ${visuals.solid}`}
          initialClassName="text-[9px]"
          imageClassName="w-3.5 h-3.5"
        />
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
  reducedMotion?: boolean;
}

export const NotificationToast = forwardRef<HTMLDivElement, NotificationToastProps>(function NotificationToast(
  {
    notification,
    onDismiss,
    onActivate,
    phase = "incoming",
    reducedMotion = false,
  },
  ref
) {
  const interactions = useMemo(() => createMicroInteractions(reducedMotion), [reducedMotion]);
  if (!notification || phase !== "incoming") return null;

  const visuals = getAppVisuals(notification.appName, notification.aumid);

  return (
    <motion.div
      ref={ref}
      key={`island-notif-${notification.id}`}
      className="absolute inset-0 w-full h-full flex items-center gap-3 px-3.5 py-2.5 select-none overflow-hidden rounded-[inherit]"
      style={{
        width: "100%",
        height: "100%",
      }}
      initial={{ opacity: 0, scale: 0.92, filter: "blur(6px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, scale: 0.9, filter: "blur(6px)" }}
      transition={{ type: "spring", stiffness: 420, damping: 30, mass: 0.7 }}
    >
      {/* Full-area activate button. It is a sibling of the dismiss button
          (not a parent), so interactive controls are never nested. Content
          below is pointer-events-none so clicks fall through to it. */}
      <button
        type="button"
        className="absolute inset-0 w-full h-full cursor-pointer rounded-[inherit] border-0 p-0"
        style={{ background: getNotificationTint(visuals, true) }}
        aria-label={`Notification de ${notification.appName}: ${notification.title}. Cliquer pour ouvrir.`}
        onClick={(e) => {
          e.stopPropagation();
          onActivate?.(notification.id);
          onDismiss();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "Delete") {
            e.preventDefault();
            e.stopPropagation();
            onDismiss();
          }
        }}
      />

      {/* Ambient radial glow from left icon */}
      <div
        className="absolute -left-6 top-1/2 -translate-y-1/2 w-28 h-28 rounded-full pointer-events-none"
        style={{
          background: `radial-gradient(circle, rgba(${visuals.rgb}, 0.22) 0%, transparent 70%)`,
        }}
      />

      {/* App Icon Badge */}
      <motion.div
        className="relative w-10 h-10 flex items-center justify-center flex-shrink-0 text-white pointer-events-none"
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 26, delay: 0.04 }}
      >
        <NotificationIcon
          icon={notification.icon}
          appName={notification.appName}
          visuals={visuals}
          badgeClassName={`w-10 h-10 rounded-[14px] bg-gradient-to-br ${visuals.gradient}`}
          badgeStyle={{ border: `1px solid rgba(${visuals.rgb}, 0.35)` }}
          initialClassName="text-[16px]"
          imageClassName="w-8 h-8"
        />
      </motion.div>

      {/* Notification Text */}
      <div className="relative flex-1 min-w-0 flex flex-col justify-center pointer-events-none pr-10">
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

      {/* Dismiss (×) button — sibling of the activate button, not nested. */}
      <motion.button
        type="button"
        className="absolute right-3.5 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.16] border border-white/[0.08] flex items-center justify-center text-white/50 hover:text-white transition-colors flex-shrink-0"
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
        {...interactions.icon}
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
        animate={reducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
        transition={reducedMotion ? { duration: 0 } : { duration: 3.5, ease: "linear" }}
      />
    </motion.div>
  );
});

// =============================================================================
// Notification Card (iOS / macOS Frosted Glass Card for Expanded Tab)
// =============================================================================

export type NotificationItem = Omit<SystemNotification, "appName"> & {
  appName?: string;
  app_name?: string;
};

function resolveNotificationAppName(notification: NotificationItem): string {
  const raw = notification.appName || notification.app_name || "Application";
  return raw.trim() || "Application";
}

interface NotificationCardProps {
  notification: NotificationItem;
  onDismiss: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
  reducedMotion?: boolean;
}

export const NotificationCard = forwardRef<HTMLDivElement, NotificationCardProps>(function NotificationCard(
  { notification, onDismiss, onActivate, reducedMotion = false },
  ref
) {
  const appName = resolveNotificationAppName(notification);
  const now = useClockTick();
  const formattedTime = useMemo(
    () => formatRelativeTimeFr(notification.timestamp, now),
    [notification.timestamp, now]
  );
  const visuals = useMemo(() => getAppVisuals(appName, notification.aumid), [appName, notification.aumid]);
  const durations = useMemo(() => getPillDurations(reducedMotion), [reducedMotion]);
  const interactions = useMemo(() => createMicroInteractions(reducedMotion), [reducedMotion]);

  const handleActivate = useCallback(() => {
    onActivate?.(notification.id);
  }, [onActivate, notification.id]);

  return (
    <motion.div
      ref={ref}
      layout
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
      transition={{ duration: durations.fast }}
      className="relative flex-shrink-0 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] active:scale-[0.99] border px-3 py-2.5 transition-all group overflow-hidden select-none"
      style={{
        ...gpuLayerHints.transformAndOpacity,
        borderColor: `rgba(${visuals.rgb}, 0.24)`,
      }}
    >
      <div
        data-testid="notification-card-tint"
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-90 transition-opacity duration-200 group-hover:opacity-100"
        style={{ background: getNotificationTint(visuals) }}
      />
      <div className="relative flex items-start gap-2.5">
        {/* Activate button wraps the content; the dismiss button below is its
            sibling, so interactive controls are never nested. */}
        <button
          type="button"
          className="flex flex-1 min-w-0 items-start gap-2.5 text-left cursor-pointer border-0 bg-transparent p-0"
          aria-label={`${appName}: ${notification.title || "Notification"}. ${notification.body || ""}`}
          onClick={handleActivate}
          onKeyDown={(e) => {
            if (e.key === "Delete" || e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              void onDismiss(notification.id);
            }
          }}
        >
        {/* App Icon */}
        <div
          className="w-8 h-8 flex items-center justify-center flex-shrink-0 text-white mt-0.5"
        >
          <NotificationIcon
            icon={notification.icon}
            appName={appName}
            visuals={visuals}
            badgeClassName={`w-8 h-8 rounded-xl bg-gradient-to-br ${visuals.gradient}`}
            badgeStyle={{ border: `1px solid rgba(${visuals.rgb}, 0.3)` }}
            initialClassName="text-[12px]"
            imageClassName="w-6 h-6"
          />
        </div>

        {/* Text body */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] font-semibold tracking-tight truncate"
              style={{ color: visuals.hex }}
              title={appName}
            >
              {appName}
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

        </button>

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
          {...interactions.icon}
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </motion.button>
      </div>
    </motion.div>
  );
});

// =============================================================================
// Notifications List (Chronological iOS / macOS Notification Center)
// =============================================================================

interface NotificationsListProps {
  notifications: NotificationItem[];
  hasAccess?: boolean;
  onDismiss?: (id: number) => void | Promise<void>;
  onActivate?: (id: number) => void;
  reducedMotion?: boolean;
}

export function NotificationsList({
  notifications,
  hasAccess = true,
  onDismiss = () => {},
  onActivate,
  reducedMotion = false,
}: NotificationsListProps) {
  const [selectedApp, setSelectedApp] = useState<string>("all");

  const appCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notifications) {
      const app = resolveNotificationAppName(n);
      counts.set(app, (counts.get(app) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [notifications]);

  useEffect(() => {
    if (selectedApp !== "all") {
      const hasRemaining = appCounts.some(([app, count]) => app === selectedApp && count > 0);
      if (!hasRemaining) {
        setSelectedApp("all");
      }
    }
  }, [appCounts, selectedApp]);

  const effectiveSelectedApp =
    selectedApp !== "all" && appCounts.some(([app, count]) => app === selectedApp && count > 0)
      ? selectedApp
      : "all";

  const filteredNotifications = useMemo(() => {
    if (effectiveSelectedApp === "all") return notifications;
    return notifications.filter((n) => resolveNotificationAppName(n) === effectiveSelectedApp);
  }, [notifications, effectiveSelectedApp]);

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
    <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-hidden">
      {appCounts.length >= 2 && (
        <div
          data-testid="notif-filter-bar"
          className="flex items-center gap-1 overflow-x-auto pb-0.5 flex-shrink-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            data-testid="notif-filter-all"
            aria-pressed={effectiveSelectedApp === "all"}
            onClick={() => setSelectedApp("all")}
            className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer border ${
              effectiveSelectedApp === "all"
                ? "bg-white/20 text-white border-white/25 font-semibold"
                : "bg-white/[0.05] text-white/60 hover:text-white/85 border-white/[0.08]"
            }`}
          >
            {`Toutes (${notifications.length})`}
          </button>
          {appCounts.map(([appName, count]) => {
            const isActive = effectiveSelectedApp === appName;
            return (
              <button
                key={appName}
                type="button"
                data-testid={`notif-filter-${appName}`}
                aria-pressed={isActive}
                onClick={() => setSelectedApp(appName)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                  isActive
                    ? "bg-white/20 text-white border-white/25 font-semibold"
                    : "bg-white/[0.05] text-white/60 hover:text-white/85 border-white/[0.08]"
                }`}
              >
                {`${appName} (${count})`}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto pr-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <AnimatePresence mode="popLayout">
          {filteredNotifications.map((notification) => (
            <NotificationCard
              key={notification.id}
              notification={notification}
              onDismiss={onDismiss}
              onActivate={onActivate}
              reducedMotion={reducedMotion}
            />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

export const NotificationModule = NotificationsList;
export default NotificationsList;
