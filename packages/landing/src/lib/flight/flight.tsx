/**
 * The penguin that carries the story from section to section.
 *
 * A section draws its own penguin where it belongs and names the place with `useFlightAnchor`. That
 * drawing is always there: without a flight (a narrow screen, reduced motion, no JavaScript yet)
 * nothing is missing. Where there is room, one penguin in a fixed layer (`FlightLayer`, mounted
 * once) flies to an anchor as it scrolls in, and the anchor's own drawing waits, hidden, until it
 * has landed. The page's own scroll drives it; the layer takes no clicks and is hidden from
 * assistive technology.
 */
import { useCallback, useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "../reduced-motion";
import { FlyingPenguin } from "./penguin";
import { flown, glide, handOver, leanOn, pointOn } from "./route";
import type { Point } from "./route";
import { onScrollFrame } from "./ticker";
import "./flight.css";

export type FlightName = "hero" | "loop" | "harness" | "canvas" | "close";

export interface FlightAnchorOptions {
  /**
   * How the penguin gets here: from another anchor, which it leaves as this one scrolls in; from
   * the screen's left edge ("left"); or not at all (null, the default): it is simply here.
   */
  from?: FlightName | "left" | null;
  /** From the left: how far above the landing place it glides in, in px. Keep that line free of text. */
  rise?: number;
  /** From an anchor: how far its way bends to the right, in px, to pass beside text. */
  bow?: number;
  /** Where on the screen this place stands when the penguin has landed: 0 the top, 1 the bottom. */
  land?: number;
  /** Called once, when it has landed; without a flight, when this place has reached `land`. */
  onLand?: () => void;
}

interface Anchor extends FlightAnchorOptions {
  element: HTMLElement;
  /** Shown progress: it follows the scroll's a little behind, so a wheel's jumps read as flight. */
  shown: number;
  landed: boolean;
}

const anchors = new Map<FlightName, Anchor>();
const DEFAULT_RISE = 200;
const DEFAULT_LAND = 0.62;
/** Narrower than this there is no way past the text. */
export const FLIGHT_FROM = 1024;
/** Share of the remaining way covered per 60th of a second. */
const FOLLOW = 0.16;

/** Marks the element the ref is put on as a place the penguin lands on; its box is the size. */
export function useFlightAnchor<T extends HTMLElement>(
  name: FlightName,
  options: FlightAnchorOptions = {},
) {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
    const anchor = anchors.get(name);
    if (anchor) Object.assign(anchor, options);
  });
  return useCallback(
    (element: T | null) => {
      if (!element) return;
      anchors.set(name, { ...latest.current, element, shown: 0, landed: false });
      return () => {
        anchors.delete(name);
      };
    },
    [name],
  );
}

function perch(anchor: Anchor | undefined, here: boolean) {
  if (anchor) anchor.element.dataset.perched = String(here);
}

const centre = (box: DOMRect): Point => ({
  x: box.left + box.width / 2,
  y: box.top + box.height / 2,
});

export function FlightLayer() {
  const bird = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    if (reduced) return;
    let before = 0;
    const stop = onScrollFrame((now) => {
      const el = bird.current;
      if (!el) return;
      const frames = Math.min(4, before === 0 ? 1 : (now - before) / (1000 / 60));
      before = now;
      const screen = window.innerHeight;
      const flying = window.innerWidth >= FLIGHT_FROM;
      const left = document.documentElement.scrollHeight - screen - window.scrollY;
      const away = new Set<Anchor>();
      let inAir: { anchor: Anchor; box: DOMRect } | null = null;
      let moving = false;

      for (const anchor of anchors.values()) {
        const box = anchor.element.getBoundingClientRect();
        const y = centre(box).y;
        // Glided in, it stays: that way is flown once. A hand-over is played back by scrolling back.
        const target =
          anchor.landed && anchor.from === "left"
            ? 1
            : flown(y, screen, anchor.land ?? DEFAULT_LAND, left);
        if (!anchor.from || !flying) {
          anchor.shown = target;
        } else if (y < 0 || Math.abs(target - anchor.shown) < 0.002) {
          // Off the top there is nobody to fly for; and the last hair's breadth is no flight.
          anchor.shown = target;
        } else {
          anchor.shown += (target - anchor.shown) * (1 - (1 - FOLLOW) ** frames);
          moving = true;
        }
        if (anchor.from && flying) {
          if (anchor.shown < 1) away.add(anchor);
          const source = anchor.from === "left" ? undefined : anchors.get(anchor.from);
          if (source && anchor.shown > 0) away.add(source);
          if (anchor.shown > 0 && anchor.shown < 1) inAir = { anchor, box };
        }
        if (anchor.shown >= 1 && !anchor.landed) {
          anchor.landed = true;
          anchor.onLand?.();
        }
      }
      for (const anchor of anchors.values()) perch(anchor, !away.has(anchor));

      el.style.opacity = inAir ? "1" : "0";
      if (inAir) {
        const { anchor, box } = inAir;
        const t = anchor.shown;
        const source =
          anchor.from && anchor.from !== "left" ? anchors.get(anchor.from)?.element : undefined;
        const start = source?.getBoundingClientRect();
        const route = start
          ? handOver(centre(start), centre(box), anchor.bow ?? 0)
          : glide(centre(box), anchor.rise ?? DEFAULT_RISE, box.width);
        const at = pointOn(route, t);
        const width = start ? start.width + (box.width - start.width) * t : box.width;
        el.style.transform = `translate(${at.x}px, ${at.y}px) rotate(${leanOn(route, t)}deg) scale(${width / 100})`;
      }
      return moving;
    });
    return () => {
      stop();
      for (const anchor of anchors.values()) delete anchor.element.dataset.perched;
    };
  }, [reduced]);
  return (
    <div className="flight-layer" aria-hidden="true">
      <div ref={bird} className="flight-bird">
        <FlyingPenguin />
      </div>
    </div>
  );
}
