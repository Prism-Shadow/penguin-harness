/**
 * The keys that answer a waiting approval from wherever the focus is, the message box included
 * (`approval.allow`, `approval.deny`). They carry a modifier, so nothing a person types answers.
 *
 * Nobody approves what they have not seen. One card at a time takes the keys: the one holding the
 * focus, else the first that shows, the page in front before any beside it. It answers them, and
 * its buttons show them undimmed, once
 * - each part of it has stood in view for STOOD_MS, from its title down, and so has the whole of a
 *   command that scrolls in its own box;
 * - it is in view whole, or by its buttons where it is taller than the pane.
 * Until then a press decides nothing: it brings what has not been seen. As the keys pass to another
 * card the time starts again, so a second press never answers what has only just moved up. A key
 * answers once until it is let go, whatever its repeats look like by the time they arrive.
 *
 * Enter and Space on a card's own button are such keys too. As the keyboard enters a card that fits
 * its pane, the card comes into view whole. A click, and a screen reader's press, which is no key,
 * decide as soon as the card has stood in view (lib/stood.ts): nobody has to scroll through for them.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import {
  ariaChord,
  currentPlatform,
  keyboardLayout,
  onCommand,
  useDisplayedBinding,
  STOOD_MS,
  sayEarly,
  sayReaderJump,
  usePaneFocus,
  chordKeys,
} from "@prismshadow/penguin-web/internal";

/** How closely a card is looked over, down its side. */
const STEP = 32;
const EDGE = 2;
/** What lies over a conversation's edges: a work group's head, the message box's foot. */
const HEAD = 56;
const FOOT = 16;

/** Each waiting card on screen, and whether its page is the one in front. */
const cards = new Map<HTMLElement, boolean>();
/** How far down a card, or a box that scrolls in it, has stood in view. */
const seen = new WeakMap<Element, number>();
let next: HTMLElement | null = null;
let armed = false;
let stands = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let release: (() => void) | null = null;
const readers = new Set<() => void>();

const action = (card: Element, decision?: "allow" | "deny") =>
  card.querySelector<HTMLElement>(
    `[data-slot="confirmation-action"]${decision ? `[data-decision="${decision}"]` : ""}`,
  );

/** The boxes that scroll in a card and hold what it would do. Of a file's content the start does, and so of
 *  a change to one, whose box is a Diff and no code box: the card says how much of it is below. */
const boxes = (card: HTMLElement) =>
  [
    ...card.querySelectorAll<HTMLElement>('[data-slot="code-block-content"]:not([data-sample])'),
  ].filter((box) => box.scrollHeight > box.clientHeight + 1);

/** Where the page shows a card: its scroller, and that one's height without what lies over it. */
function pane(card: HTMLElement) {
  let box = card.parentElement;
  while (
    box &&
    !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))
  )
    box = box.parentElement;
  const { top, bottom } = box?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  return { box, top: top + HEAD, bottom: bottom - FOOT };
}

/** The cards that wait, in the order the keys take them. */
function waiting(): HTMLElement[] {
  const rank = (card: HTMLElement) =>
    card.contains(document.activeElement) ? 0 : cards.get(card) ? 1 : 2;
  return [...cards.keys()]
    .filter(
      (card) =>
        !card.closest("[inert]") && card.checkVisibility?.({ visibilityProperty: true }) !== false,
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1),
    );
}

/** What shows of a card now, with nothing over it, taken together with what was seen before. */
function look(card: HTMLElement) {
  const { left, top, width, height } = card.getBoundingClientRect();
  const room = pane(card);
  const tall = height > room.bottom - room.top;
  const end = Math.max(height - EDGE, 2 * EDGE);
  const shows = (x: number, y: number) =>
    !document.hidden && card.contains(document.elementFromPoint?.(x, y) ?? null);
  const side = left + Math.min(width / 4, 24);
  /** How far down it shows from a point on. */
  const reach = (from: number) => {
    if (!shows(side, top + from)) return 0;
    let y = from;
    while (y < end && shows(side, top + Math.min(y + STEP, end))) y = Math.min(y + STEP, end);
    return y;
  };
  const before = seen.get(card) ?? 0;
  const whole = reach(EDGE) >= end;
  const read = whole ? end : Math.max(before, reach(Math.max(before, EDGE)));
  const inner = boxes(card).map((box) => {
    const read = seen.get(box) ?? 0;
    const rect = box.getBoundingClientRect();
    const middle = rect.left + rect.width / 2;
    const from = shows(middle, rect.top + EDGE) ? rect.top : Math.max(rect.top, room.top);
    const to = shows(middle, rect.bottom - EDGE) ? rect.bottom : Math.min(rect.bottom, room.bottom);
    const next = from < to && shows(middle, from + EDGE) && shows(middle, to - EDGE);
    return next && box.scrollTop + from - rect.top <= read + 1
      ? Math.max(read, box.scrollTop + to - rect.top)
      : read;
  });
  const button = action(card)?.getBoundingClientRect();
  const atHand =
    (whole || tall) &&
    !!button &&
    shows(button.left + button.width / 2, button.top + button.height / 2);
  return { read, end, inner, tall, atHand };
}

const isSeen = (box: HTMLElement) => (seen.get(box) ?? 0) >= box.scrollHeight - EDGE;
const isRead = (card: HTMLElement, end: number) =>
  (seen.get(card) ?? 0) >= end && boxes(card).every(isSeen);

/** Off a Mac a focused shell keeps every Alt chord: the keys never get here, so none show. */
const shellHasKeys = () =>
  currentPlatform() !== "mac" && document.activeElement?.closest(".xterm") != null;

/** The card the keys are for: the first that shows, else the first. */
function first(): HTMLElement | null {
  const all = cards.size && !shellHasKeys() ? waiting() : [];
  const showing = all.find((card) => {
    const room = pane(card);
    const { top, bottom } = card.getBoundingClientRect();
    return bottom > room.top && top < room.bottom;
  });
  return showing ?? all[0] ?? null;
}

/** Looks again which card takes the keys and what shows of it. Cheap with nothing waiting. */
export function refreshApprovalKeys(): void {
  const card = first();
  const now = card && look(card);
  const before = armed && next;
  if (card !== next) {
    next = card;
    armed = false;
    stands = "";
  }
  if (!card || !now) clearTimeout(timer);
  else {
    armed &&= now.atHand && isRead(card, now.end);
    const as = JSON.stringify(now);
    if (as !== stands) {
      stands = as;
      clearTimeout(timer);
      if (!armed) timer = setTimeout(settle, STOOD_MS);
    }
  }
  if ((armed && next) !== before) for (const read of readers) read();
}

/** It has stood like this for STOOD_MS: what shows of it is seen. */
function settle(): void {
  const stood = stands;
  refreshApprovalKeys();
  if (!next || stands !== stood) return;
  const now = look(next);
  seen.set(next, now.read);
  boxes(next).forEach((box, at) => seen.set(box, now.inner[at]!));
  armed = now.atHand && isRead(next, now.end);
  if (armed) for (const read of readers) read();
}

/** Brings the first part of a card that has not been seen, and at last its buttons. */
function reveal(card: HTMLElement): void {
  const { read: shown, end, inner, tall } = look(card);
  const read = seen.get(card) ?? 0;
  // Something new shows already: it only has to stand its time.
  if (shown > read || boxes(card).some((box, at) => inner[at]! > (seen.get(box) ?? 0)))
    return sayEarly(card);
  const room = pane(card);
  const height = room.bottom - room.top;
  const box = read < end ? undefined : boxes(card).find((el) => !isSeen(el));
  // What was read last stays in sight, to read on from.
  const on = (at: number) => Math.max(0, at - STEP / 2);
  if (box) box.scrollTop = on(seen.get(box) ?? 0);
  let { top, bottom } = card.getBoundingClientRect();
  if (tall) {
    if (box) {
      const rect = box.getBoundingClientRect();
      top = rect.top + on(seen.get(box) ?? 0) - box.scrollTop;
      bottom = rect.bottom;
    } else top = read < end ? top + on(read) : bottom - height;
    bottom = Math.min(bottom, top + height);
  }
  bring(room, top, bottom);
  refreshApprovalKeys();
}

/** Scrolls a pane by as little as shows what lies between `top` and `bottom`, its start first. */
function bring(room: ReturnType<typeof pane>, top: number, bottom: number): void {
  const move = top < room.top ? top - room.top : Math.max(0, bottom - room.bottom);
  if (move !== 0) sayReaderJump(room.box);
  (room.box ?? document.scrollingElement)?.scrollBy(0, move);
}

/** Brings the first card that waits in a transcript into view. False while it holds none. */
export function showQuestion(transcript: HTMLElement): boolean {
  const card = waiting().find((one) => transcript.contains(one));
  if (card === undefined) return false;
  const { top, bottom } = card.getBoundingClientRect();
  bring(pane(card), top, bottom);
  refreshApprovalKeys();
  return true;
}

/** The browser brings no more than the button the keyboard is on: the rest of its card follows. */
function entered({ target }: FocusEvent): void {
  const el = target as HTMLElement;
  const card = el.closest<HTMLElement>('[data-slot="confirmation"]');
  if (!card || !cards.has(card) || !el.matches(":focus-visible")) return;
  const room = pane(card);
  const { top, bottom, height } = card.getBoundingClientRect();
  if (height <= room.bottom - room.top) bring(room, top, bottom);
}

/**
 * When each key still down was last heard. The browser marks a held key's repeats, but a copy of one
 * from an app's page has only what it was given: there, as long as a key could still be repeating,
 * it counts as held.
 */
const down = new Map<string, number>();
const REPEATS_MS = 2000;
let held = false;
function hearKey({ type, key, code, repeat, isTrusted }: KeyboardEvent): void {
  held = false;
  if (type === "keyup") {
    // macOS doesn't say which keys were let go while Cmd was down.
    if (key === "Meta") down.clear();
    else down.delete(code);
    return;
  }
  const now = performance.now();
  held = repeat || (!isTrusted && now - (down.get(code) ?? -Infinity) < REPEATS_MS);
  down.set(code, now);
}
if (typeof window !== "undefined")
  for (const type of ["keydown", "keyup"] as const) window.addEventListener(type, hearKey, true);

/** Whether the key now down on a button was turned away: Space presses only as it comes up. */
let refused = false;
function onButtonKey(event: KeyboardEvent): void {
  const card = event.currentTarget as HTMLElement;
  if (event.key !== "Enter" && event.key !== " ") return;
  if (!(event.target as Element).closest('[data-slot="confirmation-action"]')) return;
  if (event.type === "keydown" && !held) {
    refreshApprovalKeys();
    refused = !armed || next !== card;
    if (refused) reveal(card);
  }
  // Enter held down presses again and again: only the first of them counts.
  if (refused || (held && event.key === "Enter")) event.preventDefault();
}

function answer(decision: "allow" | "deny"): boolean {
  refreshApprovalKeys();
  if (!next) return false;
  if (held) return true;
  if (!armed) reveal(next);
  else {
    // The button's own click: a decision already on its way takes no second one.
    const button = action(next, decision);
    if (button?.getAttribute("aria-disabled") !== "true") button?.click();
  }
  return true;
}
onCommand("approval.allow", () => answer("allow"));
onCommand("approval.deny", () => answer("deny"));

function add(card: HTMLElement, inFront: boolean): () => void {
  if (!cards.size) {
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    // Where a browser does not say that scrolling has ended, each step of it is looked at.
    const scrolled = "onscrollend" in document ? "scrollend" : "scroll";
    document.addEventListener("focusin", entered, options);
    for (const type of ["focusin", "focusout", "visibilitychange", scrolled])
      document.addEventListener(type, refreshApprovalKeys, options);
    window.addEventListener("resize", refreshApprovalKeys, options);
    // A dialog over the page takes it out of reach, and hands it back after the focus.
    const reach = new MutationObserver(refreshApprovalKeys);
    reach.observe(document, { subtree: true, attributeFilter: ["inert"] });
    release = () => {
      listening.abort();
      reach.disconnect();
    };
  }
  cards.set(card, inFront);
  // Without a layout (a test's document) no card is in view and none takes the keys.
  const watch =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(refreshApprovalKeys, { threshold: [0, 0.25, 0.5, 0.75, 1] });
  watch?.observe(card);
  for (const type of ["keydown", "keyup"] as const) card.addEventListener(type, onButtonKey);
  return () => {
    watch?.disconnect();
    for (const type of ["keydown", "keyup"] as const) card.removeEventListener(type, onButtonKey);
    cards.delete(card);
    if (!cards.size) release?.();
    refreshApprovalKeys();
  };
}

/** Enters a waiting card. Whether it is the one the keys answer now. */
export function useApprovalKeys(ref: RefObject<HTMLElement | null>): boolean {
  const inFront = usePaneFocus();
  useEffect(() => (ref.current ? add(ref.current, inFront) : undefined), [inFront, ref]);
  return useSyncExternalStore(
    (read) => {
      readers.add(read);
      return () => readers.delete(read);
    },
    () => armed && next !== null && next === ref.current,
    () => false,
  );
}

/** One answer's keys, as its button shows them and says them to a screen reader. */
export function useApprovalKey(decision: "allow" | "deny", live: boolean) {
  const id = `approval.${decision}` as const;
  const chord = useDisplayedBinding(id);
  const letter = decision === "allow" ? "Y" : "N";
  const layout = keyboardLayout() ?? undefined;
  return {
    shortcut: chord && chordKeys(chord, currentPlatform(), layout),
    "aria-keyshortcuts": !live
      ? undefined
      : chord
        ? `${ariaChord(chord, currentPlatform(), layout)} ${letter}`
        : letter,
  };
}
