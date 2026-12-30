/**
 * The way from the strip to what is lit in the trees: one line along them, and down the left side of
 * each. Only where the trees stand in one row.
 */
import { useLayoutEffect, useRef, useState } from "react";

const CORNER = 8;

/** Where each line runs, from the strip's lower edge to the lit entries that can be seen. */
function draw(frame: HTMLElement): string[] {
  const origin = frame.getBoundingClientRect();
  const strip = frame.querySelector(".ar-note")!.getBoundingClientRect();
  const lists = [...frame.querySelectorAll<HTMLElement>(".ar-list")];
  const tops = lists.map((list) => list.closest(".ar-tree")!.getBoundingClientRect().top);
  if (new Set(tops.map(Math.round)).size !== 1) return [];
  const from = strip.bottom - origin.top;
  const along = Math.round((strip.bottom + tops[0]!) / 2 - origin.top) + 0.5;
  /** In the middle of the space before a tree's names. */
  const sideOf = (list: HTMLElement) =>
    Math.round(
      list.getBoundingClientRect().left -
        origin.left +
        parseFloat(getComputedStyle(list).paddingLeft) * 0.55,
    ) + 0.5;
  const start = sideOf(lists[0]!);
  return lists.flatMap((list) => {
    const box = list.getBoundingClientRect();
    const ends = [...list.querySelectorAll<HTMLElement>("[data-end]")]
      .map((row) => row.getBoundingClientRect())
      .filter(({ top, bottom }) => bottom > box.top + 8 && top < box.bottom - 8)
      .map(({ top, bottom, left }) => ({
        x: left - origin.left,
        y: Math.round((top + bottom) / 2 - origin.top) + 0.5,
      }));
    if (ends.length === 0) return [];
    const side = sideOf(list);
    const last = Math.max(...ends.map(({ y }) => y));
    const way =
      side === start
        ? `M${start} ${from}`
        : `M${start} ${from}V${along - CORNER}q0 ${CORNER} ${CORNER} ${CORNER}H${side - CORNER}q${CORNER} 0 ${CORNER} ${CORNER}`;
    return [`${way}V${last}`, ...ends.map(({ x, y }) => `M${side} ${y}H${x}`)];
  });
}

export function Lines({ ends }: { ends: ReadonlySet<string> | null }) {
  const svg = useRef<SVGSVGElement>(null);
  const [path, setPath] = useState("");
  useLayoutEffect(() => {
    const at = svg.current!.parentElement!;
    const show = () => setPath(ends ? draw(at).join("") : "");
    show();
    if (!ends) return;
    const observer = new ResizeObserver(show);
    observer.observe(at);
    at.addEventListener("scroll", show, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      at.removeEventListener("scroll", show, { capture: true });
    };
  }, [ends]);
  return (
    <svg ref={svg} className="ar-lines" aria-hidden="true">
      {path && <path d={path} />}
    </svg>
  );
}
