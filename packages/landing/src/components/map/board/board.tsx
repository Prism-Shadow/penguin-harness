/**
 * All of the project on one canvas: the modules around the engine, the official plugins, four trees
 * with one number to an entry, and the repositories it comes from. Pointing at a module, a plugin or
 * an entry of a tree lights what belongs to it; a click holds it.
 */
import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { nodes, trees, world } from "../../../lib/map/data";
import { isModule } from "../../../lib/map/layers";
import type { Row } from "../../../lib/map/folded";
import { links } from "../../../lib/map/links";
import type { Lit } from "../../../lib/map/lit";
import { plugins } from "../../../lib/map/plugins";
import { S } from "../../../lib/strings";
import { Canvas } from "../canvas/canvas";
import { Diagram, moduleStyle } from "./diagram";
import { EngineLines } from "./engine-lines";
import { Repositories } from "./repositories";
import { Shipped } from "./shipped";
import { Tree } from "./tree";
import { TreeLines } from "./tree-lines";
import "./board.css";

/** More modules than this are counted: they are lit, and their names would cover the board. */
const NAMED = 5;

const rows = new Map<string, Row>();
const add = (entries: readonly Row[]): void => {
  for (const row of entries) {
    rows.set(row.id, row);
    add(row.children ?? []);
  }
};
for (const { entries } of trees) add(entries);

/** Unfolded from the start: the ways to what the data names, and to `chosen`. */
function unfolded(chosen: string | null): ReadonlySet<string> {
  const open = new Set<string>();
  const openTo = (id: string) => {
    for (const holder of links.holders.get(id) ?? []) {
      open.add(holder);
      openTo(holder);
    }
  };
  for (const id of [...world.open, chosen]) if (id !== null) openTo(id);
  return open;
}

export function Board({
  chosen,
  onChoose,
}: {
  /** The module, the plugin or the entry of a tree that is held lit. */
  chosen: string | null;
  onChoose(id: string | null): void;
}) {
  const { locale } = useSiteLocale();
  const [pointed, setPointed] = useState<string | null>(null);
  const [open, setOpen] = useState(() => unfolded(chosen));
  const active = chosen ?? pointed;
  const [told, setTold] = useState(false);
  if (!told && chosen !== null && (isModule(chosen) || plugins.has(chosen))) setTold(true);
  const lit = useMemo(() => (active === null ? null : links.lit(active)), [active]);
  const choose = useCallback(
    (id: string) => onChoose(id === chosen ? null : id),
    [onChoose, chosen],
  );

  const words = S.map.board;
  const users = ({ modules }: Lit) => {
    const titles = [...modules].map((id) => nodes.get(id)?.title[locale] ?? words.engine.title);
    if (titles.length > NAMED) return words.usedByMany(titles.length);
    return titles.length > 0 && words.usedBy(titles.join(words.and));
  };
  /** The entry or the plugin that is lit. */
  const row = active === null || isModule(active) ? undefined : rows.get(active);
  const plugin = active === null ? undefined : plugins.get(active);

  return (
    <Canvas
      label={S.map.canvas.label}
      hint={active === null && !told && words.how}
      says={
        (row || plugin) && (
          <span id="bd-used">
            <strong>
              {plugin?.title[locale] ??
                (row!.rest
                  ? words.rest(row!.children!.length)
                  : (row!.title?.[locale] ?? row!.name))}
            </strong>{" "}
            {users(lit!) ||
              (plugin
                ? plugin.entries.length > 0
                  ? words.noModule
                  : words.outside
                : words.unowned)}
          </span>
        )
      }
      onEscape={chosen === null ? null : () => onChoose(null)}
    >
      <div
        className="bd"
        data-lit={lit ? "" : undefined}
        style={{ ...moduleStyle(active), "--trees": trees.length } as CSSProperties}
        key={locale}
      >
        <Diagram lit={lit} chosen={chosen} onPoint={setPointed} onChoose={choose} />
        {plugins.size > 0 && (
          <Shipped
            lit={lit}
            active={active}
            chosen={chosen}
            onPoint={setPointed}
            onChoose={choose}
          />
        )}
        {trees.map((legend) => (
          <Tree
            key={legend.id}
            legend={legend}
            lit={lit && lit.entries}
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
        <TreeLines
          module={active !== null && isModule(active) ? active : null}
          lit={lit?.entries}
          open={open}
        />
      </div>
    </Canvas>
  );
}
