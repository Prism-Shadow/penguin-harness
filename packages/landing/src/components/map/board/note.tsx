/**
 * What the project keeps to, in the middle of the diagram: the principles of all modules, or the
 * one of the module that is lit. Always the same height, so that nothing moves.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { nodes, world } from "../../../lib/map/data";
import { isModule } from "../../../lib/map/layers";
import { S } from "../../../lib/strings";
import { NodeIcon } from "../map-icon";

const RULES = world.nodes.filter(({ kind }) => kind === "principle");

function Module({ id }: { id: string }) {
  const { locale } = useSiteLocale();
  const words = S.map.board;
  const node = nodes.get(id);
  // The engine, whose name stands right above.
  if (!node)
    return (
      <>
        <h3>{words.rules}</h3>
        <p>{words.engine.principle}</p>
      </>
    );
  return (
    <>
      <h3>
        <NodeIcon node={node} />
        {node.title[locale]}
        <span>{node.line[locale]}</span>
      </h3>
      <p>{world.footprints[id]?.principle?.[locale]}</p>
    </>
  );
}

/** `id` of what is lit: an entry of a tree changes nothing here. */
export function Note({ id }: { id: string | null }) {
  const { locale } = useSiteLocale();
  const module = id !== null && isModule(id);
  return (
    <div className="bd-note" data-lit={module ? "" : undefined}>
      {module ? (
        <Module id={id} />
      ) : (
        <>
          <h3>{S.map.board.rules}</h3>
          <ul>
            {RULES.map((rule) => (
              <li key={rule.id}>{rule.title[locale]}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
