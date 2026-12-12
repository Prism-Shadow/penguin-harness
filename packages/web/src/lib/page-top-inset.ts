/**
 * How far below the top of a column beside the main column the page starts: the room the main
 * column gives its window-wide notices (the initial-password banner, the host's suggestion) above
 * the page. A panel docked in the shell's dock column starts its header there, so it sits on the
 * same line as the headers at the top of the page (a conversation's title row and its docks' tab
 * strips) instead of beside a banner; with no notice up the room is 0.
 *
 * Measured, not summed from the notices: the theme decides their margins, and a banner comes and
 * goes (dismissed, or a host suggestion arriving). The page viewport's box moves when either
 * happens, and so does the window, so both are followed.
 */
import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/** The page viewport: `PageArea`'s root, a direct child of the shell's main column. */
const PAGE_VIEWPORT = '[data-slot="main"] > [data-page-viewport]';

export function usePageTopInset(column: RefObject<HTMLElement | null>): number {
  const [inset, setInset] = useState(0);
  useLayoutEffect(() => {
    const own = column.current;
    const page = document.querySelector<HTMLElement>(PAGE_VIEWPORT);
    if (own === null || page === null) return;
    const measure = () =>
      setInset(
        Math.max(0, Math.round(page.getBoundingClientRect().top - own.getBoundingClientRect().top)),
      );
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(page);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [column]);
  return inset;
}
