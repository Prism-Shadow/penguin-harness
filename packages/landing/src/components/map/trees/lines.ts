/** Measures the drawn trees and features and says where each line runs (lib/map/routes.ts). */
import { bend, cableHeight, LANE, leave } from "../../../lib/map/routes";
import type { FeatureBox, Port, Side } from "../../../lib/map/routes";
import type { TreeId, Wiring } from "../../../lib/map/wiring";
import type { Wire } from "../../../../../docs/map/src/types";

export interface Line extends Wire {
  path: string;
  /** The common stretch of a feature's lines to the far tree; `entry` is one of them. */
  cable?: Wire[];
}

const GAP = 6;

export function measure(
  root: HTMLElement,
  wires: readonly Wire[],
  wiring: Wiring,
  sideOf: (tree: TreeId) => Side | "far",
): Line[] {
  const origin = root.getBoundingClientRect();
  const x = (value: number) => Math.round(value - origin.left);
  const y = (rect: DOMRect) => Math.round(rect.top + rect.height / 2 - origin.top);

  const features = new Map<string, FeatureBox>();
  for (const box of root.querySelectorAll<HTMLElement>("[data-feature]")) {
    const column = box.getBoundingClientRect();
    const name = box.querySelector("[data-name]")!.getBoundingClientRect();
    features.set(box.dataset.feature!, {
      y: y(name),
      name: [x(name.left) - GAP, x(name.right) + GAP],
      column: [x(column.left), x(column.right)],
    });
  }
  const rows = new Map(
    [...root.querySelectorAll<HTMLElement>("[data-entry]")].map((row) => [row.dataset.entry!, row]),
  );
  /** Where a line meets the entry: behind what is written, or before its branch of the tree. */
  const portOf = (id: string, side: Side): Port => {
    const row = rows.get(id)!;
    const box = row.getBoundingClientRect();
    if (side === "left") {
      const shown = [...row.querySelectorAll("[data-end]")]
        .map((part) => part.getBoundingClientRect())
        // A note that did not fit has wrapped out of sight.
        .filter(({ top, width }) => width > 0 && top < box.bottom);
      return { x: x(Math.max(...shown.map(({ right }) => right))) + GAP, y: y(box) };
    }
    const branch = row.querySelector('[data-branch]:not([data-branch="none"])')!;
    return { x: x(branch.getBoundingClientRect().left) - GAP + 2, y: y(box) };
  };

  const lines: Line[] = [];
  const far = new Map<string, Wire[]>();
  const near = new Map<string, { wire: Wire; side: Side; port: Port }[]>();
  for (const wire of wires) {
    if (!features.has(wire.feature) || !rows.has(wire.entry)) continue;
    const side = sideOf(wiring.treeOf.get(wire.entry)!);
    if (side === "far") far.set(wire.feature, [...(far.get(wire.feature) ?? []), wire]);
    else
      near.set(wire.feature, [
        ...(near.get(wire.feature) ?? []),
        { wire, side, port: portOf(wire.entry, side) },
      ]);
  }

  // The cable runs through the gap between the two trees of the nearer column.
  const gap = root.querySelector("[data-cable]")?.getBoundingClientRect();
  const lanes = [...features.keys()].filter((feature) => far.has(feature));
  const top = gap ? y(gap) - ((lanes.length - 1) * LANE) / 2 : 0;
  const laneOf = (feature: string) => top + lanes.indexOf(feature) * LANE;

  for (const [feature, box] of features) {
    const own = near.get(feature) ?? [];
    for (const side of ["left", "right"] as const) {
      const here = own.filter((one) => one.side === side);
      // On the left the lines first run level to the edge of their tree's column.
      const edge = (port: Port): Port =>
        side === "left"
          ? {
              x: Math.max(port.x, x(rows.get(here[0]!.wire.entry)!.getBoundingClientRect().right)),
              y: port.y,
            }
          : port;
      const targets: (Port & { port: Port | null; wire: Wire })[] = here.map((one) => ({
        ...edge(one.port),
        port: one.port,
        wire: one.wire,
      }));
      if (side === "right" && gap && far.has(feature))
        targets.push({
          x: x(gap.left) - GAP,
          y: laneOf(feature),
          port: null,
          wire: far.get(feature)![0]!,
        });
      for (const { path, target } of leave(box, side, targets)) {
        const { port, wire } = target;
        if (port === null) {
          const end = x(gap!.right) + GAP;
          lines.push({ ...wire, path: `${path}H${end}`, cable: far.get(feature)! });
          for (const one of far.get(feature)!) {
            const to = portOf(one.entry, "right");
            const from = { x: end, y: laneOf(feature) };
            lines.push({ ...one, path: `M${end} ${from.y}${bend(from, to)}` });
          }
        } else lines.push({ ...wire, path: port.x < target.x ? `${path}H${port.x}` : path });
      }
    }
  }
  return lines;
}

/** How high the gap for the cable has to be. */
export const gapFor = (wires: readonly Wire[], wiring: Wiring, tree: TreeId): number =>
  cableHeight(
    new Set(wires.filter(({ entry }) => wiring.treeOf.get(entry) === tree).map((w) => w.feature))
      .size,
  );
