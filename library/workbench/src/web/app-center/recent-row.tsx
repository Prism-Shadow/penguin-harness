/**
 * The App Center's "Recently used" section: the kit's section header, the one every section of a
 * page wears, over one row of the apps opened last.
 *
 * The row lays its cards on the grid's own columns (the kit's DestinationGrid, as the grid below
 * is), so they line up with the apps below, and it
 * stays one row: it holds as many tiles as the grid has columns at the current width and leaves
 * the rest out (the newest come first, so what is left out is the oldest), rather than wrapping
 * onto a second row or scrolling sideways. The columns are read off the laid-out grid before the
 * row is painted and again whenever its width changes; where nothing lays it out, every tile is
 * kept.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { DestinationGrid, Section, SectionHeader, SectionTitle } from "@prismshadow/penguin-kit";
import { S, hasNativeResizeObserver } from "@prismshadow/penguin-web/internal";

/** How many columns the laid-out grid has, or null where it is not laid out. */
function columnsOf(list: HTMLElement): number | null {
  const tracks = getComputedStyle(list).gridTemplateColumns.trim();
  return tracks === "" || tracks === "none" ? null : tracks.split(/\s+/).length;
}

export function RecentRow<T>({
  items,
  tile,
}: {
  /** The apps opened last, newest first. */
  items: readonly T[];
  tile: (item: T) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [columns, setColumns] = useState<number | null>(null);
  const columnsRef = useRef<number | null>(null);
  columnsRef.current = columns;
  const lastWidthRef = useRef(-1);
  useLayoutEffect(() => {
    const element = list.current;
    if (element === null) return;
    const measure = () => setColumns(columnsOf(element));
    if (!hasNativeResizeObserver()) measure();
    if (typeof ResizeObserver === "undefined") return;
    let first = true;
    // A first count that drops a card lands before the first paint, so the row never paints a
    // surplus line; one that drops none can wait, and the row isn't drawn twice in that frame.
    // On Activity hide/reveal with the exact same width, skip getComputedStyle and flushSync.
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? -1;
      if (width > 0 && width === lastWidthRef.current && columnsRef.current !== null) {
        first = false;
        return;
      }
      if (width > 0) lastWidthRef.current = width;
      if (first && (columnsOf(element) ?? Infinity) < element.childElementCount) flushSync(measure);
      else measure();
      first = false;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const shown = columns === null ? items : items.slice(0, columns);
  return (
    <Section>
      <SectionHeader>
        <SectionTitle>{S.appCenter.recent}</SectionTitle>
      </SectionHeader>
      <DestinationGrid ref={list} aria-label={S.appCenter.recent}>
        {shown.map(tile)}
      </DestinationGrid>
    </Section>
  );
}
