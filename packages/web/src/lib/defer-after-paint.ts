import { startTransition, useCallback, useEffect, useRef, useState, useTransition } from "react";

let nativeBrowserOverride: boolean | null = null;

/** Test-only override so unit tests can exercise real-browser deferred scheduling under jsdom. */
export function setNativeBrowserForTest(override: boolean | null): void {
  nativeBrowserOverride = override;
}

/** True when `fn` is a browser-native function rather than a jsdom or vitest stub. */
export function isNativeFunction(fn: unknown): boolean {
  return typeof fn === "function" && String(fn).includes("[native code]");
}

/** True when running in a real browser with native ResizeObserver (not jsdom/SSR). */
export function hasNativeResizeObserver(): boolean {
  if (nativeBrowserOverride !== null) return nativeBrowserOverride;
  return typeof ResizeObserver !== "undefined" && isNativeFunction(ResizeObserver);
}

/** True when running in a real browser with native requestAnimationFrame (not jsdom/SSR). */
export function hasNativeRAF(): boolean {
  if (nativeBrowserOverride !== null) return nativeBrowserOverride;
  return typeof requestAnimationFrame === "function" && isNativeFunction(requestAnimationFrame);
}

/** Upper bound on the wait for a paint before the deferred action runs anyway. */
const PAINT_FALLBACK_MS = 100;

export interface DeferredActionController {
  /** Cancel any pending task and schedule `action` to run inside a transition after one paint. */
  schedule: (action: () => void) => void;
  /** Cancel any pending task that has not yet started. */
  cancel: () => void;
  /** True while a scheduled task is still waiting for the next paint. */
  isScheduled: () => boolean;
}

/**
 * Creates a cancellable post-paint transition scheduler.
 *
 * Feedback state is set synchronously in the caller's event handler; the heavier action runs
 * inside `startTransition` right after Frame 1 paints (`rAF -> setTimeout(0)`), so urgent visual
 * feedback (row highlight, dialog close, menu dismissal) reaches the screen before the heavy
 * transition commits. Calling `schedule` again or `cancel` invalidates any prior pending task.
 */
export function createDeferredAction(
  runTransition: (fn: () => void) => void = startTransition,
): DeferredActionController {
  let token = 0;
  let rafId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let fallbackId: ReturnType<typeof setTimeout> | null = null;

  const clearHandles = () => {
    if (rafId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (fallbackId !== null) {
      clearTimeout(fallbackId);
      fallbackId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const cancel = () => {
    token += 1;
    clearHandles();
  };

  const schedule = (action: () => void) => {
    const myToken = ++token;
    clearHandles();
    if (!hasNativeResizeObserver() || typeof requestAnimationFrame !== "function") {
      runTransition(action);
      return;
    }
    const fire = () => {
      if (token !== myToken) return;
      clearHandles();
      runTransition(action);
    };
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (token !== myToken) return;
      if (fallbackId !== null) {
        clearTimeout(fallbackId);
        fallbackId = null;
      }
      timerId = setTimeout(() => {
        timerId = null;
        fire();
      }, 0);
    });
    // A hidden or occluded window never runs rAF; the action must still happen.
    fallbackId = setTimeout(() => {
      fallbackId = null;
      fire();
    }, PAINT_FALLBACK_MS);
  };

  return {
    schedule,
    cancel,
    isScheduled: () => rafId !== null || timerId !== null || fallbackId !== null,
  };
}

/**
 * React hook wrapping {@link createDeferredAction}: exposes `schedule`, `cancel`, and `isPending`
 * (true while awaiting Frame 1 paint or while the resulting React transition is in flight).
 * Automatically cancels any pending action on unmount.
 */
export function useDeferredAction(): {
  schedule: (action: () => void) => void;
  cancel: () => void;
  isPending: boolean;
} {
  const [isTransitionPending, startDeferredTransition] = useTransition();
  const [awaitingPaint, setAwaitingPaint] = useState(false);
  const controllerRef = useRef<DeferredActionController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createDeferredAction(startDeferredTransition);
  }

  useEffect(() => {
    const controller = controllerRef.current;
    return () => {
      controller?.cancel();
    };
  }, []);

  const schedule = useCallback((action: () => void) => {
    const controller = controllerRef.current!;
    if (hasNativeResizeObserver() && typeof requestAnimationFrame === "function") {
      setAwaitingPaint(true);
      controller.schedule(() => {
        setAwaitingPaint(false);
        action();
      });
      return;
    }
    setAwaitingPaint(false);
    controller.schedule(action);
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.cancel();
    setAwaitingPaint(false);
  }, []);

  return {
    schedule,
    cancel,
    isPending: awaitingPaint || isTransitionPending,
  };
}
