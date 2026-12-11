/**
 * The dock's gesture and motion helpers: the pointer-drag state machine its header move, tab
 * drag and launcher drag share, the spring driver the launcher's ball rides on, the rubber band
 * it pulls against, the reduced-motion reading, and the scroll rule that folds the launcher's
 * fan. None of them draws anything. They lived in the UI package; the kit has no counterpart yet
 * (a P4 kit gap), so the dock keeps its own copy until one lands there.
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

// ------------------------------------------------------------------------------ pointer drag

interface DragState<T> {
  payload: T;
  /** Only this pointer's events belong to the gesture; another finger's are ignored. */
  pointerId: number;
  x: number;
  y: number;
  started: boolean;
  /** Drops the gesture's listeners and its capture, and clears the state. Idempotent. */
  release: () => void;
}

export interface PointerDragOptions<T> {
  /** Resolves the drag payload from the initial event; null refuses the gesture. */
  begin: (event: ReactPointerEvent<HTMLElement>) => T | null;
  /** px of movement that turns the press into a drag (0 = immediately). */
  threshold?: number;
  /** Movement, as the native event: the gesture is tracked on the window, not on the element. */
  onMove?: (event: PointerEvent, payload: T) => void;
  /** Release: `dragged` distinguishes a completed drag from a plain tap. */
  onEnd?: (payload: T, dragged: boolean) => void;
  /** Abandoned gesture (pointercancel): clear visuals, apply nothing. */
  onCancel?: () => void;
}

/**
 * A press taken on the element, then tracked on WINDOW listeners: an element-bound
 * `pointermove` stops arriving the moment pointer capture is lost, and the gesture would freeze
 * mid-drag. Capture is still requested on the press, best-effort, because it keeps a fast pull
 * from selecting text or scrolling the page under it. Spread the returned props on the surface.
 */
export function usePointerDrag<T>(options: PointerDragOptions<T>): {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
} {
  const latest = useRef(options);
  latest.current = options;
  const state = useRef<DragState<T> | null>(null);

  useEffect(() => () => state.current?.release(), []);

  return useMemo(
    () => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        const running = state.current;
        if (running) {
          running.release();
          latest.current.onCancel?.();
        }
        const payload = latest.current.begin(event);
        if (payload === null) return;
        const element = event.currentTarget;
        const pointerId = event.pointerId;
        let captured = false;

        const onMove = (native: PointerEvent) => {
          const drag = state.current;
          if (!drag || native.pointerId !== drag.pointerId) return;
          if (!drag.started) {
            const threshold = latest.current.threshold ?? 5;
            if (Math.hypot(native.clientX - drag.x, native.clientY - drag.y) < threshold) return;
            drag.started = true;
          }
          latest.current.onMove?.(native, drag.payload);
        };
        const onUp = (native: PointerEvent) => {
          const drag = state.current;
          if (!drag || native.pointerId !== drag.pointerId) return;
          drag.release();
          latest.current.onEnd?.(drag.payload, drag.started);
        };
        const onPointerCancel = (native: PointerEvent) => {
          const drag = state.current;
          if (!drag || native.pointerId !== drag.pointerId) return;
          drag.release();
          latest.current.onCancel?.();
        };
        const onLostCapture = () => {
          captured = false;
        };
        const release = () => {
          state.current = null;
          window.removeEventListener("pointermove", onMove, true);
          window.removeEventListener("pointerup", onUp, true);
          window.removeEventListener("pointercancel", onPointerCancel, true);
          element.removeEventListener("lostpointercapture", onLostCapture);
          if (!captured) return;
          captured = false;
          try {
            element.releasePointerCapture(pointerId);
          } catch {
            // The element left the document mid-gesture: nothing to release.
          }
        };

        state.current = {
          payload,
          pointerId,
          x: event.clientX,
          y: event.clientY,
          started: false,
          release,
        };
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onPointerCancel, true);
        element.addEventListener("lostpointercapture", onLostCapture);
        try {
          element.setPointerCapture(pointerId);
          captured = true;
        } catch {
          // No capture (a synthetic event, an element that cannot take it): the window listeners
          // track the gesture on their own.
        }
      },
    }),
    [],
  );
}

// ---------------------------------------------------------------------------------- springs

export interface SpringConfig {
  /** Damping ratio: 1 = critically damped, no overshoot; <1 allows overshoot. */
  damping: number;
  /** Response time (seconds): how quickly it approaches the target. */
  response: number;
}

/** Programmatic movement: critically damped, no overshoot. */
export const SPRING_DEFAULT: SpringConfig = { damping: 1, response: 0.35 };
/** A gesture release: with momentum, a slight bounce. */
export const SPRING_MOMENTUM: SpringConfig = { damping: 0.8, response: 0.3 };

/** One frame of semi-implicit Euler, in ≤8ms substeps, the frame clamped to 64ms. */
function stepSpring(
  value: number,
  velocity: number,
  target: number,
  config: SpringConfig,
  dtMs: number,
): [number, number] {
  const omega = (2 * Math.PI) / config.response;
  const stiffness = omega * omega;
  const dampingCoeff = 2 * config.damping * omega;
  let x = value;
  let v = velocity;
  let remaining = Math.min(dtMs, 64);
  while (remaining > 0) {
    const dt = Math.min(remaining, 8) / 1000;
    const accel = -stiffness * (x - target) - dampingCoeff * v;
    v += accel * dt;
    x += v * dt;
    remaining -= 8;
  }
  return [x, v];
}

function isSettled(value: number, velocity: number, target: number): boolean {
  return Math.abs(value - target) < 0.5 && Math.abs(velocity) < 5;
}

export interface SpringDriver {
  /** Current rendered value (interrupt/takeover continues from here). */
  readonly value: number;
  animateTo(target: number, config: SpringConfig): void;
  /** Gesture takeover: stops at the current value and returns [value, velocity]. */
  stop(): [number, number];
  /** Sets the value directly (drag tracking), cancelling any animation. */
  set(value: number): void;
  dispose(): void;
}

/** An rAF spring a gesture can interrupt at any frame and take over from where it is. */
export function createSpringDriver(
  initial: number,
  onFrame: (value: number) => void,
): SpringDriver {
  let value = initial;
  let velocity = 0;
  let target = initial;
  let config = SPRING_DEFAULT;
  let raf = 0;
  let lastT = 0;

  const cancel = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastT = 0;
  };

  const tick = (t: number) => {
    const dt = lastT ? t - lastT : 16;
    lastT = t;
    [value, velocity] = stepSpring(value, velocity, target, config, dt);
    if (isSettled(value, velocity, target)) {
      value = target;
      velocity = 0;
      raf = 0;
      lastT = 0;
      onFrame(value);
      return;
    }
    onFrame(value);
    raf = requestAnimationFrame(tick);
  };

  return {
    get value() {
      return value;
    },
    animateTo(nextTarget, nextConfig) {
      target = nextTarget;
      config = nextConfig;
      if (isSettled(value, velocity, target)) {
        value = target;
        velocity = 0;
        onFrame(value);
        return;
      }
      if (!raf) raf = requestAnimationFrame(tick);
    },
    stop() {
      cancel();
      return [value, velocity];
    },
    set(next) {
      cancel();
      value = next;
      velocity = 0;
      onFrame(value);
    },
    dispose: cancel,
  };
}

/** iOS's rubber band: past a bound, `overshoot` px of pull moves the thing this far. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

// ------------------------------------------------------------------------- reduced motion

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener?.("change", onChange);
  return () => query.removeEventListener?.("change", onChange);
}

function readReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION).matches
  );
}

/** Whether the reader asked their system to reduce motion, as live state. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}

// --------------------------------------------------------------------------------- scrolling

/**
 * Whether a scroll on `target` can have moved `owner` (it scrolled an ancestor of it, or the
 * document): a panel hung off `owner` then folds rather than float away from it.
 */
export function scrollMovesAnchor(target: Node | null, owner: Node | null): boolean {
  if (owner === null || target === null) return true;
  return typeof target.contains === "function" ? target.contains(owner) : true;
}
