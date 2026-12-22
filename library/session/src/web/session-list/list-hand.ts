import { inEditable, writesText } from "@prismshadow/penguin-web/internal";

/** How long after the hand is gone the list may move: a tap's click still comes after its touch. */
const LETS_GO_MS = 500;
/** A pointer that has not moved for this long, while the reader types, is only parked. */
const PARKED_MS = 1000;
/** What a menu of the list leaves on the row or the button it belongs to. */
const OPEN_MENU = '[data-popup-open], [aria-haspopup][aria-expanded="true"]';

export interface ListHand {
  /** Whether the reader has a hand on the list. */
  readonly on: boolean;
  stop: () => void;
}

/**
 * Watches whether the reader has a hand on the sidebar: the pointer over it, a finger on it,
 * something of it being dragged, the keyboard on something in it or a menu of it open. `onGone` is
 * called a moment after the last of them ends, which is when rows may change place without another
 * one coming under the press.
 *
 * One hand is enough to say where the reader is: a pointer at rest does not count while they type,
 * the list's own search box included, nor the keyboard's focus once the pointer moves elsewhere.
 */
export function watchHand(root: HTMLElement, onGone: () => void): ListHand {
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  let on = false;
  let over = false;
  let touching = false;
  let dragging = false;
  let keys = false;
  let movedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const inRoot = (e: Event) => e.target instanceof Node && root.contains(e.target);
  /** The keyboard's focus on a row, a heading or a button. A click leaves its own, which is not. */
  const focused = () => {
    const at = doc.activeElement;
    return at !== null && root.contains(at) && at.matches(":focus-visible") && !inEditable(at);
  };
  const holds = () =>
    over || touching || dragging || (keys && focused()) || root.querySelector(OPEN_MENU) !== null;
  // Asked again while a menu is open or the focus is inside: neither says so when it ends.
  const look = () => {
    timer = undefined;
    if (!on || over) return;
    if (holds()) timer = setTimeout(look, LETS_GO_MS);
    else {
      on = false;
      onGone();
    }
  };
  const lookSoon = () => {
    if (on) timer ??= setTimeout(look, LETS_GO_MS);
  };
  const letGo = () => {
    over = false;
    lookSoon();
  };

  const pointer = () => {
    on = over = true;
    movedAt = performance.now();
  };
  // A drag takes the pointer's own events away, and a finger that scrolls does too.
  const drag = () => {
    on = dragging = true;
  };
  const drop = () => {
    if (!dragging) return;
    dragging = false;
    letGo();
  };
  const touch = (e: TouchEvent) => {
    touching = e.touches.length > 0;
    if (touching) on = true;
    else letGo();
  };
  const moved = (e: Event) => {
    // The pointer moves again: the drag is over, whatever became of the row that would say so.
    drop();
    if (!inRoot(e)) keys = false;
  };
  const focus = () => {
    if (!focused()) return;
    on = keys = true;
    lookSoon();
  };
  const key = (e: KeyboardEvent) => {
    if (inRoot(e) && !inEditable(e.target as Node)) focus();
    else if (over && writesText(e) && performance.now() - movedAt > PARKED_MS) letGo();
  };

  const away = () => {
    keys = false;
    letGo();
  };
  // Back in the window with the pointer still on the list: it says nothing until it moves.
  const back = () => {
    if (root.matches(":hover")) pointer();
  };

  const stop = new AbortController();
  const heard = { signal: stop.signal, passive: true };
  root.addEventListener("pointerenter", pointer, heard);
  root.addEventListener("pointermove", pointer, heard);
  root.addEventListener("pointerdown", pointer, heard);
  root.addEventListener("pointerleave", letGo, heard);
  root.addEventListener("touchstart", touch, heard);
  root.addEventListener("touchend", touch, heard);
  root.addEventListener("touchcancel", touch, heard);
  root.addEventListener("dragstart", drag, heard);
  root.addEventListener("focusin", focus, heard);
  doc.addEventListener("dragend", drop, { ...heard, capture: true });
  doc.addEventListener("pointermove", moved, { ...heard, capture: true });
  doc.addEventListener("keydown", key, { ...heard, capture: true });
  win.addEventListener("blur", away, heard);
  win.addEventListener("focus", back, heard);
  return {
    get on() {
      return on;
    },
    stop() {
      clearTimeout(timer);
      stop.abort();
    },
  };
}
