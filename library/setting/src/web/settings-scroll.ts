/**
 * Where a Settings page is scrolled to as it comes on screen.
 *
 * A page entered anew starts at its top, or lands on the row its hash names (settings-anchor.ts).
 * A page come back to (back, forward, a reload) is where it was left, hash or not: the visit keeps
 * each history entry's position (settings-visit.ts). Rows that arrive after the page (a read from
 * the server) would leave it short of that place, so the place is held while the page fills in,
 * for a few seconds or until the reader takes over.
 *
 * What scrolls is the page itself, or on a page that fills the pane the list inside it, marked
 * `data-settings-scroller`.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router";
import { watchScrollFade } from "@prismshadow/penguin-kit";
import { READER_INTENT, useSettingsAnchor } from "./settings-anchor";
import { settingsVisit } from "./settings-visit";

/** How long a page may take to be as tall as it was. */
const HOLD_MS = 4000;

interface Hold {
  stop(): void;
  /** Whether the page is still being put back: its position is not the reader's yet. */
  holding(): boolean;
}

/** Scrolls to `top`, again each time the content grows or is replaced, until the reader takes over. */
function holdAt(scroller: HTMLElement, top: number): Hold {
  let holding = true;
  const put = () => {
    if (Math.abs(scroller.scrollTop - top) > 1) scroller.scrollTop = top;
  };
  const sizes = new ResizeObserver(put);
  const watch = () => {
    sizes.disconnect();
    for (const child of scroller.children) sizes.observe(child);
  };
  const children = new MutationObserver(watch);
  const timer = window.setTimeout(() => stop(), HOLD_MS);
  const stop = () => {
    holding = false;
    clearTimeout(timer);
    sizes.disconnect();
    children.disconnect();
    for (const type of READER_INTENT) window.removeEventListener(type, stop, true);
  };
  for (const type of READER_INTENT) {
    window.addEventListener(type, stop, { capture: true, passive: true });
  }
  put();
  watch();
  children.observe(scroller, { childList: true });
  return { stop, holding: () => holding };
}

const scrollerOf = (root: HTMLElement | null): HTMLElement | null =>
  root?.querySelector<HTMLElement>("[data-settings-scroller]") ?? root;

/** The root of the Settings page on screen: goes on the page's scroller (or its filling column). */
export function useSettingsPlace(): RefObject<HTMLDivElement | null> {
  const { pathname, hash, key } = useLocation();
  const action = useNavigationType();
  // The row is part of the place: an address edited in the tab makes an entry with no key of its
  // own, which only the address tells from the tab's first one.
  const address = `${pathname}${hash}`;
  // Read once per entry, before this visit to it starts writing its own position.
  const arrival = useRef<{ key: string; address: string; top: number | undefined } | null>(null);
  if (arrival.current?.key !== key || arrival.current.address !== address) {
    const top = action === "POP" ? settingsVisit.scrollTop(address, key) : undefined;
    arrival.current = { key, address, top };
  }
  const { top } = arrival.current;
  const root = useSettingsAnchor(top === undefined ? hash.slice(1) : "", key);
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollerOf(root.current);
    if (scroller === null) return;
    const hold = top === undefined ? null : holdAt(scroller, top);
    // A jump to a row of the page on screen moves from where the reader is.
    if (hold === null && shown.current !== pathname) scroller.scrollTop = 0;
    shown.current = pathname;
    const keep = () => {
      if (hold?.holding() !== true) settingsVisit.keepScroll(address, key, scroller.scrollTop);
    };
    scroller.addEventListener("scroll", keep, { passive: true });
    window.addEventListener("pagehide", settingsVisit.save);
    return () => {
      hold?.stop();
      scroller.removeEventListener("scroll", keep);
      window.removeEventListener("pagehide", settingsVisit.save);
    };
  }, [root, pathname, address, key, top]);
  // Its fades (PAGE_EDGES in settings-route.tsx, the archived list's own) follow it.
  useEffect(() => {
    const scroller = scrollerOf(root.current);
    return scroller === null ? undefined : watchScrollFade(scroller, "y");
  }, [root, pathname]);
  return root;
}
