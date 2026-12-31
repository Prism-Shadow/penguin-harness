/**
 * The modules: the Agent engine in the middle, in it what every Agent comes with, and around it the
 * layers it works with, a group to a layer and a card to a module.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { nodes } from "../../../lib/map/data";
import { colourOf, ENGINE, LAYERS } from "../../../lib/map/layers";
import type { Layer } from "../../../lib/map/layers";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { CardButton } from "../canvas/card";
import { MapIcon, NodeIcon } from "../map-icon";
import { Note } from "./note";
import type { Pointing } from "./tree";

export const moduleStyle = (id: string | null) =>
  ({
    "--g": colourOf(id),
    ...(id === ENGINE && { "--g-bar": "var(--map-engine-bar)" }),
  }) as CSSProperties;

/** What the engine does over and over. */
function Loop() {
  const { loop } = S.map.board.engine;
  return (
    <span className="bd-loop">
      {loop.map((step) => (
        <span key={step}>{step}</span>
      ))}
    </span>
  );
}

export function Diagram({
  active,
  lit,
  chosen,
  onPoint,
  onChoose,
}: Pointing & {
  /** What is lit. */
  active: string | null;
  lit: Lit | null;
  /** What is held lit. */
  chosen: string | null;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.board;
  const card = (id: string) => ({
    id,
    lit: lit?.modules.has(id) ?? false,
    "aria-pressed": chosen === id,
    onPointerEnter: () => onPoint(id),
    onPointerLeave: () => onPoint(null),
    onFocus: () => onPoint(id),
    onBlur: () => onPoint(null),
    onClick: () => onChoose(id),
  });
  const group = ({ id: layer, group: named, modules }: Layer): ReactNode => (
    <section
      key={layer}
      className="cv-group"
      data-layer={layer}
      aria-labelledby={`bd-${layer}`}
      style={{ "--g": `var(--map-${layer})` } as CSSProperties}
    >
      <h3 id={`bd-${layer}`}>{nodes.get(named)!.title[locale]}</h3>
      <div className="bd-cards">
        {modules.map((node) => (
          <CardButton
            {...card(node.id)}
            key={node.id}
            icon={<NodeIcon node={node} />}
            title={node.title[locale]}
          />
        ))}
      </div>
    </section>
  );
  return (
    <>
      {LAYERS.filter(({ id }) => id !== "builtin").map(group)}
      <div className="bd-core">
        <CardButton
          {...card(ENGINE)}
          className="bd-engine"
          icon={<MapIcon name="refresh" />}
          title={words.engine.title}
          style={moduleStyle(ENGINE)}
        >
          <Loop />
        </CardButton>
        {LAYERS.filter(({ id }) => id === "builtin").map(group)}
        <Note id={active} />
      </div>
    </>
  );
}
