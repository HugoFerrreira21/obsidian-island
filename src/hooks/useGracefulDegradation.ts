import { useState, useCallback, useEffect, useRef } from "react";

export type FeatureStatus = "available" | "unavailable" | "degraded" | "checking";

export interface FeatureState {
  status: FeatureStatus;
  lastChecked: number;
  retryCount: number;
  error?: string;
}

export interface GracefulDegradationConfig {
  maxRetries?: number;
  retryDelay?: number;
}

export interface UseGracefulDegradationReturn {
  getFeatureStatus: (featureName: string) => FeatureState;
  setFeatureStatus: (featureName: string, status: FeatureStatus, error?: string) => void;
  registerRetryHandler: (featureName: string, handler: () => Promise<void>) => () => void;
  retryFeature: (featureName: string) => Promise<void>;
  isOnline: boolean;
  isDegraded: boolean;
  unavailableFeatures: string[];
  handleError: (featureName: string, error: Error | string) => void;
  clearError: (featureName: string) => void;
}

type FeatureStateUpdater = (current: Map<string, FeatureState>) => Map<string, FeatureState>;
type RetryHandler = () => Promise<void>;

const CHECKING_STATE: FeatureState = {
  status: "checking",
  lastChecked: 0,
  retryCount: 0,
};

export function useGracefulDegradation(
  config: GracefulDegradationConfig = {}
): UseGracefulDegradationReturn {
  const { maxRetries = 3, retryDelay = 2000 } = config;
  const [featureStates, setFeatureStates] = useState<Map<string, FeatureState>>(new Map());
  const [isOnline, setIsOnline] = useState(true);
  const featureStatesRef = useRef(featureStates);
  const retryTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const retryHandlersRef = useRef<Map<string, RetryHandler>>(new Map());
  const retryFeatureRef = useRef<(featureName: string) => Promise<void>>(async () => {});
  const handleErrorRef = useRef<(featureName: string, error: Error | string) => void>(() => {});
  const mountedRef = useRef(true);

  const updateFeatureStates = useCallback((updater: FeatureStateUpdater) => {
    const next = updater(featureStatesRef.current);
    featureStatesRef.current = next;
    if (mountedRef.current) setFeatureStates(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      retryTimeoutsRef.current.forEach((timeout) => clearTimeout(timeout));
      retryTimeoutsRef.current.clear();
      retryHandlersRef.current.clear();
    };
  }, []);

  const getFeatureStatus = useCallback((featureName: string): FeatureState => {
    return featureStatesRef.current.get(featureName) ?? {
      ...CHECKING_STATE,
      lastChecked: Date.now(),
    };
  }, []);

  const setFeatureStatus = useCallback((
    featureName: string,
    status: FeatureStatus,
    error?: string
  ) => {
    updateFeatureStates((previous) => {
      const next = new Map(previous);
      const existing = next.get(featureName);
      next.set(featureName, {
        status,
        lastChecked: Date.now(),
        retryCount: existing?.retryCount ?? 0,
        error,
      });
      return next;
    });
  }, [updateFeatureStates]);

  const clearRetryTimeout = useCallback((featureName: string) => {
    const existing = retryTimeoutsRef.current.get(featureName);
    if (existing) clearTimeout(existing);
    retryTimeoutsRef.current.delete(featureName);
  }, []);

  const clearError = useCallback((featureName: string) => {
    clearRetryTimeout(featureName);
    updateFeatureStates((previous) => {
      const existing = previous.get(featureName);
      if (
        existing &&
        existing.status === "available" &&
        existing.retryCount === 0 &&
        existing.error === undefined
      ) {
        return previous;
      }
      const next = new Map(previous);
      next.set(featureName, {
        status: "available",
        lastChecked: Date.now(),
        retryCount: 0,
      });
      return next;
    });
  }, [clearRetryTimeout, updateFeatureStates]);

  const retryFeature = useCallback(async (featureName: string) => {
    clearRetryTimeout(featureName);
    const handler = retryHandlersRef.current.get(featureName);
    if (!handler) return;

    updateFeatureStates((previous) => {
      const next = new Map(previous);
      const existing = next.get(featureName);
      next.set(featureName, {
        status: "checking",
        lastChecked: Date.now(),
        retryCount: (existing?.retryCount ?? 0) + 1,
      });
      return next;
    });

    try {
      await handler();
      // A handler may have reported a failure itself. Only auto-resolve the
      // status when it did not replace our "checking" state.
      if (featureStatesRef.current.get(featureName)?.status === "checking") {
        updateFeatureStates((previous) => {
          const next = new Map(previous);
          next.set(featureName, {
            status: "available",
            lastChecked: Date.now(),
            retryCount: 0,
          });
          return next;
        });
      }
    } catch (error) {
      handleErrorRef.current(
        featureName,
        error instanceof Error ? error : String(error)
      );
    }
  }, [clearRetryTimeout, updateFeatureStates]);
  retryFeatureRef.current = retryFeature;

  const handleError = useCallback((
    featureName: string,
    error: Error | string
  ) => {
    const errorMessage = typeof error === "string" ? error : error.message;
    const currentState = featureStatesRef.current.get(featureName) ?? {
      ...CHECKING_STATE,
      lastChecked: Date.now(),
    };
    const hasRetryHandler = retryHandlersRef.current.has(featureName);

    if (currentState.retryCount < maxRetries) {
      setFeatureStatus(featureName, "degraded", errorMessage);
      if (!hasRetryHandler) return;

      clearRetryTimeout(featureName);
      const backoffDelay = retryDelay * Math.pow(2, currentState.retryCount);
      const timeoutId = setTimeout(() => {
        retryTimeoutsRef.current.delete(featureName);
        void retryFeatureRef.current(featureName);
      }, backoffDelay);
      retryTimeoutsRef.current.set(featureName, timeoutId);
    } else {
      setFeatureStatus(featureName, "unavailable", errorMessage);
    }
  }, [clearRetryTimeout, maxRetries, retryDelay, setFeatureStatus]);
  handleErrorRef.current = handleError;

  const registerRetryHandler = useCallback((
    featureName: string,
    handler: RetryHandler
  ) => {
    retryHandlersRef.current.set(featureName, handler);
    return () => {
      if (retryHandlersRef.current.get(featureName) === handler) {
        retryHandlersRef.current.delete(featureName);
      }
    };
  }, []);

  const unavailableFeatures = Array.from(featureStates.entries())
    .filter(([, state]) => state.status === "unavailable")
    .map(([name]) => name);
  const isDegraded = Array.from(featureStates.values())
    .some((state) => state.status === "degraded");

  return {
    getFeatureStatus,
    setFeatureStatus,
    registerRetryHandler,
    retryFeature,
    isOnline,
    isDegraded,
    unavailableFeatures,
    handleError,
    clearError,
  };
}

export function withGracefulDegradation<T>(
  featureName: string,
  fn: () => Promise<T>,
  degradation: UseGracefulDegradationReturn,
  onSuccess?: (result: T) => void
): Promise<T | null> {
  const execute = (): Promise<T | null> => {
    degradation.registerRetryHandler(featureName, async () => {
      await execute();
    });

    return fn()
      .then((result) => {
        degradation.clearError(featureName);
        onSuccess?.(result);
        return result;
      })
      .catch((error) => {
        degradation.handleError(featureName, error as Error);
        return null;
      });
  };

  return execute();
}

export function shouldShowFeature(status: FeatureState): boolean {
  return status.status === "available" || status.status === "degraded";
}

export function getFallbackValue<T>(
  status: FeatureState,
  fallback: T,
  degradedFallback?: T
): T {
  if (status.status === "degraded" && degradedFallback !== undefined) {
    return degradedFallback;
  }
  return fallback;
}
