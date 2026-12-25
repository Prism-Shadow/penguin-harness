/** Measures the drawn features and entries and says where each line runs (lib/map/routes.ts). */
import type { Wire } from "../../../../../docs/map/src/types";
import { leave } from "../../../lib/map/routes";
import type { Port } from "../../../lib/map/routes";

export interface Line extends Wire {
  path: string;
  end: Port;
}

const GAP = 6;

export function measure(root: HTMLElement, wires: readonly Wire[]): Line[] {
  const origin = root.getBoundingClientRect();
  const x = (value: number) => Math.round(value - origin.left);
  const y = ({ top, height }: DOMRect) => Math.round(top + height / 2 - origin.top);
  const byId = (name: string) =>
    new Map(
      [...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].map((one) => [
        one.dataset[name]!,
        one,
      ]),
    );
  const features = byId("feature");
  const entries = byId("entry");
  const edge = x(root.querySelector("[data-tree]")!.getBoundingClientRect().left) - GAP;

  const lines: Line[] = [];
  for (const [feature, item] of features) {
    const box = item.getBoundingClientRect();
    // A phone has no list of features beside the tree.
    if (box.width === 0) return [];
    const targets = wires.flatMap((wire) => {
      const row = wire.feature === feature ? entries.get(wire.entry) : undefined;
      if (!row) return [];
      // Before the trunk of the tree, so that nothing crosses it, at the height of the name.
      return { wire, y: y(row.querySelector("[data-name]")!.getBoundingClientRect()) };
    });
    for (const { path, target } of leave({ x: x(box.right) + GAP, y: y(box) }, edge, targets))
      lines.push({ ...target.wire, path, end: { x: edge, y: target.y } });
  }
  return lines;
}
