/**
 * The world map and its legend. Pointing at a component, or at an entry of a tree, lights what
 * belongs to it on the other side; a click holds it. The address says what is held.
 */
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Legend, LegendId } from "../../../../../docs/map/src/types";
import { writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { linksOf } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { Canvas } from "./canvas";
import { Chart } from "./chart";
import { LegendTree } from "./legend";
import { Lines } from "./lines";
import "./world.css";

const links = linksOf(
  world.legends,
  world.reach,
  new Map(world.nodes.flatMap(({ id, walk }) => (walk ? [[id, walk.route] as const] : []))),
);
const legends = Object.fromEntries(world.legends.map((legend) => [legend.id, legend])) as Record<
  LegendId,
  Legend
>;
/** The rules for everything; a component has one of its own. */
const RULES = world.nodes.filter(({ kind }) => kind === "principle");

function Note({ id, nodes }: { id: string | null; nodes: NodeIndex }) {
  const { locale } = useSiteLocale();
  const node = id === null ? undefined : nodes.get(id);
  const principle = id === null ? undefined : world.footprints[id]?.principle;
  if (!node || !principle)
    return (
      <div className="wm-note">
        <h3>{S.map.world.rules}</h3>
        <ol>
          {RULES.map(({ id: rule, title }) => (
            <li key={rule}>
              <Link to={writeAddress({ id: rule })}>{title[locale]}</Link>
            </li>
          ))}
        </ol>
      </div>
    );
  return (
    <div className="wm-note" data-lit="">
      <h3>
        {node.title[locale]}
        <span>{node.line[locale]}</span>
      </h3>
      <p>{principle[locale]}</p>
      <Link to={writeAddress({ id: node.id })}>
        {S.map.world.more}
        <MapIcon name="chevronRight" />
      </Link>
    </div>
  );
}

export function WorldMap({
  nodes,
  held,
  onHold,
}: {
  nodes: NodeIndex;
  /** A component, an entry or a scenario, by id; anything else lights nothing. */
  held: string | null;
  onHold(id: string | null): void;
}) {
  const [pointed, setPointed] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const active = pointed ?? held;
  const lit = useMemo(() => (active === null ? null : links.lit(active)), [active]);
  /** The lit entries as they can be seen: what is folded away stands in its folder's row. */
  const seen = useMemo(() => {
    if (!lit) return null;
    const visible = (id: string): string => {
      let shown = id;
      for (let at = links.parents.get(id) ?? null; at; at = links.parents.get(at) ?? null)
        if (!open.has(at)) shown = at;
      return shown;
    };
    return new Set([...lit.entries].map(visible));
  }, [lit, open]);
  const choose = useCallback((id: string) => onHold(id === held ? null : id), [onHold, held]);

  const tree = (id: LegendId) => (
    <LegendTree
      legend={legends[id]}
      lit={seen}
      share={lit?.share?.[id]}
      open={open}
      onOpen={(entry) =>
        setOpen((now) => {
          const next = new Set(now);
          if (!next.delete(entry)) next.add(entry);
          return next;
        })
      }
      onPoint={setPointed}
      onChoose={choose}
    />
  );
  const city = active !== null && active in world.reach ? active : null;
  return (
    <Canvas>
      <div className="wm" data-lit={lit ? "" : undefined}>
        <div className="wm-side">
          {tree("repositories")}
          {tree("files")}
        </div>
        <div className="wm-middle">
          <Chart nodes={nodes} lit={lit} pinned={held} onPoint={setPointed} onChoose={choose} />
          <Note id={active} nodes={nodes} />
        </div>
        <div className="wm-side">{tree("cli")}</div>
        {tree("skills")}
        <Lines city={city} entries={seen} />
      </div>
    </Canvas>
  );
}
