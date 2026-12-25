import "@testing-library/jest-dom/vitest";
import { vi, beforeEach } from "vitest";

// 1. Mock window.matchMedia (prevents failure when animations.ts / themeTokens.ts loads)
Object.defineProperty(window, "matchMedia", {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// 2. Mock requestAnimationFrame and cancelAnimationFrame
if (typeof window !== "undefined") {
  window.requestAnimationFrame = vi.fn((callback: FrameRequestCallback): number => {
    return window.setTimeout(() => callback(performance.now()), 16);
  });
  window.cancelAnimationFrame = vi.fn((id: number): void => {
    window.clearTimeout(id);
  });
}

// 3. Mock scrollTo: jsdom exposes the API but does not implement it. Motion
// uses it while resolving layout animations.
Object.defineProperty(window, "scrollTo", {
  writable: true,
  configurable: true,
  value: vi.fn(),
});

// 4. Mock ResizeObserver and IntersectionObserver
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
window.ResizeObserver = window.ResizeObserver || (MockResizeObserver as unknown as typeof ResizeObserver);

class MockIntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin: string = "";
  readonly thresholds: ReadonlyArray<number> = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
}
window.IntersectionObserver = window.IntersectionObserver || (MockIntersectionObserver as unknown as typeof IntersectionObserver);

// 5. Mock Tauri window.__TAURI__ and @tauri-apps/api
const mockInvoke = vi.fn(async (_cmd: string, _args?: Record<string, unknown>) => {
  return null;
});

Object.defineProperty(window, "__TAURI__", {
  writable: true,
  configurable: true,
  value: {
    core: {
      invoke: mockInvoke,
    },
  },
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mockInvoke,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
  emit: vi.fn(async () => {}),
  once: vi.fn(async () => () => {}),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: vi.fn(() => ({
    hide: vi.fn(async () => {}),
    show: vi.fn(async () => {}),
    setFocus: vi.fn(async () => {}),
    setSize: vi.fn(async () => {}),
    setPosition: vi.fn(async () => {}),
    isFocused: vi.fn(async () => true),
    isVisible: vi.fn(async () => true),
  })),
}));

// 6. Test isolation cleanup
beforeEach(() => {
  vi.clearAllMocks();
});
