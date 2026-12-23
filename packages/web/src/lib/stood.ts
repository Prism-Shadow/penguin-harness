/**
 * When a question on screen may be answered: once it has stood in view, its buttons in one place,
 * for STOOD_MS.
 *
 * A question can come up right under the pointer: the next one as the one before it is answered,
 * the same call asked again, a card that moves as something above it closes. The second press of a
 * double click, or a hand already on its way, would answer what nobody has read. So a press counts
 * only then, whatever gives it: a mouse, a finger or a key.
 *
 * The buttons look the same all the while. A press that comes too early decides nothing, and the
 * card says so: it is ringed. A press on the card itself also brings the focus to it, unless that is
 * in it already; a key from elsewhere leaves it, as somebody may be writing there.
 *
 * It always comes to be answered. Text that arrives above a card at the conversation's end does not
 * move its buttons, a person's own scrolling does not count as a move, and buttons that never come
 * to rest are held for MOVING_MS and no longer.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/** As long as the terminal's prompt waits (SETTLE_MS): long enough to see that it is a new question. */
export const STOOD_MS = 700;
/** The longest that moving buttons hold an answer. */
const MOVING_MS = 2000;
/** How far the buttons may shift and still count as standing. */
const MOVED_PX = 8;
/** A move this soon after a wheel, a finger or a key that scrolls is the person's own. */
const HAND_MS = 300;
/** How often a waiting question is looked at. Nothing else says that it has moved or is covered. */
const LOOK_MS = 100;
const SCROLL_KEYS = /^(Arrow|Page|Home$|End$)/;

/** Whether a part of `card` is in sight, at its middle height and `inwards` from its left edge. */
function shows(card: HTMLElement, part: Element, inwards: number): boolean {
  const { left, top, height } = part.getBoundingClientRect();
  return card.contains(document.elementFromPoint(left + inwards, top + height / 2));
}

/** Where a question's buttons are in the window and which of them can be pressed; null while none can. */
function placeOf(card: HTMLElement): number[] | null {
  if (document.hidden) return null;
  const place: number[] = [];
  let open = false;
  for (const button of card.querySelectorAll("[data-decision]")) {
    const { left, top, width } = button.getBoundingClientRect();
    const free = shows(card, button, width / 2);
    open ||= free;
    // What lay over a button and is gone counts as a move of it.
    place.push(left, top, free ? 2 * MOVED_PX : 0);
  }
  return open ? place : null;
}

/** The box `card` scrolls in; null for the window. */
function scrollerOf(card: HTMLElement): HTMLElement | null {
  let box = card.parentElement;
  while (
    box &&
    !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))
  )
    box = box.parentElement;
  return box;
}

/**
 * Brings the start of a card that fits its pane but begins above it, and one that is `out` of view,
 * which only a screen reader can press, by its buttons. Whether there was any need.
 */
function bring(card: HTMLElement, head: number, out: boolean): boolean {
  const box = scrollerOf(card);
  const pane = box?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  const { height, bottom } = card.getBoundingClientRect();
  // Its title: with that in sight, all of the card down to the buttons is.
  const start = card.firstElementChild ?? card;
  const above = pane.top + head - start.getBoundingClientRect().top;
  const fits = height <= pane.bottom - pane.top - head;
  const move =
    fits && above > 1 && !shows(card, start, 4) ? -above : out ? bottom - pane.bottom : 0;
  if (move !== 0) (box ?? document.scrollingElement)?.scrollBy(0, move);
  return move !== 0;
}

/** The ring of a card that says so: the one it has when the keyboard brings the focus to it. */
export const EARLY_RING =
  "data-early:ring-2 data-early:ring-ring data-early:ring-offset-2 data-early:ring-offset-background";

/** The cards that say a press came too early, each until it can be answered. */
const early = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Shows on `card` that a press came too early: `data-early`, for its ring. */
export function sayEarly(card: HTMLElement): void {
  clearTimeout(early.get(card));
  card.dataset.early = "";
  early.set(
    card,
    setTimeout(() => delete card.dataset.early, STOOD_MS),
  );
}

/** Whether the buttons are in another place than before. */
const isElsewhere = (place: number[], before: number[]) =>
  place.some((at, i) => Math.abs(at - (before[i] ?? 0)) > MOVED_PX);

/**
 * Watches the question in `card`; `asked` is what it asks, and another one starts anew. `head` is
 * the height of what lies over the pane's top edge. The function it returns is called for every
 * press and says whether that press is an answer.
 */
export function useStood(card: RefObject<HTMLElement | null>, asked: unknown, head = 0) {
  /** Since when it has been in view, where, when that changed last and since when it keeps changing. */
  const stands = useRef({ since: 0, place: null as number[] | null, moved: 0, moving: 0 });
  /** When the person last scrolled. */
  const hand = useRef(-Infinity);
  /** One press brings a card into view; from then on it is answered where it stands. */
  const brought = useRef(false);

  useLayoutEffect(() => {
    // A document without a layout (a test's) can't say where anything stands.
    if (typeof document.elementFromPoint !== "function") return;
    const look = () => {
      const now = performance.now();
      const place = card.current && placeOf(card.current);
      const was = stands.current;
      if (place === null || was.place === null) {
        stands.current = { since: now, place, moved: -Infinity, moving: -Infinity };
      } else if (isElsewhere(place, was.place)) {
        was.place = place;
        if (now - hand.current <= HAND_MS) return;
        if (now - was.moved >= STOOD_MS) was.moving = now;
        was.moved = now;
      }
    };
    stands.current.place = null;
    brought.current = false;
    look();
    // Just after a frame: in between, text that has arrived may not have been scrolled for yet.
    let after: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(
      () => requestAnimationFrame(() => (after = setTimeout(look))),
      LOOK_MS,
    );
    const scrolls = (event: Event) => {
      if (event instanceof KeyboardEvent && !SCROLL_KEYS.test(event.key)) return;
      hand.current = performance.now();
    };
    // What moves after a press is no longer the scrolling before it.
    const pressed = () => void setTimeout(() => (hand.current = -Infinity));
    const listening = new AbortController();
    const options = { capture: true, passive: true, signal: listening.signal };
    for (const type of ["wheel", "touchmove", "keydown"])
      window.addEventListener(type, scrolls, options);
    window.addEventListener("click", pressed, options);
    return () => {
      clearInterval(timer);
      clearTimeout(after);
      listening.abort();
    };
  }, [asked, card]);

  return useCallback(() => {
    const el = card.current;
    if (!el) return false;
    if (typeof document.elementFromPoint !== "function") return true;
    const now = performance.now();
    const { since, place, moved, moving } = stands.current;
    const at = placeOf(el);
    const rests =
      at !== null &&
      place !== null &&
      now - since >= STOOD_MS &&
      (now - moved >= STOOD_MS || now - moving >= MOVING_MS) &&
      // What has happened since the last look: the person's own scrolling, or nothing.
      (now - hand.current <= HAND_MS || !isElsewhere(at, place));
    if ((rests || at === null) && !brought.current) {
      brought.current = bring(el, head, at === null);
      if (brought.current) return false;
    }
    if (!rests) {
      sayEarly(el);
      if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }
    return rests;
  }, [card, head]);
}
