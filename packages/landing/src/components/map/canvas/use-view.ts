/**
 * How much of a canvas its frame shows. The frame is a scroll container: moving the view is
 * scrolling, and zooming changes the size of what is in it. It starts with all of the sheet in
 * sight and stays so when the frame changes, until somebody zooms.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

const LARGEST = 2;
/** The smallest scale, as a part of the one that shows all. */
const SMALLEST = 0.8;
const STEP = 1.25;
/** A pointer that moves less than this has clicked. */
const STILL = 4;
const GLIDE_MS = 240;
/** The width of a scrollbar, as in canvas.css. */
const BAR = 10;
/** As in canvas.css: narrower, the areas are stacked and only the page scrolls. */
const NARROW = 860;

/** On the frame, from its top left corner. */
interface Spot {
  x: number;
  y: number;
}

export interface View {
  scale: number;
  /** All is in sight, and stays so when the frame changes. */
  fitted: boolean;
  /** By a factor, around the middle. */
  zoomIn(): void;
  zoomOut(): void;
  /** Its own size. */
  actual(): void;
  fit(): void;
}

export function useView(
  frame: RefObject<HTMLDivElement | null>,
  /** Takes the size of the zoomed sheet, for the scrollbars. */
  space: RefObject<HTMLDivElement | null>,
  sheet: RefObject<HTMLDivElement | null>,
): View {
  const scale = useRef(1);
  const fitted = useRef(true);
  const gliding = useRef(0);
  /** Somebody has pressed something on the sheet. */
  const used = useRef(false);
  const [shown, setShown] = useState({ scale: 1, fitted: true });

  const narrow = useCallback(() => frame.current!.offsetWidth < NARROW, [frame]);

  /** The scale that shows all; the scrollbars that it does without may still be there. */
  const whole = useCallback(() => {
    const { offsetWidth: width, offsetHeight: height } = frame.current!;
    const { offsetWidth, offsetHeight } = sheet.current!;
    return Math.min(LARGEST, (width - 2 * BAR) / offsetWidth, height / offsetHeight);
  }, [frame, sheet]);

  /** Shows the sheet at a scale; what was at `from` is then at `to`, as far as there is a way. */
  const show = useCallback(
    (next: number, from: Spot, to: Spot = from) => {
      const [on, room, { offsetWidth, offsetHeight }] = [
        frame.current!,
        space.current!,
        sheet.current!,
      ];
      const x = (on.scrollLeft + from.x - room.offsetLeft) / scale.current;
      const y = (on.scrollTop + from.y - room.offsetTop) / scale.current;
      scale.current = next;
      room.style.width = `${Math.floor(offsetWidth * next)}px`;
      room.style.height = `${Math.floor(offsetHeight * next)}px`;
      sheet.current!.style.transform = `scale(${next})`;
      on.style.setProperty("--scale", `${next}`);
      on.scrollTo({
        left: x * next + room.offsetLeft - to.x,
        top: y * next + room.offsetTop - to.y,
        behavior: "instant",
      });
      on.toggleAttribute(
        "data-moves",
        on.scrollWidth > on.clientWidth || on.scrollHeight > on.clientHeight,
      );
      setShown({ scale: next, fitted: fitted.current });
    },
    [frame, space, sheet],
  );

  const middle = useCallback((): Spot => {
    const { clientWidth, clientHeight } = frame.current!;
    return { x: clientWidth / 2, y: clientHeight / 2 };
  }, [frame]);

  const zoomTo = useCallback(
    (next: number, at: Spot = middle(), to: Spot = at) => {
      cancelAnimationFrame(gliding.current);
      fitted.current = false;
      show(Math.min(LARGEST, Math.max(SMALLEST * whole(), next)), at, to);
    },
    [middle, show, whole],
  );

  /** To a scale step by step; `at` stays where it is. */
  const glide = useCallback(
    (to: number, at: Spot = middle()) => {
      cancelAnimationFrame(gliding.current);
      const first = scale.current;
      const began = performance.now();
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const step = () => {
        const time = still ? 1 : Math.min(1, (performance.now() - began) / GLIDE_MS);
        show(first * (to / first) ** (1 - (1 - time) ** 3), at);
        if (time < 1) gliding.current = requestAnimationFrame(step);
      };
      step();
    },
    [middle, show],
  );

  useLayoutEffect(() => {
    const corner = { x: 0, y: 0 };
    const settle = () => show(fitted.current ? whole() : scale.current, corner);
    settle();
    const watcher = new ResizeObserver((changes) => {
      if (narrow()) return;
      // A tree that somebody unfolds makes the sheet higher: nothing else moves for that.
      if (used.current && changes.every(({ target }) => target === sheet.current))
        fitted.current &&= scale.current <= whole();
      cancelAnimationFrame(gliding.current);
      settle();
    });
    watcher.observe(frame.current!);
    watcher.observe(sheet.current!);
    return () => watcher.disconnect();
  }, [frame, narrow, sheet, show, whole]);

  useEffect(() => {
    const on = frame.current!;
    const spot = (event: { clientX: number; clientY: number }): Spot => {
      const { left, top } = on.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const onWheel = (event: WheelEvent) => {
      if (narrow() || (!event.ctrlKey && !event.metaKey)) return;
      event.preventDefault();
      // A wheel turns in lines or in steps of about 100, a touchpad in single pixels.
      const by = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      zoomTo(scale.current * Math.exp(-Math.max(-60, Math.min(60, by)) / 200), spot(event));
    };

    /* A mouse drags; a finger scrolls by itself. */
    let last: Spot | null = null;
    let travelled = 0;
    const onDown = (event: PointerEvent) => {
      used.current = true;
      if (event.button !== 0 || event.pointerType === "touch" || narrow()) return;
      // Not a pull at a scrollbar.
      const { x, y } = spot(event);
      if (x > on.clientWidth + BAR || y > on.clientHeight) return;
      cancelAnimationFrame(gliding.current);
      travelled = 0;
      last = spot(event);
    };
    const onMove = (event: PointerEvent) => {
      if (!last) return;
      const now = spot(event);
      const [x, y] = [last.x - now.x, last.y - now.y];
      last = now;
      travelled += Math.hypot(x, y);
      if (travelled < STILL) return;
      on.setAttribute("data-dragging", "");
      on.scrollBy({ left: x, top: y, behavior: "instant" });
    };
    const onUp = () => {
      last = null;
      on.removeAttribute("data-dragging");
    };
    // The end of a drag is not a click on what lies under it.
    const onClick = (event: MouseEvent) => {
      if (travelled < STILL || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };

    const onKeyDown = () => {
      used.current = true;
    };
    /** On a spot: its own size there, and back to all of it. */
    const onDoubleClick = (event: MouseEvent) => {
      if (narrow()) return;
      fitted.current = scale.current >= 1;
      glide(fitted.current ? whole() : 1, spot(event));
    };

    /* Two fingers move and zoom. */
    let pinch: { apart: number; at: Spot } | null = null;
    const onTouch = (event: TouchEvent) => {
      const [one, two] = event.touches;
      if (!one || !two || narrow()) {
        pinch = null;
        return;
      }
      event.preventDefault();
      const [a, b] = [spot(one), spot(two)];
      const now = {
        apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      if (pinch) zoomTo((scale.current * now.apart) / pinch.apart, pinch.at, now.at);
      pinch = now;
    };
    /** Safari tells of a pinch on a touchpad in events of its own. */
    let first = 1;
    const onGesture = (event: Event) => {
      if (narrow() || pinch) return;
      event.preventDefault();
      if (event.type === "gesturestart") first = scale.current;
      const { scale: by, clientX, clientY } = event as Event & Record<string, number>;
      zoomTo(first * by!, spot({ clientX: clientX!, clientY: clientY! }));
    };

    on.addEventListener("keydown", onKeyDown);
    on.addEventListener("dblclick", onDoubleClick);
    const active = { passive: false };
    on.addEventListener("wheel", onWheel, active);
    on.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    on.addEventListener("click", onClick, { capture: true });
    for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
      on.addEventListener(name, onTouch, active);
    for (const name of ["gesturestart", "gesturechange"])
      on.addEventListener(name, onGesture, active);
    return () => {
      cancelAnimationFrame(gliding.current);
      on.removeEventListener("keydown", onKeyDown);
      on.removeEventListener("dblclick", onDoubleClick);
      on.removeEventListener("wheel", onWheel);
      on.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      on.removeEventListener("click", onClick, { capture: true });
      for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
        on.removeEventListener(name, onTouch);
      for (const name of ["gesturestart", "gesturechange"]) on.removeEventListener(name, onGesture);
    };
  }, [frame, glide, narrow, whole, zoomTo]);

  const acts = useMemo(() => {
    const to = (next: number) => {
      fitted.current = false;
      glide(Math.min(LARGEST, Math.max(SMALLEST * whole(), next)));
    };
    return {
      zoomIn: () => to(scale.current * STEP),
      zoomOut: () => to(scale.current / STEP),
      actual: () => to(1),
      fit() {
        fitted.current = true;
        glide(whole());
      },
    };
  }, [glide, whole]);
  return { ...shown, ...acts };
}
