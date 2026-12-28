/**
 * PenguinHarness in one picture. In the middle the loop: the model, the tools, and what goes back
 * and forth until the task is done. Around it the features in their groups, each group where it
 * meets the loop, with an arrow that says how. Every feature stands here once and opens its
 * details.
 */
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import type { NodeSummary } from "../../../../../docs/map/src/types";
import { groups } from "../../../lib/map/drawn";
import { S } from "../../../lib/strings";
import { Arrow } from "../figure";
import { artOf } from "../map-art";
import { MapIcon, iconOf } from "../map-icon";
import { useMapState } from "../state";
import "../figure.css";
import "./features.css";

/** The feature's own line glyph: the one the app shows in its sidebar and its tabs. */
function FeatureIcon({ node }: { node: NodeSummary }) {
  const icon = iconOf(node);
  return icon && <MapIcon name={icon} path={artOf(node.id)?.glyph} />;
}

function Tile({ node }: { node: NodeSummary }) {
  const { locale } = useSiteLocale();
  const { selected, toggle } = useMapState();
  // A part of the feature may be what is chosen in its details.
  const chosen = selected === node.id || selected?.startsWith(`${node.id}/`) === true;
  return (
    <button
      type="button"
      className="ft-tile"
      data-feature={node.id}
      aria-labelledby={`ft-${node.id}`}
      aria-describedby={`ft-${node.id}-line`}
      aria-pressed={chosen}
      onClick={() => toggle(node.id)}
    >
      <FeatureIcon node={node} />
      <span>
        <strong id={`ft-${node.id}`}>{node.title[locale]}</strong>
        <span id={`ft-${node.id}-line`} className="ft-line">
          {node.line[locale]}
        </span>
      </span>
    </button>
  );
}

/** One of the owner's groups: its name and its boxes. */
function Group({ name }: { name: string }) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const id = `capabilities/${name}`;
  const own = groups.find((group) => group.id === id)?.features ?? [];
  return (
    <section className="ft-group" data-group={name} aria-labelledby={`ft-${id}`}>
      {/* The box of the tools has the name of its group already. */}
      <h3 id={`ft-${id}`} className={name === "tools" ? "sr-only" : undefined}>
        {nodes.get(id)?.title[locale]}
      </h3>
      <ul>
        {own.map((feature) => (
          <li key={feature.id}>
            <Tile node={nodes.get(feature.id)!} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What goes over and what comes back. The lines lie between columns, and on a phone they stand
 * between what is above and what is below.
 */
function Ways({
  over,
  back,
  accent,
  className,
  children,
}: {
  over: string;
  back: string;
  accent?: boolean;
  className: string;
  children?: ReactNode;
}) {
  const tone = accent ? "accent" : "quiet";
  return (
    <div className={`ft-ways ${className}`}>
      <Arrow to="right" tone={tone} label={over} className="ft-lying" />
      <Arrow to="down" tone={tone} label={over} className="ft-standing" />
      {children}
      <Arrow to="left" tone={tone} label={back} className="ft-lying" />
      <Arrow to="up" tone={tone} label={back} className="ft-standing" />
    </div>
  );
}

/** A piece of the loop that opens its place on the map. */
function Piece({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: ReactNode;
}) {
  const { nodes, selected, toggle } = useMapState();
  return (
    <button
      type="button"
      className={className}
      aria-pressed={selected === id}
      disabled={!nodes.has(id)}
      onClick={() => toggle(id)}
    >
      {children}
    </button>
  );
}

/** What an Agent works with before any plugin is there. */
const HANDS: readonly { icon: IconName; name: "shell" | "files" | "subagents" }[] = [
  { icon: "terminalPrompt", name: "shell" },
  { icon: "file", name: "files" },
  { icon: "robotPair", name: "subagents" },
];

function Loop() {
  const words = S.map.features.loop;
  return (
    <section className="ft-loop" aria-labelledby="ft-loop">
      <h3 id="ft-loop">
        <Piece id="engine/core" className="ft-engine">
          {words.engine}
          <MapIcon name="chevronRight" />
        </Piece>
        <small>{words.where}</small>
      </h3>
      <div className="ft-round">
        <Piece id="engine/mmsp" className="ft-model">
          <MapIcon name="brain" />
          <b>{words.model}</b>
          <small>{words.modelNote}</small>
        </Piece>
        <Ways accent over={words.call} back={words.result} className="ft-between">
          <p>
            <MapIcon name="refresh" />
            {words.again}
          </p>
        </Ways>
        <div className="ft-tools">
          <b>{words.tools}</b>
          <ul className="ft-hands">
            {HANDS.map(({ icon, name }) => (
              <li key={name}>
                <MapIcon name={icon} />
                {words.hands[name]}
              </li>
            ))}
          </ul>
          <Group name="tools" />
        </div>
      </div>
      <Arrow to="down" className="ft-writes" />
      <Piece id="engine/designs/trace" className="ft-trace">
        <MapIcon name="history" />
        <b>{words.trace}</b>
        <small>{words.traceNote}</small>
      </Piece>
    </section>
  );
}

export function Features() {
  const { ways } = S.map.features;
  return (
    <div className="ft">
      <Group name="manage" />
      <Arrow to="down" label={ways.manage} className="ft-way" />
      <Group name="talk" />
      <Ways over={ways.ask} back={ways.answer} className="ft-at-talk" />
      <Loop />
      <Ways over={ways.work} back={ways.wake} className="ft-at-sidebar" />
      <Group name="sidebar" />
      <Arrow to="up" label={ways.core} className="ft-way" />
      <Group name="core" />
    </div>
  );
}
