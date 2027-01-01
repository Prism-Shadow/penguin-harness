/**
 * The ball gets out of the way on a phone. From the `sm` breakpoint up the transcript keeps a
 * gutter for the ball (launcher-geometry.ts); below it the ball floats over the transcript, and
 * may come to rest on a button, a field or a terminal. Once the page is still, a ball that covers
 * one slides to the free height nearest the place the user chose, which stays as it was. It moves
 * for that reason alone: a ball that covers nothing stays where it is, also away from that place,
 * so scrolling does not send it back and forth.
 *
 * Still means: no scroll and no change of the transcript's height for STILL_MS, no finger on the
 * screen, and nothing typed for TYPING_MS. A slide under way stops when any of these begins.
 */
import { useEffect, useRef, type RefObject } from "react";
import type { SpringDriver } from "@prismshadow/penguin-ui";
import { SPRING_DEFAULT } from "@prismshadow/penguin-ui";

import { clearLauncherTop, type LauncherObstacle } from "./dock-launcher-state";

const STILL_MS = 250;
const TYPING_MS = 1000;
/** Tailwind's `max-sm`: where the transcript keeps no gutter for the ball. */
const OVER_TRANSCRIPT = "(width < 40rem)";
/** Buttons the ball must not lie on, unless they run across the page: those are there beside it. */
const BUTTONS = 'button, [role="button"]';
/** Fields and terminals, which it must not lie on at any width. `.xterm` is a terminal's root. */
const FIELDS = 'input, textarea, select, [role="slider"], [contenteditable="true"], .xterm';
/** The transcript's column: its height changes with any card in it. */
const COLUMN = "[data-find-region] > *";

/** The controls in `body` that share the ball's width, as heights from the ball's own origin. */
function obstacles(body: Element, root: Element, ball: Element, origin: number) {
  // The caption is wider than the ball and hangs from it.
  const own = [ball, ...ball.children].map((part) => part.getBoundingClientRect());
  const left = Math.min(...own.map((box) => box.left));
  const right = Math.max(...own.map((box) => box.right));
  const found: LauncherObstacle[] = [];
  const across = body.clientWidth / 2;
  for (const control of body.querySelectorAll(`${BUTTONS}, ${FIELDS}`)) {
    if (root.contains(control)) continue;
    const box = control.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || box.right <= left || box.left >= right) continue;
    if (box.width > across && !control.matches(FIELDS)) continue;
    if (!control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    found.push({ top: box.top - origin, bottom: box.bottom - origin });
  }
  return found;
}

export interface LauncherDodge {
  /** Where the ball went to get out of the way; null while it is at the place the user chose. */
  away: RefObject<number | null>;
  /** The room changed: looks again once the page is still. */
  look: RefObject<() => void>;
}

export function useLauncherDodge(launcher: {
  rootRef: RefObject<HTMLElement | null>;
  ballRef: RefObject<HTMLElement | null>;
  y: SpringDriver;
  bodyHeight: () => number;
  /** The place the user chose, in the room there is now. */
  chosenTop: () => number;
  /** The user holds the ball, or its entries are out. */
  busy: () => boolean;
  reducedMotion: () => boolean;
}): LauncherDodge {
  const latest = useRef(launcher);
  latest.current = launcher;
  const away = useRef<number | null>(null);
  const look = useRef(() => {});

  useEffect(() => {
    const body = latest.current.rootRef.current?.parentElement;
    if (!body) return;
    let timer = 0;
    let typed = -TYPING_MS;
    let touching = false;
    let sliding = false;
    let column: Element | null = null;

    const wait = (ms = STILL_MS) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, ms);
    };
    const hold = () => {
      if (!sliding) return;
      sliding = false;
      away.current = latest.current.y.stop()[0];
    };
    function check() {
      const { rootRef, ballRef, y, bodyHeight, chosenTop, busy, reducedMotion } = latest.current;
      const root = rootRef.current;
      const ball = ballRef.current;
      if (!root || !ball || !body || touching || busy()) return;
      if (!window.matchMedia(OVER_TRANSCRIPT).matches) return;
      const typing = typed + TYPING_MS - performance.now();
      if (typing > 0) return wait(typing);
      const origin = root.getBoundingClientRect().top - y.value;
      const top = clearLauncherTop(
        y.value,
        chosenTop(),
        bodyHeight(),
        obstacles(body, root, ball, origin),
      );
      if (top === y.value) return;
      away.current = top;
      if (reducedMotion()) return y.set(top);
      sliding = true;
      y.animateTo(top, SPRING_DEFAULT, { onSettle: () => (sliding = false) });
    }

    const onScroll = () => {
      hold();
      wait();
    };
    const onTyped = () => {
      hold();
      typed = performance.now();
      wait();
    };
    // A finger resting on the screen sends no scroll, and the page still moves with it. One on the
    // ball itself is the ball's own gesture: where the user puts it, it stays until the page moves.
    const onTouch = (event: TouchEvent) => {
      touching = event.touches.length > 0;
      if (event.target instanceof Node && latest.current.rootRef.current?.contains(event.target))
        return;
      if (touching) hold();
      else wait();
    };

    // The transcript comes and goes under the launcher (history loading, another conversation).
    const resized = new ResizeObserver(() => wait());
    const follow = () => {
      if (column?.isConnected) return;
      column = body.querySelector(COLUMN);
      resized.disconnect();
      if (column) resized.observe(column);
    };
    const mounted = new MutationObserver(follow);
    follow();
    mounted.observe(body, { childList: true, subtree: true });
    look.current = () => wait();
    wait();

    // Whoever takes the ball ends its slide (the drag stops the spring itself).
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && latest.current.rootRef.current?.contains(event.target))
        sliding = false;
    };

    const passive = { capture: true, passive: true };
    body.addEventListener("scroll", onScroll, passive);
    window.addEventListener("pointerdown", onPointer, passive);
    window.addEventListener("keydown", onTyped, passive);
    window.addEventListener("input", onTyped, passive);
    for (const type of ["touchstart", "touchend", "touchcancel"] as const)
      window.addEventListener(type, onTouch, passive);
    return () => {
      window.clearTimeout(timer);
      resized.disconnect();
      mounted.disconnect();
      look.current = () => {};
      body.removeEventListener("scroll", onScroll, passive);
      window.removeEventListener("pointerdown", onPointer, passive);
      window.removeEventListener("keydown", onTyped, passive);
      window.removeEventListener("input", onTyped, passive);
      for (const type of ["touchstart", "touchend", "touchcancel"] as const)
        window.removeEventListener(type, onTouch, passive);
    };
  }, []);

  return { away, look };
}
