/**
 * The strip under the header: the one place for a notice about the whole app that comes and goes on
 * its own (PenguinHarness out of reach, server-away-notice.tsx), while somebody reads or is about to
 * press something. So it moves nothing: it lies over the page, right under the header of the
 * conversation in front, or of the page, and is as wide as that.
 *
 * It hides nothing either. It is one line at every width, no taller than the air a page leaves
 * under its title and a conversation above its first message; what does not fit the line goes
 * behind its "?". A page without that air (an app's own page, a full-height list) gives it a row
 * of its own at the top instead.
 *
 * One strip at a time: whatever else uses it stays away while the server does (useServerReach).
 */
import {
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type FocusEvent,
  type RefObject,
} from "react";
import { AlertBanner } from "@prismshadow/penguin-kit";
import { usePresence } from "../lib/swap-fade";

/** The conversation's column under its header (chat/drop-zone.tsx), and a page's own head. */
const CONVERSATION = "[data-chat-region]";
const PAGE_HEAD = '[data-slot="page-header"], [data-slot="settings-hero"]';
/** A page's own box: what holds it reaches under the open sidebar (window-chrome.css). */
const PAGE = '[data-slot="page-bar"]';
/** The window's top row, and the notices that stay (app-layout.tsx), which lie right under it. */
const ROWS = '[data-slot="page-bar-row"], [data-shell-notices]';
/** How far the strip may reach into what follows the air: its rule on the next box's edge. */
const TOUCH = 2;

const onScreen = (el: HTMLElement) =>
  el.checkVisibility?.({ visibilityProperty: true }) ?? el.isConnected;

/**
 * Where what a page's head draws ends: under it may be padding of its own, where nothing is drawn.
 * An icon may stand in a box without height, so its shapes are asked too.
 */
function footOf(head: HTMLElement): number {
  const held = document.createRange();
  held.selectNodeContents(head);
  const drawn = [held, ...head.querySelectorAll("svg > *, img")];
  return Math.max(...drawn.map((it) => it.getBoundingClientRect().bottom));
}

/** The air under a page's head, from `foot` down to what the next box after it holds. */
function airUnder(head: HTMLElement, foot: number, area: Element): number {
  for (let at: Element | null = head; at !== null && at !== area; at = at.parentElement) {
    let air = Infinity;
    for (let next = at.nextElementSibling; next !== null; next = next.nextElementSibling) {
      const box = next.getBoundingClientRect();
      if (box.height > 0 && box.top >= foot)
        air = Math.min(air, box.top + parseFloat(getComputedStyle(next).paddingTop) - foot);
    }
    if (air !== Infinity) return air;
  }
  return Infinity;
}

/** Puts the strip under the header in front, as wide as what that header heads. */
function hang(strip: HTMLElement, anchor: HTMLElement, area: Element): void {
  const find = (selector: string) =>
    [...area.querySelectorAll<HTMLElement>(selector)].find(onScreen);
  const from = anchor.getBoundingClientRect();
  const conversation = find(CONVERSATION);
  const head = conversation === undefined ? find(PAGE_HEAD) : undefined;
  const height = strip.offsetHeight;
  // The air is under the rows over the page too, on one of which its head may be.
  const rows = [...area.querySelectorAll<HTMLElement>(ROWS)].filter(onScreen);
  const foot =
    head && Math.max(footOf(head), ...rows.map((row) => row.getBoundingClientRect().bottom));
  const header =
    head && foot !== undefined && airUnder(head, foot, area) >= height - TOUCH ? head : undefined;
  const column = (
    conversation ??
    header?.closest(PAGE) ??
    find(PAGE) ??
    anchor
  ).getBoundingClientRect();
  anchor.style.height = (conversation ?? header) ? "" : `${height}px`;
  strip.style.left = `${column.left - from.left}px`;
  strip.style.width = `${column.width}px`;
  strip.style.top =
    conversation !== undefined
      ? `${column.top - from.top}px`
      : header !== undefined && foot !== undefined
        ? // A header scrolled off takes the strip up with it, as far as the page's top edge.
          `${Math.max(0, foot - from.top)}px`
        : "0px";
}

/** Keeps the strip in its place while it is there: another page, a scroll, a resized panel. */
function useHung(
  strip: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  shown: boolean,
): void {
  useLayoutEffect(() => {
    const [el, at] = [strip.current, anchor.current];
    const area = at?.parentElement ?? null;
    if (!shown || el === null || at === null || area === null) return;
    const place = () => hang(el, at, area);
    place();
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    const watchSizes = () => {
      sizes?.disconnect();
      sizes?.observe(area);
      for (const box of area.querySelectorAll(`${CONVERSATION}, ${PAGE_HEAD}`)) sizes?.observe(box);
    };
    watchSizes();
    const pages = new MutationObserver(() => {
      place();
      watchSizes();
    });
    pages.observe(area, { childList: true, subtree: true, attributeFilter: ["data-pane"] });
    area.addEventListener("scroll", place, { capture: true, passive: true });
    return () => {
      sizes?.disconnect();
      pages.disconnect();
      area.removeEventListener("scroll", place, { capture: true });
      at.style.height = "";
    };
  }, [strip, anchor, shown]);
}

/** Gives the focus back to where it came from when the strip goes with the focus in it. */
function useFocusBack(strip: RefObject<HTMLElement | null>, show: boolean) {
  const from = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!show && strip.current?.contains(document.activeElement) && from.current?.isConnected)
      (from.current as HTMLElement).focus({ preventScroll: true });
  }, [strip, show]);
  return (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) from.current = event.relatedTarget;
  };
}

/**
 * Takes AlertBanner's variants. Its children stand on one line: an icon, the words, which are cut
 * before they wrap, and at the end a text button. What it said when `show` ended stays while it leaves.
 */
export function PageStrip({
  show,
  children,
  ...props
}: { show: boolean } & Omit<ComponentProps<typeof AlertBanner>, "ref" | "className" | "onFocus">) {
  const ref = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const mounted = usePresence(ref, show);
  useHung(ref, anchor, mounted);
  const onFocus = useFocusBack(ref, show);
  const last = useRef(children);
  if (show) last.current = children;
  return (
    <div ref={anchor} className="relative z-window-overlay h-0 shrink-0">
      {mounted && (
        <AlertBanner
          {...props}
          ref={ref}
          className="absolute flex h-6 items-center gap-2 py-0 whitespace-nowrap"
          inert={!show}
          onFocus={onFocus}
        >
          {last.current}
        </AlertBanner>
      )}
    </div>
  );
}
