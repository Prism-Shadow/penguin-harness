/**
 * The architecture: the diagram, the strip with the principles, and four trees with one number
 * each. Pointing at a module, or at an entry of a tree, lights what belongs to it on the other
 * side. A click on a module opens its details, a click on an entry holds it lit.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { ENGINE, isModule } from "../../../lib/map/layers";
import { linksOf, reachOf } from "../../../lib/map/lit";
import type { LegendEntry } from "../../../../../docs/map/src/types";
import { Diagram, moduleStyle } from "./diagram";
import { Lines } from "./lines";
import { Note } from "./note";
import { Tree } from "./tree";
import "./architecture.css";

const links = linksOf(world.legends, {
  ...world.reach,
  [ENGINE]: reachOf(world.legends, ENGINE),
});

const names = new Map<string, string>();
const addNames = (entries: readonly LegendEntry[]): void => {
  for (const { id, name, children } of entries) {
    names.set(id, name);
    addNames(children ?? []);
  }
};
for (const { entries } of world.legends) addNames(entries);

/**
 * What is unfolded from the start: the way to an Agent's own state, which is most of what the data
 * folder holds.
 */
const unfolded = (): ReadonlySet<string> => {
  const open = new Set<string>();
  const state = [...names].find(([, name]) => name === "agent_state/")?.[0];
  for (let at = state; at; at = links.parents.get(at) ?? undefined) open.add(at);
  return open;
};

/** Whether everything that holds the entry is open. */
function shown(id: string, open: ReadonlySet<string>): boolean {
  const parent = links.parents.get(id);
  return !parent || (open.has(parent) && shown(parent, open));
}

/** Brings a tree's first lit entry into its window, unless one can be seen already. */
function reveal(list: HTMLElement): void {
  const window = list.getBoundingClientRect();
  const rows = [...list.querySelectorAll("[data-end]")].map((row) => row.getBoundingClientRect());
  if (rows.length === 0) return;
  if (rows.some(({ top, bottom }) => top >= window.top && bottom <= window.bottom)) return;
  list.scrollTop += rows[0]!.top - window.top - window.height / 3;
}

export function Architecture({
  nodes,
  chosen,
  held,
  onChoose,
  onHold,
}: {
  nodes: NodeIndex;
  /** The place whose details are open: a module is lit, anything else lights nothing. */
  chosen: string | null;
  /** The entry of a tree that is held lit. */
  held: string | null;
  onChoose(module: string | null): void;
  onHold(entry: string | null): void;
}) {
  const [pointed, setPointed] = useState<string | null>(null);
  const [open, setOpen] = useState(unfolded);
  const frame = useRef<HTMLDivElement>(null);
  const active = pointed ?? held ?? chosen;
  const lit = useMemo(() => (active === null ? null : links.lit(active)), [active]);
  /** What a line leads to: of a lit entry that is open, its own entries rather than itself. */
  const ends = useMemo(
    () => (lit ? new Set([...lit.entries].filter((id) => shown(id, open) && !open.has(id))) : null),
    [lit, open],
  );
  const choose = useCallback(
    (id: string) => onChoose(id === chosen ? null : id),
    [onChoose, chosen],
  );
  const hold = useCallback((id: string) => onHold(id === held ? null : id), [onHold, held]);
  useLayoutEffect(() => {
    if (active !== null && isModule(active))
      frame.current!.querySelectorAll<HTMLElement>(".ar-list").forEach(reveal);
  }, [active]);

  return (
    <>
      <Diagram nodes={nodes} lit={lit} chosen={chosen} onPoint={setPointed} onChoose={choose} />
      <div ref={frame} className="ar-below" style={moduleStyle(active)}>
        <Note id={active} name={names.get(active ?? "")} lit={lit} nodes={nodes} />
        <div className="ar-trees" data-lit={lit ? "" : undefined}>
          {world.legends.map((legend) => (
            <Tree
              key={legend.id}
              legend={legend}
              lit={lit && lit.entries}
              ends={ends}
              share={lit?.share?.[legend.id]}
              open={open}
              onOpen={(entry) =>
                setOpen((now) => {
                  const next = new Set(now);
                  if (!next.delete(entry)) next.add(entry);
                  return next;
                })
              }
              onPoint={setPointed}
              onChoose={hold}
            />
          ))}
        </div>
        <Lines frame={frame} ends={ends} />
      </div>
    </>
  );
}
