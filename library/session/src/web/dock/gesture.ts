/**
 * The dock's gesture helpers: the pointer-drag state machine its header move and tab drag share,
 * and the rubber band the launcher's stored drag math pulls against. Neither draws anything.
 * They lived in the UI package; the kit has no counterpart yet (a P4 kit gap), so the dock keeps
 * its own copy until one lands there.
 */
import { useEffect, useMemo, useRef } from "react";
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

/** iOS's rubber band: past a bound, `overshoot` px of pull moves the thing this far. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
