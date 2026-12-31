/**
 * The find bar's place in a conversation's header (find-bar.tsx draws itself into it).
 *
 * The header lays the slot out by its own width and gives it a line of its own where the title and
 * the buttons leave no room, so the bar never stands over either. That line makes the header
 * taller, and the text being read stays where it is: the transcript answers for its own offset
 * whenever its top edge moves (`holdPlace`, stream-follow.ts), so nothing here may touch it.
 */
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { ChatHeaderFind } from "@prismshadow/penguin-kit";
import { usePaneFocus } from "../../lib/page-focus";

const slots = new Set<HTMLElement>();
const listeners = new Set<() => void>();
let version = 0;
function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** The place itself, in the header of a conversation. A page off screen offers none. */
export function FindSlot() {
  const ref = useRef<HTMLDivElement>(null);
  const focused = usePaneFocus();
  useLayoutEffect(() => {
    const slot = ref.current;
    if (slot === null) return;
    slots.add(slot);
    changed();
    return () => {
      slots.delete(slot);
      changed();
    };
  }, [focused]);
  // Its buttons and results take the pointer: a header drags the desktop window.
  return <ChatHeaderFind ref={ref} data-find-slot data-no-drag />;
}

function follow(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const followNothing = () => () => undefined;

/**
 * Changes whenever a slot comes, goes or moves to the front, while the bar is `open`. A closed bar
 * must not hear of it: slots change while a page is being put on screen, and a render asked for
 * then makes React run the page's late effects in the same frame.
 */
export function useFindSlots(open: boolean): number {
  return useSyncExternalStore(open ? follow : followNothing, () => (open ? version : 0));
}

const PAGE = "[data-workspace-page]";
const headerOf = (slot: HTMLElement): HTMLElement => slot.parentElement ?? slot;

/** At most the height of a header's first line, px: the shell's row is lower than a pane's header. */
const TITLE_LINE = 30;

/** Whether the slot's header is on screen: its page is shown and no full-screen dock covers it. */
function reachable(slot: HTMLElement): boolean {
  const page = slot.closest(PAGE);
  if (page !== null && !page.hasAttribute("data-pane")) return false;
  const header = headerOf(slot);
  const box = header.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  // What is drawn there apart from the bar itself, which floats over the header until it has a slot.
  // Asked of the title's line: a notice may lie over the rest of a header with an open bar.
  const top = document
    .elementsFromPoint(box.left + box.width / 2, box.top + Math.min(box.height, TITLE_LINE) / 2)
    .find((el) => !el.closest("[data-find-panel]"));
  return top === undefined || header.contains(top);
}

/** The slot for a search of `region`: the one on its own page, or else the one last shown. */
export function findSlotFor(region: Element | null): HTMLElement | null {
  const shown = [...slots].filter(reachable);
  const page = region?.closest(PAGE) ?? null;
  return shown.find((slot) => page !== null && page.contains(slot)) ?? shown.at(-1) ?? null;
}

/**
 * Whether the page on screen has a header of its own, with its search and buttons in it. A bar
 * with no slot floats at the bottom there; elsewhere (a new conversation) that is the composer's
 * place and the top is free.
 */
export function pageHeaderShown(): boolean {
  return [...document.querySelectorAll('[data-slot="page-header"]')].some(
    (header) => !header.closest(`${PAGE}:not([data-pane])`) && header.getClientRects().length > 0,
  );
}

/** Opens the slot in its header (`data-find-open`); the returned function closes it again. */
export function openSlot(slot: HTMLElement): () => void {
  const header = headerOf(slot);
  header.setAttribute("data-find-open", "");
  return () => header.removeAttribute("data-find-open");
}
