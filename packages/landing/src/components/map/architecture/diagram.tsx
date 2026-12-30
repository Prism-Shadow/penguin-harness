/**
 * The modules on a canvas: the Agent engine in the middle, and around it the layers it works with,
 * a group to a layer and a card to a module.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import type { NodeIndex } from "../../../lib/map/data";
import { colourOf, ENGINE, LAYERS } from "../../../lib/map/layers";
import type { Layer } from "../../../lib/map/layers";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { Canvas } from "../canvas/canvas";
import { CardButton } from "../canvas/card";
import { artOf } from "../map-art";
import { MapIcon, iconOf } from "../map-icon";
import { Links } from "./links";
import type { Pointing } from "./tree";

/** A module's own line glyph: the one the app shows in its sidebar and its tabs. */
export function ModuleIcon({ node }: { node: NodeSummary }) {
  const icon = iconOf(node);
  return icon && <MapIcon name={icon} path={artOf(node.id)?.glyph} />;
}

export const moduleStyle = (id: string | null) =>
  ({
    "--g": colourOf(id),
    ...(id === ENGINE && { "--g-bar": "var(--map-engine-bar)" }),
  }) as CSSProperties;

/** What the engine does over and over. */
function Loop() {
  const { loop } = S.map.architecture.engine;
  return (
    <span className="ar-loop">
      {loop.map((step) => (
        <span key={step}>{step}</span>
      ))}
    </span>
  );
}

export function Diagram({
  nodes,
  lit,
  chosen,
  onPoint,
  onChoose,
}: Pointing & {
  nodes: NodeIndex;
  lit: Lit | null;
  /** The module whose details are open. */
  chosen: string | null;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.architecture;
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
      aria-labelledby={`ar-${layer}`}
      style={{ "--g": `var(--map-${layer})` } as CSSProperties}
    >
      <h3 id={`ar-${layer}`}>{nodes.get(named)!.title[locale]}</h3>
      <div className="ar-cards">
        {modules.map((node) => (
          <CardButton
            {...card(node.id)}
            key={node.id}
            icon={<ModuleIcon node={node} />}
            title={node.title[locale]}
            line={node.line[locale]}
          />
        ))}
      </div>
    </section>
  );
  return (
    <Canvas label={S.map.canvas.label} focus={chosen}>
      <div className="ar" data-lit={lit?.modules.size ? "" : undefined}>
        {LAYERS.map(group)}
        <CardButton
          {...card(ENGINE)}
          className="ar-engine"
          icon={<MapIcon name="refresh" />}
          title={words.engine.title}
          line={words.engine.line}
          style={moduleStyle(ENGINE)}
        >
          <Loop />
        </CardButton>
        <Links lit={lit?.modules} />
      </div>
    </Canvas>
  );
}
