/**
 * Keeps the download list to whole rows. Every row takes the height of the tallest one, and the
 * list shows a whole number of them: at most {@link MOST_ROWS}, and only as many as fit in the
 * card's share of the window ({@link VIEW_SHARE}) or the room its caller leaves it, whichever is
 * smaller. The list snaps its scroll to row starts, so the bottom edge always falls between two
 * rows and never cuts one in half.
 */
import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/** The most rows the unfolded list shows before it scrolls. */
export const MOST_ROWS = 3;
/** The most of the window's height the card takes. */
export const VIEW_SHARE = 0.4;

/** Each row's height, and how many rows the list shows. */
export interface RowFit {
  row: number;
  shown: number;
}

/**
 * The fit for rows whose bodies measure `bodies` high. `pad` is a row's padding plus its divider,
 * `chrome` the card's height besides the list (its header and borders), `cap` the most the card
 * may take. Null when nothing has been measured yet (nothing laid out).
 */
export function fitWholeRows(measured: {
  bodies: readonly number[];
  pad: number;
  chrome: number;
  cap: number;
}): RowFit | null {
  const tallest = Math.max(0, ...measured.bodies);
  if (tallest <= 0) return null;
  const row = Math.ceil(tallest + measured.pad);
  const fits = Math.floor((measured.cap - measured.chrome) / row);
  return { row, shown: Math.max(1, Math.min(MOST_ROWS, measured.bodies.length, fits)) };
}

const sameFit = (a: RowFit | null, b: RowFit | null): boolean =>
  a === b || (a !== null && b !== null && a.row === b.row && a.shown === b.shown);

/**
 * The fit for the list inside `card` (its rows' bodies carry `data-row-body`), measured again
 * whenever `key` changes (rows come, go or change phase), a body or the header changes size, or
 * the window resizes. `room` is the most height the caller leaves the card, if any.
 */
export function useWholeRows(
  card: RefObject<HTMLElement | null>,
  key: string,
  room: number | null,
): RowFit | null {
  const [fit, setFit] = useState<RowFit | null>(null);
  useLayoutEffect(() => {
    const element = card.current;
    if (element === null) return;
    const header = element.querySelector("header");
    const bodies = [...element.querySelectorAll<HTMLElement>("[data-row-body]")];
    const measure = () => {
      const first = element.querySelector("li");
      const style = first === null ? null : getComputedStyle(first);
      const pad =
        style === null
          ? 0
          : (Number.parseFloat(style.paddingTop) || 0) +
            (Number.parseFloat(style.paddingBottom) || 0) +
            1;
      // The header, the list's top rule and the card's two borders.
      const chrome = (header?.getBoundingClientRect().height ?? 0) + 3;
      const cap = Math.min(window.innerHeight * VIEW_SHARE, room ?? Number.POSITIVE_INFINITY);
      const next = fitWholeRows({
        bodies: bodies.map((body) => body.getBoundingClientRect().height),
        pad,
        chrome,
        cap,
      });
      setFit((current) => (sameFit(current, next) ? current : next));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (header !== null) observer?.observe(header);
    for (const body of bodies) observer?.observe(body);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [card, key, room]);
  return fit;
}
