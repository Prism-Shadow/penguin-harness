/**
 * All of the project on one canvas: the modules around the engine, four trees with one number to an
 * entry, and the repositories it comes from. Pointing at a module, or at an entry of a tree, lights
 * what belongs to it; a click holds it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { LegendEntry } from "../../../../../docs/map/src/types";
import { nodes, world } from "../../../lib/map/data";
import { ENGINE, isModule } from "../../../lib/map/layers";
import { links } from "../../../lib/map/links";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { Canvas } from "../canvas/canvas";
import { Diagram, moduleStyle } from "./diagram";
import { EngineLines } from "./engine-lines";
import { Repositories } from "./repositories";
import { Tree } from "./tree";
import { TreeLines } from "./tree-lines";
import "./board.css";

const names = new Map<string, string>();
const addNames = (entries: readonly LegendEntry[]): void => {
  for (const { id, name, children } of entries) {
    names.set(id, name);
    addNames(children ?? []);
  }
};
for (const { entries } of world.legends) addNames(entries);

/** Unfolded from the start: the ways to the engine, to an Agent's own state, and to `chosen`. */
function unfolded(chosen: string | null): ReadonlySet<string> {
  const open = new Set<string>();
  const state = [...names].find(([, name]) => name === "agent_state/")?.[0];
  for (const id of [ENGINE, state, chosen])
    for (let at = links.parents.get(id ?? ""); at; at = links.parents.get(at)) open.add(at);
  return open;
}

/** Whether everything that holds the entry is open. */
function shown(id: string, open: ReadonlySet<string>): boolean {
  const parent = links.parents.get(id);
  return !parent || (open.has(parent) && shown(parent, open));
}

export function Board({
  chosen,
  onChoose,
}: {
  /** The module, or the entry of a tree, that is held lit. */
  chosen: string | null;
  onChoose(id: string | null): void;
}) {
  const { locale } = useSiteLocale();
  const [pointed, setPointed] = useState<string | null>(null);
  const [open, setOpen] = useState(() => unfolded(chosen));
  const sheet = useRef<HTMLDivElement>(null);
  const active = chosen ?? pointed;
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

  // An address that names something shows it.
  const first = useRef(chosen);
  useEffect(() => {
    if (first.current === null) return;
    const id = CSS.escape(first.current);
    sheet
      .current!.querySelector(`[data-card="${id}"], [data-entry="${id}"]`)
      ?.scrollIntoView({ block: "center" });
  }, []);

  const words = S.map.board;
  const users = ({ modules }: Lit) => {
    const titles = [...modules].map((id) => nodes.get(id)?.title[locale] ?? words.engine.title);
    return titles.length > 0 ? words.usedBy(titles.join(words.and)) : words.unowned;
  };
  return (
    <Canvas label={S.map.canvas.label}>
      <div
        ref={sheet}
        className="bd"
        data-lit={lit ? "" : undefined}
        style={moduleStyle(active)}
        key={locale}
      >
        <p className="bd-says">{words.how}</p>
        <Diagram active={active} lit={lit} chosen={chosen} onPoint={setPointed} onChoose={choose} />
        {active !== null && lit && !isModule(active) && (
          <p id="bd-used" className="bd-says bd-used">
            <strong>{names.get(active)}</strong> {users(lit)}
          </p>
        )}
        {world.legends.map((legend) => (
          <Tree
            key={legend.id}
            legend={legend}
            lit={lit && lit.entries}
            ends={ends}
            active={active}
            chosen={chosen}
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
            onChoose={choose}
          />
        ))}
        <Repositories />
        <EngineLines lit={lit?.modules} />
        <TreeLines module={active !== null && isModule(active) ? active : null} ends={ends} />
      </div>
    </Canvas>
  );
}
