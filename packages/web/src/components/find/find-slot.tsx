/**
 * The find bar's place in a conversation's header (find-bar.tsx draws itself into it).
 *
 * The header lays the slot out by its own width and gives it a line of its own where the title and
 * the buttons leave no room, so the bar never stands over either. That line makes the header
 * taller; `openSlot` moves the transcript's scroll offset by the same amount in the same frame,
 * so the text being read stays where it is.
 */
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { usePaneFocus } from "../../lib/page-focus";

const slots = new Set<HTMLElement>();
const listeners = new Set<() => void>();
let version = 0;
function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** The place itself, in the header of a conversation. A page off screen offers none. */
export function FindSlot({ className }: { className?: string }) {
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
  return <div ref={ref} data-find-slot data-no-drag className={className} />;
}

/** Changes whenever a slot comes, goes or moves to the front. */
export function useFindSlots(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
}

const PAGE = "[data-workspace-page]";
const headerOf = (slot: HTMLElement): HTMLElement => slot.parentElement ?? slot;

/** Whether the slot's header is on screen: its page is shown and no full-screen dock covers it. */
function reachable(slot: HTMLElement): boolean {
  const page = slot.closest(PAGE);
  if (page !== null && !page.hasAttribute("data-pane")) return false;
  const header = headerOf(slot);
  const box = header.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  // What is drawn there apart from the bar itself, which floats over the header until it has a slot.
  const top = document
    .elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2)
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

/**
 * Opens the slot's line in its header (`data-find-open`) and keeps the transcript under it where
 * it is while the header's height changes; the returned function closes the line again.
 */
export function openSlot(slot: HTMLElement): () => void {
  const header = headerOf(slot);
  const page: HTMLElement | Document = slot.closest<HTMLElement>(PAGE) ?? document;
  const transcript = () => page.querySelector<HTMLElement>('[data-find-region="conversation"]');
  let height = 0;
  let top = 0;
  let atEnd = false;
  const read = (el: HTMLElement): void => {
    top = el.scrollTop;
    atEnd = el.scrollHeight - el.clientHeight - top <= 1;
  };
  const settle = (): void => {
    const next = header.getBoundingClientRect().height;
    const el = transcript();
    if (el !== null && next !== height) {
      // Read before the change: a header that shrank let the browser clamp the offset already. A
      // view at the end stays there, whatever a streaming reply added in the same frame.
      el.scrollTop = atEnd ? el.scrollHeight : top + next - height;
      read(el);
    }
    height = next;
  };
  const onScroll = (event: Event): void => {
    const el = transcript();
    if (el !== null && event.target === el) read(el);
  };

  height = header.getBoundingClientRect().height;
  const el = transcript();
  if (el !== null) read(el);
  header.setAttribute("data-find-open", "");
  settle();
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(settle);
  observer?.observe(header);
  page.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    observer?.disconnect();
    page.removeEventListener("scroll", onScroll, { capture: true });
    const last = transcript();
    if (last !== null) read(last);
    header.removeAttribute("data-find-open");
    if (header.isConnected) settle();
  };
}
