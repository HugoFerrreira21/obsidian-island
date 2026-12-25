// test/simulation/framework/geometry-oracle.js
// Simulation mirror of src/components/Pill/hooks/useWindowSync.ts.
// pillTargetStyle.test.ts checks parity across every state and option family.

export const PILL_DIMENSIONS = {
  boot: { width: 8, height: 8, borderRadius: 4 },
  peek: { width: 110, height: 6, borderRadius: 4 },
  idle: { width: 140, height: 34, borderRadius: 17 },
  notification: { width: 356, height: 78, borderRadius: 24 },
  volumeHud: { width: 240, height: 38, borderRadius: 19 },
  bluetoothToast: { width: 310, height: 68, borderRadius: 24 },
  expanded: { width: 388, height: 236, borderRadius: 28 },
};

function sized(dimensions, options, blur) {
  return {
    width: options.customWidth ?? dimensions.width,
    height: options.customHeight ?? dimensions.height,
    borderRadius: dimensions.borderRadius,
    blur,
    shadow: 0,
  };
}

export function getPillTargetStyle(state, options = {}) {
  if (state === "peek") {
    return sized(PILL_DIMENSIONS.peek, options, 10);
  }

  if (state === "expanded") {
    if (options.activeTab === "media_tall") {
      return { width: 420, height: 280, borderRadius: 28, blur: 20, shadow: 0 };
    }
    if (options.activeTab === "notifications_compact") {
      return { width: 420, height: 220, borderRadius: 28, blur: 20, shadow: 0 };
    }
    return sized(PILL_DIMENSIONS.expanded, options, 20);
  }

  if (state === "notification") {
    return sized(PILL_DIMENSIONS.notification, options, 18);
  }

  if (state === "bluetooth") {
    return sized(PILL_DIMENSIONS.bluetoothToast, options, 18);
  }

  if (state === "volume_hud") {
    return sized(PILL_DIMENSIONS.volumeHud, options, 16);
  }

  const base = PILL_DIMENSIONS.idle;
  let extraWidth = 0;
  if (options.hasMedia) extraWidth += 32;
  if (options.hasBattery) extraWidth += 28;
  if (options.hasNotifications) extraWidth += 50;
  if (options.hasBattery && options.hasNotifications) extraWidth -= 2;
  if (options.hasPrivacy) extraWidth += options.hasBothPrivacy ? 38 : 26;
  if (options.hasDownload) extraWidth += 46;
  if (options.has12HourClock) extraWidth += 28;

  return {
    width: options.customWidth ?? (base.width + extraWidth),
    height: options.customHeight ?? base.height,
    borderRadius: base.borderRadius,
    blur: 14,
    shadow: 0,
  };
}

export function calculateWindowPosition(monitor, windowWidth, topOffset = 0) {
  const scale = monitor.scaleFactor || 1.0;
  const mx = monitor.position.x / scale;
  const my = monitor.position.y / scale;
  const mw = monitor.size.width / scale;
  const x = mx + mw / 2.0 - windowWidth / 2.0;
  const y = my + topOffset;
  return { x, y, scale };
}

export function toPhysicalPixels(logicalValue, scaleFactor) {
  return Math.round(logicalValue * scaleFactor);
}

export function toLogicalPixels(physicalValue, scaleFactor) {
  return physicalValue / scaleFactor;
}
