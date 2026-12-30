/**
 * The modules as a layered diagram: a band to a layer, a box to a module. The lowest band is what
 * the others stand on: the Agent engine and the tools it calls.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import type { NodeIndex } from "../../../lib/map/data";
import { colourOf, ENGINE, LAYERS } from "../../../lib/map/layers";
import type { LayerId } from "../../../lib/map/layers";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import { artOf } from "../map-art";
import { MapIcon, iconOf } from "../map-icon";
import type { Pointing } from "./tree";

/** A module's own line glyph: the one the app shows in its sidebar and its tabs. */
export function ModuleIcon({ node }: { node: NodeSummary }) {
  const icon = iconOf(node);
  return icon && <MapIcon name={icon} path={artOf(node.id)?.glyph} />;
}

interface State extends Pointing {
  lit: Lit | null;
  held: string | null;
}

function Box({
  id,
  title,
  line,
  icon,
  className = "",
  children,
  lit,
  held,
  onPoint,
  onChoose,
}: State & {
  id: string;
  title: string;
  line: string;
  icon: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`ar-box ${className}`}
      data-module={id}
      data-lit={lit?.modules.has(id) ? "" : undefined}
      aria-pressed={held === id}
      aria-labelledby={`ar-${id}`}
      aria-describedby={`ar-${id}-line`}
      onPointerEnter={() => onPoint(id)}
      onPointerLeave={() => onPoint(null)}
      onFocus={() => onPoint(id)}
      onBlur={() => onPoint(null)}
      onClick={() => onChoose(id)}
    >
      <span className="ar-name">
        {icon}
        <strong id={`ar-${id}`}>{title}</strong>
      </span>
      <span id={`ar-${id}-line`} className="ar-line">
        {line}
      </span>
      {children}
    </button>
  );
}

function Band({ layer, title, children }: { layer: LayerId; title: string; children: ReactNode }) {
  return (
    <section
      className="ar-band"
      data-layer={layer}
      aria-labelledby={`ar-${layer}`}
      style={{ "--g": `var(--map-${layer})` } as CSSProperties}
    >
      <h3 id={`ar-${layer}`}>{title}</h3>
      <div className="ar-boxes">{children}</div>
    </section>
  );
}

export function Diagram({ nodes, ...state }: State & { nodes: NodeIndex }) {
  const { locale } = useSiteLocale();
  const { base, engine } = S.map.architecture;
  return (
    <div className="ar" data-lit={state.lit?.modules.size ? "" : undefined}>
      {LAYERS.map(({ id, group, modules }) => (
        <Band key={id} layer={id} title={id === "tools" ? base : nodes.get(group)!.title[locale]}>
          {id === "tools" && (
            <Box
              {...state}
              id={ENGINE}
              title={engine.title}
              line={engine.line}
              icon={<MapIcon name="refresh" />}
              className="ar-engine"
            >
              <span className="ar-calls" aria-hidden="true">
                {engine.calls}
                <MapIcon name="arrowRightCentered" />
              </span>
            </Box>
          )}
          {modules.map((node) => (
            <Box
              {...state}
              key={node.id}
              id={node.id}
              title={node.title[locale]}
              line={node.line[locale]}
              icon={<ModuleIcon node={node} />}
            />
          ))}
        </Band>
      ))}
    </div>
  );
}

export const moduleStyle = (id: string | null) => ({ "--g": colourOf(id) }) as CSSProperties;
