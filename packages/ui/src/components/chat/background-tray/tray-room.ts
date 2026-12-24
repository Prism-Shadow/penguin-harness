/**
 * How tall the background tray's open list may grow: two fifths of the column it stands in, so
 * that the conversation keeps its share in a low window, on a phone and over an open dock.
 *
 * Where the rows need more, the list ends in the middle of one, and scrolling comes to rest with a
 * whole row at the top: a row is always cut in half at the foot while there is more below.
 */

/** A ref for the column: keeps its height where the tray reads it. */
export function trackTrayRoom(column: HTMLElement | null): (() => void) | undefined {
  if (column === null || typeof ResizeObserver === "undefined") return undefined;
  const observer = new ResizeObserver(() =>
    column.style.setProperty("--tray-column", `${column.clientHeight}px`),
  );
  observer.observe(column);
  return () => observer.disconnect();
}

/** The list's own classes. A row is 8 of the theme's spacing units (`h-8`); one and a half show at least. */
export const TRAY_LIST_CLASS =
  "max-h-[calc(max(var(--spacing)*8,round(down,var(--tray-column,100dvh)*0.4-var(--spacing)*4,var(--spacing)*8))+var(--spacing)*4)] snap-y snap-mandatory overflow-y-auto overscroll-contain [&>li]:snap-start";
