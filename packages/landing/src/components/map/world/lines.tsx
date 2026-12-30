/** Lines from the chosen component on the map to its entries in the trees around it. */
import { useLayoutEffect, useRef, useState } from "react";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where an element lies on the sheet, whatever the sheet's scale. */
function boxOf(element: HTMLElement, sheet: HTMLElement): Box {
  let left = 0;
  let top = 0;
  for (
    let at: HTMLElement | null = element;
    at && at !== sheet;
    at = at.offsetParent as HTMLElement | null
  ) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  return { left, top, width: element.offsetWidth, height: element.offsetHeight };
}

export function Lines({
  city,
  entries,
}: {
  /** null draws none. */
  city: string | null;
  /** As they can be seen: a folded one by what holds it. */
  entries: ReadonlySet<string> | null;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  useLayoutEffect(() => {
    const sheet = svg.current!.parentElement!;
    const dot = city && sheet.querySelector<HTMLElement>(`[data-city="${CSS.escape(city)}"] > i`);
    if (!dot || !entries) {
      setPaths([]);
      return;
    }
    const from = boxOf(dot, sheet);
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    const chart = boxOf(sheet.querySelector<HTMLElement>(".wm-chart")!, sheet);
    const drawn = [...entries].flatMap((id) => {
      const row = sheet.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);
      if (!row) return [];
      const to = boxOf(row, sheet);
      const middle = to.top + to.height / 2;
      if (to.left + to.width <= chart.left || to.left >= chart.left + chart.width) {
        const edge = to.left >= x ? to.left : to.left + to.width;
        const bend = (x + edge) / 2;
        return `M${x} ${y}C${bend} ${y} ${bend} ${middle} ${edge} ${middle}`;
      }
      // Below the map a line ends above the entry's column: a way to the row would cross names.
      const end = boxOf(row.closest<HTMLElement>(".wm-legend > ul")!, sheet).top;
      const column = to.left + 12;
      const bend = (y + end) / 2;
      return `M${x} ${y}C${x} ${bend} ${column} ${bend} ${column} ${end}`;
    });
    setPaths([...new Set(drawn)]);
  }, [city, entries]);
  return (
    <svg ref={svg} className="wm-lines" aria-hidden="true">
      {paths.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
