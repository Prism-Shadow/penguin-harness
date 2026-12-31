/**
 * All of the project on one canvas: the modules around the engine, the official plugins, four trees
 * with one number to an entry, and the repositories it comes from. Pointing at a module, or at an entry of a tree, lights
 * what belongs to it; a click holds it.
 */
import { useCallback, useMemo, useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { nodes, trees } from "../../../lib/map/data";
import { ENGINE, isModule } from "../../../lib/map/layers";
import type { Row } from "../../../lib/map/folded";
import { links } from "../../../lib/map/links";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { Canvas } from "../canvas/canvas";
import { Diagram, moduleStyle } from "./diagram";
import { EngineLines } from "./engine-lines";
import { Repositories } from "./repositories";
import { Shipped } from "./shipped";
import { Tree } from "./tree";
import { TreeLines } from "./tree-lines";
import "./board.css";

const rows = new Map<string, Row>();
const add = (entries: readonly Row[]): void => {
  for (const row of entries) {
    rows.set(row.id, row);
    add(row.children ?? []);
  }
};
for (const { entries } of trees) add(entries);

/** Unfolded from the start: the ways to the engine, to an Agent's own state, and to `chosen`. */
function unfolded(chosen: string | null): ReadonlySet<string> {
  const open = new Set<string>();
  const state = [...rows].find(([, { name }]) => name === "agent_state/")?.[0];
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
  const active = chosen ?? pointed;
  const [told, setTold] = useState(false);
  if (!told && chosen !== null && isModule(chosen)) setTold(true);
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

  const words = S.map.board;
  const users = ({ modules }: Lit) => {
    const titles = [...modules].map((id) => nodes.get(id)?.title[locale] ?? words.engine.title);
    return titles.length > 0 ? words.usedBy(titles.join(words.and)) : words.unowned;
  };
  /** The entry that is lit. */
  const used = active === null || isModule(active) ? undefined : rows.get(active);
  return (
    <Canvas
      label={S.map.canvas.label}
      hint={active === null && !told && words.how}
      says={
        used && (
          <span id="bd-used">
            <strong>{used.rest ? words.rest(used.children!.length) : used.name}</strong>{" "}
            {users(lit!)}
          </span>
        )
      }
      onEscape={chosen === null ? null : () => onChoose(null)}
    >
      <div className="bd" data-lit={lit ? "" : undefined} style={moduleStyle(active)} key={locale}>
        <Diagram lit={lit} chosen={chosen} onPoint={setPointed} onChoose={choose} />
        <Shipped lit={lit} />
        {trees.map((legend) => (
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
