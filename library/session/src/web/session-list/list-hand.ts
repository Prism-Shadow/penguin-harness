/** How long after the hand is gone the list may move: a tap's click still comes after its touch. */
const LETS_GO_MS = 500;
/** A pointer that has not moved for this long, while the reader types elsewhere, is only parked. */
const PARKED_MS = 1000;
/** What a menu of the list leaves on the row or the button it belongs to. */
const OPEN_MENU = '[data-popup-open], [aria-haspopup][aria-expanded="true"]';

export interface ListHand {
  /** Whether the reader has a hand on the list. */
  readonly on: boolean;
  stop: () => void;
}

/**
 * Watches whether the reader has a hand on the sidebar: the pointer over it, a finger on it, the
 * keyboard's focus in it or a menu of it open. `onGone` is called a moment after the last of them
 * ends, which is when rows may change place without another one coming under the press.
 */
export function watchHand(root: HTMLElement, onGone: () => void): ListHand {
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  let on = false;
  let over = false;
  let movedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const holds = () => {
    if (over || root.querySelector(OPEN_MENU) !== null) return true;
    const focused = doc.activeElement;
    // A click leaves the focus on its row too, but not as the keyboard's.
    return focused !== null && root.contains(focused) && focused.matches(":focus-visible");
  };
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
  const letGo = () => {
    over = false;
    if (on) timer ??= setTimeout(look, LETS_GO_MS);
  };

  const pointer = () => {
    on = over = true;
    movedAt = performance.now();
  };
  const focus = () => {
    if (!holds()) return;
    on = true;
    if (!over) timer ??= setTimeout(look, LETS_GO_MS);
  };
  const key = (e: KeyboardEvent) => {
    if (!over || (e.target instanceof Node && root.contains(e.target))) return;
    if (performance.now() - movedAt > PARKED_MS) letGo();
  };

  root.addEventListener("pointerenter", pointer);
  root.addEventListener("pointermove", pointer, { passive: true });
  root.addEventListener("pointerdown", pointer);
  root.addEventListener("pointerleave", letGo);
  root.addEventListener("focusin", focus);
  doc.addEventListener("keydown", key, true);
  win.addEventListener("blur", letGo);
  return {
    get on() {
      return on;
    },
    stop() {
      clearTimeout(timer);
      root.removeEventListener("pointerenter", pointer);
      root.removeEventListener("pointermove", pointer);
      root.removeEventListener("pointerdown", pointer);
      root.removeEventListener("pointerleave", letGo);
      root.removeEventListener("focusin", focus);
      doc.removeEventListener("keydown", key, true);
      win.removeEventListener("blur", letGo);
    },
  };
}
