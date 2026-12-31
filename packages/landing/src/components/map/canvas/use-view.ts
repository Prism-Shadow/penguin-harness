/**
 * How much of a canvas its frame shows. The wheel zooms and a mouse drags. The frame is a scroll
 * container: moving the view is scrolling, zooming changes the size of what is in it. It starts
 * with all of the sheet in sight and stays so when the frame changes, until somebody zooms.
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
/** A wheel that rests this long begins anew. */
const PAUSE_MS = 200;
/** The width of a scrollbar, and the strip below the sheet for what lies in the corners: as in canvas.css. */
const BAR = 10;
const FOOT = 48;
/** As in canvas.css: narrower, the areas are stacked and only the page scrolls. */
const NARROW = 860;

const within = (value: number, most: number) => Math.max(-most, Math.min(most, value));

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
  /** What the browser has rounded off the last scroll position. */
  const rest = useRef<Spot>({ x: 0, y: 0 });
  const gliding = useRef(0);
  /** Somebody has pressed something on the sheet. */
  const used = useRef(false);
  const [shown, setShown] = useState({ scale: 1, fitted: true });

  const narrow = useCallback(() => frame.current!.offsetWidth < NARROW, [frame]);

  /** The scale that shows all; the scrollbars that it does without may still be there. */
  const whole = useCallback(() => {
    const { offsetWidth: width, offsetHeight: height } = frame.current!;
    const { offsetWidth, offsetHeight } = sheet.current!;
    return Math.min(LARGEST, (width - BAR) / offsetWidth, (height - FOOT) / offsetHeight);
  }, [frame, sheet]);

  /** Shows the sheet at a scale; what was at `from` is then at `to`, as far as there is a way. */
  const show = useCallback(
    (next: number, from: Spot, to: Spot = from) => {
      const [on, room, { offsetWidth, offsetHeight }] = [
        frame.current!,
        space.current!,
        sheet.current!,
      ];
      /** The corner of the sheet on the frame. */
      const corner = (): Spot => {
        const [outer, inner] = [on.getBoundingClientRect(), room.getBoundingClientRect()];
        return { x: inner.x - outer.x, y: inner.y - outer.y };
      };
      const was = corner();
      const part = next / scale.current;
      const want = {
        x: to.x - (from.x - was.x + rest.current.x) * part,
        y: to.y - (from.y - was.y + rest.current.y) * part,
      };
      scale.current = next;
      room.style.width = `${Math.floor(offsetWidth * next)}px`;
      room.style.height = `${Math.floor(offsetHeight * next)}px`;
      sheet.current!.style.transform = `scale(${next})`;
      on.style.setProperty("--scale", `${next}`);
      const now = corner();
      on.scrollBy({ left: now.x - want.x, top: now.y - want.y, behavior: "instant" });
      const { x, y } = corner();
      const small = (off: number) => (Math.abs(off) < 1 ? off : 0);
      rest.current = { x: small(x - want.x), y: small(y - want.y) };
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
      if (fitted.current) cancelAnimationFrame(gliding.current);
      settle();
    });
    // Its border box: a scrollbar that comes is no other size.
    watcher.observe(frame.current!, { box: "border-box" });
    watcher.observe(sheet.current!);
    return () => watcher.disconnect();
  }, [frame, narrow, sheet, show, whole]);

  useEffect(() => {
    const on = frame.current!;
    const canvas = on.parentElement!;
    const spot = (event: { clientX: number; clientY: number }): Spot => {
      const { left, top } = on.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    /*
     * A wheel zooms, unless it scrolls the page: it did so as the canvas came under it, or it
     * begins downwards with all in sight, where a smaller canvas would show nothing more.
     */
    let turned = -Infinity;
    let passing = false;
    const onAnyWheel = (event: WheelEvent) => {
      if (event.timeStamp - turned > PAUSE_MS) {
        const down = event.deltaY > Math.abs(event.deltaX) && !event.ctrlKey && !event.shiftKey;
        const all = fitted.current && !canvas.hasAttribute("data-full");
        passing = !canvas.contains(event.target as Node) || (down && all);
      }
      turned = event.timeStamp;
    };
    const onWheel = (event: WheelEvent) => {
      if (narrow() || !event.cancelable) return;
      const unit = [1, 33, 100][event.deltaMode]!;
      const [x, y] = [event.deltaX * unit, event.deltaY * unit];
      if (passing) {
        // Left to itself the browser would scroll what is in the frame.
        if (!on.hasAttribute("data-moves")) return;
        event.preventDefault();
        window.scrollBy({ top: y, behavior: "instant" });
        return;
      }
      event.preventDefault();
      // Two fingers on a touchpad come as a wheel with Ctrl, in much smaller steps.
      if (event.ctrlKey) zoomTo(scale.current * Math.exp(-within(y, 12) / 100), spot(event));
      else if (event.shiftKey || Math.abs(x) > Math.abs(y))
        on.scrollBy({ left: x || y, behavior: "instant" });
      else zoomTo(scale.current * Math.exp(-within(y, 240) / 850), spot(event));
    };

    /* A mouse drags; a finger scrolls by itself. */
    let last: Spot | null = null;
    let travelled = 0;
    const onDown = (event: PointerEvent) => {
      used.current = true;
      if (event.button !== 0 || event.pointerType === "touch" || narrow()) return;
      // Not a pull at a scrollbar.
      const { x, y } = spot(event);
      if (x > on.clientWidth || y > on.clientHeight) return;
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
      if (!on.hasAttribute("data-dragging")) {
        on.setAttribute("data-dragging", "");
        // The press has put the focus on a card, which lights it.
        if (on.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      }
      on.scrollBy({ left: x, top: y, behavior: "instant" });
    };
    const onUp = () => {
      last = null;
      on.removeAttribute("data-dragging");
    };
    // A link is not dragged out of the canvas.
    const onDragStart = (event: DragEvent) => event.preventDefault();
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
    window.addEventListener("wheel", onAnyWheel, { capture: true, passive: true });
    canvas.addEventListener("wheel", onWheel, active);
    on.addEventListener("dragstart", onDragStart);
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
      window.removeEventListener("wheel", onAnyWheel, { capture: true });
      canvas.removeEventListener("wheel", onWheel);
      on.removeEventListener("dragstart", onDragStart);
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
