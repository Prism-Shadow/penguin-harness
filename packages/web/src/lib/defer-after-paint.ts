import { startTransition, useEffect, useState, useTransition } from "react";

/** jsdom's stand-ins are no browser's own: a test without a layout skips the waits below. */
let isBrowser: boolean | null = null;

/** Lets a test in jsdom take the way a browser takes; null goes back. */
export function setNativeBrowserForTest(override: boolean | null): void {
  isBrowser = override;
}

/** Whether `fn` is the browser's own, not a stand-in of jsdom or of a test. */
export function isNativeFunction(fn: unknown): boolean {
  return typeof fn === "function" && String(fn).includes("[native code]");
}

export const hasNativeResizeObserver = (): boolean =>
  isBrowser ?? isNativeFunction(globalThis.ResizeObserver);
export const hasNativeRAF = (): boolean =>
  isBrowser ?? isNativeFunction(globalThis.requestAnimationFrame);

/** A hidden or covered window is given no frame; the action runs then all the same. */
const PAINT_FALLBACK_MS = 100;

export interface DeferredActionController {
  /** Runs `action` in a transition after the next paint, in place of one that still waits. */
  schedule: (action: () => void) => void;
  /** Drops the action that still waits. */
  cancel: () => void;
  isScheduled: () => boolean;
}

/**
 * What answers a press (a row lit, a menu closed) is painted first, and the heavy change it leads
 * to starts after that frame.
 */
export function createDeferredAction(
  runTransition: (fn: () => void) => void = startTransition,
): DeferredActionController {
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    if (timer !== null) clearTimeout(timer);
    frame = timer = null;
  };
  const schedule = (action: () => void) => {
    cancel();
    if (!hasNativeResizeObserver() || typeof requestAnimationFrame !== "function") {
      runTransition(action);
      return;
    }
    const fire = () => {
      cancel();
      runTransition(action);
    };
    timer = setTimeout(fire, PAINT_FALLBACK_MS);
    const mine = requestAnimationFrame(() => {
      if (frame !== mine) return;
      cancel();
      timer = setTimeout(fire, 0);
    });
    frame = mine;
  };
  return { schedule, cancel, isScheduled: () => timer !== null };
}

/** `createDeferredAction` for a component; `isPending` from the press until the change is there. */
export function useDeferredAction(): {
  schedule: (action: () => void) => void;
  cancel: () => void;
  isPending: boolean;
} {
  const [isChanging, startChange] = useTransition();
  const [waits, setWaits] = useState(false);
  const [acts] = useState(() => {
    const deferred = createDeferredAction(startChange);
    return {
      drop: deferred.cancel,
      cancel: () => {
        deferred.cancel();
        setWaits(false);
      },
      schedule: (action: () => void) => {
        setWaits(true);
        deferred.schedule(() => {
          setWaits(false);
          action();
        });
      },
    };
  });
  useEffect(() => acts.drop, [acts]);
  return { schedule: acts.schedule, cancel: acts.cancel, isPending: waits || isChanging };
}
