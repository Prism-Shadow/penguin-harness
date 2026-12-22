/**
 * The strip under the header: the one place for a notice about the whole app that comes and goes on
 * its own (PenguinHarness out of reach, server-away-notice.tsx), while somebody reads or is about to
 * press something. So it moves nothing: it lies over the page, right under the header of the
 * conversation in front, or of the page, and is as wide as that. The header and the message box
 * stay clear of it. At the start of a conversation one line of it fits the air above the first
 * message, so its words are kept to one line.
 *
 * One strip at a time: whatever else uses it stays away while the server does (useServerReach).
 */
import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { AlertBanner } from "@prismshadow/penguin-kit";
import { usePresence } from "../lib/swap-fade";

/** The conversation's column under its header (chat/drop-zone.tsx), and a page's own header. */
const CONVERSATION = "[data-chat-region]";
const PAGE_HEADER = '[data-slot="page-header"]';

const onScreen = (el: HTMLElement) =>
  el.checkVisibility?.({ visibilityProperty: true }) ?? el.isConnected;

/** Puts the strip under the header in front, as wide as what that header heads. */
function hang(strip: HTMLElement, anchor: HTMLElement, area: Element): void {
  const find = (selector: string) =>
    [...area.querySelectorAll<HTMLElement>(selector)].find(onScreen);
  const from = anchor.getBoundingClientRect();
  const conversation = find(CONVERSATION);
  const header = conversation === undefined ? find(PAGE_HEADER) : undefined;
  const column = (conversation ?? header?.closest("[data-pane]") ?? anchor).getBoundingClientRect();
  strip.style.left = `${column.left - from.left}px`;
  strip.style.width = `${column.width}px`;
  strip.style.top =
    conversation !== undefined
      ? `${column.top - from.top}px`
      : header !== undefined
        ? // A header scrolled off takes the strip up with it, as far as the page's top edge.
          `${Math.max(0, header.getBoundingClientRect().bottom - from.top)}px`
        : "var(--pane-header-height)";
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
      for (const box of area.querySelectorAll(`${CONVERSATION}, ${PAGE_HEADER}`))
        sizes?.observe(box);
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
    };
  }, [strip, anchor, shown]);
}

/** Takes AlertBanner's props and parts. What it said when `show` ended stays while it leaves. */
export function PageStrip({
  show,
  children,
  ...props
}: { show: boolean } & Omit<ComponentProps<typeof AlertBanner>, "ref" | "className">) {
  const ref = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const mounted = usePresence(ref, show);
  useHung(ref, anchor, mounted);
  const last = useRef(children);
  if (show) last.current = children;
  return (
    <div ref={anchor} className="relative z-window-overlay h-0 shrink-0">
      {mounted && (
        <AlertBanner {...props} ref={ref} className="absolute py-1" inert={!show}>
          {last.current}
        </AlertBanner>
      )}
    </div>
  );
}
