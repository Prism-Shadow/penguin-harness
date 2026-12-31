/**
 * The strip under the header: the one place for a notice about the whole app that comes or goes on
 * its own (PenguinHarness out of reach, server-away-notice.tsx), while somebody reads or is about to
 * press something. So it moves nothing: it lies over the page, right under the header of the
 * conversation in front, or of the page, and is as wide as that.
 *
 * It hides nothing either. It is one line at every width, no taller than the air a page leaves
 * under its title and a conversation above its first message; what does not fit the line goes
 * behind its "?". A page without that air (an app's own page, a full-height list) gives it a row
 * of its own instead: the first under the top row and the notices, and the page starts under that
 * (`--shell-strip`, window-chrome.css).
 *
 * One strip at a time: whatever else uses it stays away while the server does (useServerReach).
 * That is what the app only learns once it is on screen: a config file that cannot be read
 * (project-config-notice.tsx), then the host's suggestion (host-command-notice.tsx).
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
const ROWS = '[data-slot="page-bar-row"], [data-top-row], [data-shell-notices]';
const OWN_ROW = "--shell-strip";
/** The content card, whose start edge slides while the sidebar folds. */
const CARD = '[data-slot="shell-card"]';
/** How far the strip may reach into what follows the air: its rule on the next box's edge. */
const MAX_OVERLAP = 2;
/** The most it leaves free under the head, where the air has more than the strip needs. */
const MAX_GAP = 2;
/** What an icon draws, wherever in it. */
const SHAPES = "svg :is(path, circle, ellipse, rect, line, polyline, polygon)";

const onScreen = (el: HTMLElement) =>
  el.checkVisibility?.({ visibilityProperty: true }) ?? el.isConnected;

const wordsOf = (el: Element) => {
  const words = document.createRange();
  words.selectNodeContents(el);
  return words.getBoundingClientRect();
};

/** Where a shape ends with its outline, half of which lies outside the box the browser gives. */
function shapeEnd(shape: SVGGraphicsElement): number {
  const { width, height, bottom } = shape.getBoundingClientRect();
  // What an icon only defines (a gradient, a mask) is drawn nowhere.
  if (width + height === 0) return -Infinity;
  const { stroke, strokeWidth } = getComputedStyle(shape);
  if (stroke === "none") return bottom;
  return bottom + ((parseFloat(strokeWidth) || 0) * (shape.getScreenCTM?.()?.d ?? 1)) / 2;
}

/**
 * Where what a page's head draws ends: under it may be padding of its own, where nothing is drawn.
 * An icon may stand in a box without height, so its shapes are asked too.
 */
function drawnEnd(head: HTMLElement): number {
  const pictures = [...head.querySelectorAll("img")].map((it) => it.getBoundingClientRect().bottom);
  const shapes = [...head.querySelectorAll<SVGGraphicsElement>(SHAPES)].map(shapeEnd);
  return Math.max(wordsOf(head).bottom, ...pictures, ...shapes);
}

/**
 * Where what a box holds begins while nothing in it is scrolled: the air may be the padding of a box
 * in it that one doesn't see.
 */
function contentTop(box: Element): number {
  const { paddingTop, borderTopWidth, backgroundColor } = getComputedStyle(box);
  const top = box.getBoundingClientRect().top;
  if (parseFloat(borderTopWidth) > 0 || !/^(transparent|rgba\(.*, 0\))?$/.test(backgroundColor))
    return top;
  const first = [...box.children].find((child) => child.getBoundingClientRect().height > 1);
  // Words begin a little under the top of their line.
  const words = first === undefined && box.textContent !== "" ? wordsOf(box).top : top;
  const inner = first === undefined ? words : contentTop(first) + box.scrollTop;
  return Math.max(top + parseFloat(paddingTop), inner);
}

/** The air under a page's head, from `headEnd` down to what the next box after it holds. */
function airUnder(head: HTMLElement, headEnd: number, area: Element): number {
  for (let at: Element | null = head; at !== null && at !== area; at = at.parentElement) {
    let air = Infinity;
    for (let next = at.nextElementSibling; next !== null; next = next.nextElementSibling) {
      const box = next.getBoundingClientRect();
      // The notices' height is a whole number of px, the page under them starts at a part of one.
      if (box.height > 0 && box.top >= headEnd - 1) air = Math.min(air, contentTop(next) - headEnd);
    }
    if (air !== Infinity) return air;
  }
  return Infinity;
}

/** The shell, while its sidebar folds (shell-fold.tsx). */
const folding = (strip: HTMLElement) => strip.closest(".ui-shell[data-folding]");

/** Puts the strip under the header in front, as wide as what that header heads. */
function placeStrip(strip: HTMLElement, anchor: HTMLElement, area: HTMLElement): void {
  const find = (selector: string) =>
    [...area.querySelectorAll<HTMLElement>(selector)].find(onScreen);
  const from = anchor.getBoundingClientRect();
  const { height } = strip.getBoundingClientRect();
  // The page has its final width from a fold's first frame on; what one sees of it begins at the
  // card. A phone has no card, and its rows push the page down by themselves.
  const card = strip.closest(".ui-shell")?.querySelector(CARD)?.getBoundingClientRect();
  const rows = card?.height ? [...area.querySelectorAll<HTMLElement>(ROWS)].filter(onScreen) : [];
  const rowsEnd = Math.max(...rows.map((row) => row.getBoundingClientRect().bottom));

  const conversation = find(CONVERSATION);
  let header = conversation === undefined ? find(PAGE_HEAD) : undefined;
  let headEnd = 0;
  let gap = 0;
  if (header !== undefined) {
    const ends = drawnEnd(header);
    headEnd = Math.max(ends, rowsEnd);
    // The air of a head on the top row is under all rows, without one that the strip has already.
    // A head in the page scrolls with what is under it, and its air stays the same.
    const onRow = header.closest(ROWS) !== null;
    const had = onRow ? parseFloat(area.style.getPropertyValue(OWN_ROW)) || 0 : 0;
    const air = airUnder(header, onRow ? headEnd : ends, area) - had;
    if (air < height - MAX_OVERLAP) header = undefined;
    // Free of the head's icon and of what follows; right under a row it stays flush.
    else if (headEnd > rowsEnd) gap = Math.min(MAX_GAP, Math.max(0, air - height));
  }
  const own = conversation === undefined && header === undefined;
  if (own && rows.length > 0) area.style.setProperty(OWN_ROW, `${height}px`);
  else area.style.removeProperty(OWN_ROW);
  anchor.style.height = own && rows.length === 0 ? `${height}px` : "";

  const column = (
    conversation ??
    header?.closest(PAGE) ??
    find(PAGE) ??
    anchor
  ).getBoundingClientRect();
  const left = card && folding(strip) ? card.left : column.left;
  strip.style.left = `${left - from.left}px`;
  strip.style.width = `${column.right - left}px`;
  // Never over the rows: a new conversation has no header, and begins behind them. A header that is
  // scrolled off takes the strip up with it, as far as the page's top edge.
  const under = conversation ? column.top : header ? headEnd + gap : from.top;
  const top = Math.max(under, rowsEnd, from.top);
  strip.style.top = `${top - from.top}px`;
  strip.toggleAttribute("data-topmost", !!card?.height && top <= card.top + 1);
}

/** Keeps the strip in its place while it is there: another page, a scroll, a resized panel, a fold. */
function useStripPlace(
  strip: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  shown: boolean,
): void {
  useLayoutEffect(() => {
    const [el, at] = [strip.current, anchor.current];
    const area = at?.parentElement ?? null;
    if (!shown || el === null || at === null || area === null) return;
    const place = () => placeStrip(el, at, area);
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    const watchSizes = () => {
      sizes?.disconnect();
      sizes?.observe(area);
      const boxes = `${CONVERSATION}, ${PAGE_HEAD}, ${PAGE}, ${ROWS}`;
      for (const box of area.querySelectorAll(boxes)) sizes?.observe(box);
    };
    watchSizes();
    const pages = new MutationObserver(() => {
      place();
      watchSizes();
    });
    pages.observe(area, { childList: true, subtree: true, attributeFilter: ["data-pane"] });
    area.addEventListener("scroll", place, { capture: true, passive: true });
    // A fold carries the page's parts to where they stay: it goes with them, and once more after.
    let frame = 0;
    const follow = () => {
      place();
      frame = folding(el) ? requestAnimationFrame(follow) : 0;
    };
    const folds = new MutationObserver(() => {
      if (frame === 0) follow();
    });
    const shell = area.closest(".ui-shell");
    if (shell) folds.observe(shell, { attributeFilter: ["data-folding"] });
    // One may be under way already.
    follow();
    return () => {
      cancelAnimationFrame(frame);
      folds.disconnect();
      sizes?.disconnect();
      pages.disconnect();
      area.removeEventListener("scroll", place, { capture: true });
      at.style.height = "";
      area.style.removeProperty(OWN_ROW);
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
  useStripPlace(ref, anchor, mounted);
  const onFocus = useFocusBack(ref, show);
  const last = useRef(children);
  if (show) last.current = children;
  return (
    <div ref={anchor} className="relative z-window-overlay h-0 shrink-0">
      {mounted && (
        <AlertBanner
          {...props}
          ref={ref}
          // With nothing of the card above it, it has the card's corners.
          className="absolute flex h-6 items-center gap-2 py-0 whitespace-nowrap data-topmost:rounded-t-xl"
          inert={!show}
          onFocus={onFocus}
        >
          {last.current}
        </AlertBanner>
      )}
    </div>
  );
}
