/**
 * The strip between the diagram and its trees: the principles every module follows, or what is
 * pointed at. Always the same height, so that nothing below it moves.
 */
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { ENGINE, isModule } from "../../../lib/map/layers";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { ModuleIcon, moduleStyle } from "./diagram";

const RULES = world.nodes.filter(({ kind }) => kind === "principle");

function Rules() {
  const { locale } = useSiteLocale();
  return (
    <>
      <h3>{S.map.architecture.rules}</h3>
      <ul className="ar-rules">
        {RULES.map(({ id, title }) => (
          <li key={id}>
            <Link to={writeAddress({ id })}>{title[locale]}</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Module({ id, node }: { id: string; node: NodeSummary | undefined }) {
  const { locale } = useSiteLocale();
  const words = S.map.architecture.engine;
  const engine = id === ENGINE;
  return (
    <>
      <h3>
        {engine ? <MapIcon name="refresh" /> : node && <ModuleIcon node={node} />}
        {engine ? words.title : node?.title[locale]}
      </h3>
      <p>{engine ? words.principle : world.footprints[id]?.principle?.[locale]}</p>
    </>
  );
}

export function Note({
  id,
  name,
  lit,
  nodes,
}: {
  id: string | null;
  /** Of an entry of a tree. */
  name: string | undefined;
  lit: Lit | null;
  nodes: NodeIndex;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.architecture;
  const shown = id !== null && lit !== null;
  const users = [...(lit?.modules ?? [])].map((module) =>
    module === ENGINE ? words.engine.title : nodes.get(module)?.title[locale],
  );
  return (
    <div className="ar-note" data-lit={shown ? "" : undefined} style={moduleStyle(id)}>
      {!shown ? (
        <Rules />
      ) : isModule(id) ? (
        <Module id={id} node={nodes.get(id)} />
      ) : (
        <>
          <h3>{name}</h3>
          <p>
            {users.length > 0 ? words.usedBy(users.join(words.and)) : words.unowned}
            {nodes.has(id) && (
              <Link to={writeAddress({ id })}>
                {words.more}
                <MapIcon name="chevronRight" />
              </Link>
            )}
          </p>
        </>
      )}
    </div>
  );
}
