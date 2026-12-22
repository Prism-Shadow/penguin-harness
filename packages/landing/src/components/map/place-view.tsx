/** One place on the map: its name, its sentence, and what it holds, as much as its size allows. */
import { memo } from "react";
import type { CSSProperties } from "react";
import type { NodeSummary } from "../../../../docs/map/src/types";
import { AppTileIcon } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { artOf } from "./map-art";
import type { Place } from "../../lib/map/layout";
import type { Face } from "../../lib/map/scene";
import { S } from "../../lib/strings";
import { MapIcon, iconOf } from "./map-icon";

/** A count against its limit, with the "Size" switch on. */
export interface Meter {
  label: string;
  value: number;
  limit: number;
}

export interface PlaceViewProps {
  node: NodeSummary;
  place: Place;
  face: Face;
  locale: SiteLocale;
  href: string;
  /** Off the thread that is showing. */
  dim: boolean;
  /** On the thread that is showing. */
  lit: boolean;
  selected: boolean;
  /** A capability's icon while only its name shows: smaller in little room. */
  iconSize: number;
  /** The one place Tab stops at; the arrow keys move it. */
  tabStop: boolean;
  /**
   * A closed region's names, `top` px under its edge: of what is in it, or of what is lit in it.
   * `href: null` is a name for several places.
   */
  slot: {
    top: number;
    lit: boolean;
    names: readonly { key: string; title: string; href: string | null }[];
    more: number;
  } | null;
  /** Its number on the worked example being followed. */
  step: { number: number; current: boolean } | null;
  meters: readonly Meter[];
  /** With "Planned" on: how many planned places are in here, while it is closed. */
  later: number;
  /** With "Size" on, for a library, package or plugin: the size of the largest of its kind. */
  largest: number | null;
  /** Says which way its bands rest on each other, once they show. */
  axis: string | null;
  /** A capability's routes, commands and plugins: beside its heading, or under what it holds. */
  reach: readonly { label: string; value: string; code: boolean }[];
  /** Whether there is room for its number beside its name, and for its sentence. */
  stat: boolean;
  sentence: boolean;
  /** The names of what it holds, as many as there is room for, and how many are left out. */
  holds: readonly { name: string; lit: boolean }[];
  more: number;
  /** Where it is in the code: the path as much as there is room for, and what is there. */
  code: readonly { path: string; text: string; role: string | null }[];
  moreCode: number;
  /** What it goes with. */
  ties: readonly NodeSummary[];
  moreTies: number;
  plannedLabel: string;
  experimentalLabel: string;
}

type Role = "main" | "region" | "group" | "tile" | "cell";

export function roleOf(place: Place): Role {
  if (place.id === "capabilities") return "main";
  if (place.depth === 0) return "region";
  if (place.parent === "capabilities") return "group";
  return place.id.startsWith("capabilities/") && place.depth === 2 ? "tile" : "cell";
}

export const PlaceView = memo(function PlaceView({
  node,
  place,
  face,
  locale,
  href,
  dim,
  lit,
  selected,
  iconSize,
  tabStop,
  slot,
  step,
  meters,
  later,
  largest,
  axis,
  reach,
  stat,
  sentence,
  holds,
  more,
  code,
  moreCode,
  ties,
  moreTies,
  plannedLabel,
  experimentalLabel,
}: PlaceViewProps) {
  const role = roleOf(place);
  const art = role === "tile" || role === "cell" ? artOf(node.id, node.source) : undefined;
  const icon = role === "cell" && !art && node.kind !== "library" ? iconOf(node) : null;
  const artSize = role === "cell" ? 20 : { name: iconSize, card: 44, open: 48 }[face];
  const { rect } = place;
  const style = {
    "--x": rect.x,
    "--y": rect.y,
    "--w": rect.w,
    "--h": rect.h,
    "--u": place.seenAt,
    "--head": place.head,
    "--p": place.pad,
    "--o": place.opensAt < Infinity ? place.opensAt : 1,
  } as CSSProperties;
  return (
    <div
      className="map-place"
      style={style}
      data-role={role}
      data-region={node.id.split("/", 1)[0]}
      data-face={role === "tile" && face === "card" && !sentence ? "name" : face}
      data-stacked={role === "tile" && rect.w < 120 ? "" : undefined}
      data-beside={place.beside ? "" : undefined}
      data-dim={dim ? "" : undefined}
      data-lit={lit ? "" : undefined}
      data-selected={selected ? "" : undefined}
      data-status={node.status}
      data-step={step ? (step.current ? "current" : "") : undefined}
    >
      <a
        className="map-face"
        href={href}
        data-place={node.id}
        tabIndex={tabStop ? 0 : -1}
        aria-current={selected ? "true" : undefined}
      >
        <span className="map-name">
          {art && <AppTileIcon art={art} size={artSize} />}
          {icon && <MapIcon name={icon} className="map-icon" />}
          <span className="map-title">
            {node.title[locale]}
            {later > 0 && role === "tile" && face === "name" && (
              <span className="map-later">{S.map.later(later)}</span>
            )}
          </span>
          {node.status !== "shipped" && face !== "name" && (
            <span className="map-status">
              {node.status === "planned" ? plannedLabel : experimentalLabel}
            </span>
          )}
        </span>
        {sentence && (
          <span className="map-line">
            {node.line[locale]}
            {axis && (locale === "zh" ? axis : ` ${axis}`)}
          </span>
        )}
        {holds.length > 0 && (
          <span className="map-holds">
            {holds.map(({ name, lit }) => (
              <span key={name} data-lit={lit ? "" : undefined}>
                {name}
              </span>
            ))}
            {more > 0 && <span>+{more}</span>}
          </span>
        )}
        {face !== "open" && reach.length > 0 && <Reach rows={reach} />}
        {code.length > 0 && (
          <span className="map-code">
            {code.map(({ path, text, role: does }, index) => (
              <span key={index} title={path}>
                {does && <span>{does}</span>}
                <code>
                  {text}
                  {moreCode > 0 && index === code.length - 1 && <i>+{moreCode}</i>}
                </code>
              </span>
            ))}
          </span>
        )}
        {ties.length > 0 && (
          <span className="map-ties">
            {ties.map((tie) => (
              <Tie key={tie.id} node={tie} locale={locale} />
            ))}
            {moreTies > 0 && <span>+{moreTies}</span>}
          </span>
        )}
        {stat && meters.length === 0 && node.stat && (
          <span className="map-stat">
            <b>{node.stat.value[locale]}</b> {node.stat.label[locale]}
            {later > 0 && role === "region" && (
              <span className="map-later">{S.map.later(later)}</span>
            )}
          </span>
        )}
      </a>
      {meters.length > 0 && (
        <span className="map-meters">
          {meters.map((meter) => (
            <span
              key={meter.label}
              className="map-meter"
              data-full={meter.value >= meter.limit ? "" : undefined}
            >
              <span>
                <b>{meter.value}</b> / {meter.limit} {meter.label}
              </span>
              <span className="map-meter-track" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (meter.value / meter.limit) * 100)}%` }} />
              </span>
            </span>
          ))}
        </span>
      )}
      {face === "open" && reach.length > 0 && <Reach rows={reach} />}
      {slot !== null && slot.names.length > 0 && (
        <span className="map-slot" data-lit={slot.lit ? "" : undefined} style={{ top: slot.top }}>
          {slot.names.map(({ key, title, href: to }) =>
            to === null ? (
              <span key={key}>{title}</span>
            ) : (
              <a key={key} href={to} data-place={key} tabIndex={-1}>
                {title}
              </a>
            ),
          )}
          {slot.more > 0 && <span data-more="">+{slot.more}</span>}
        </span>
      )}
      {largest !== null && (
        <span className="map-size" aria-hidden="true">
          <span style={{ width: `${((node.size ?? 0) / largest) * 100}%` }} />
        </span>
      )}
      {step && (
        <span className="map-step" aria-hidden="true">
          {step.number}
        </span>
      )}
    </div>
  );
});

/** A place this one goes with, by its icon and its name; a click chooses it. */
function Tie({ node, locale }: { node: NodeSummary; locale: SiteLocale }) {
  const art = artOf(node.id, node.source);
  const icon = art ? null : iconOf(node);
  return (
    <span className="map-tie" data-place={node.id}>
      {art && <AppTileIcon art={art} size={16} />}
      {icon && <MapIcon name={icon} className="map-icon" />}
      {node.title[locale]}
    </span>
  );
}

function Reach({ rows }: { rows: PlaceViewProps["reach"] }) {
  return (
    <span className="map-reach">
      {rows.map(({ label, value, code }) => (
        <span key={label}>
          <span>{label}</span>
          <span data-code={code ? "" : undefined}>{value}</span>
        </span>
      ))}
    </span>
  );
}
