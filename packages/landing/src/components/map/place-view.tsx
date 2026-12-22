/** One place on the map: its name, its sentence, and what it holds, as much as its size allows. */
import { memo } from "react";
import type { CSSProperties } from "react";
import type { NodeSummary } from "../../../../docs/map/src/types";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Place } from "../../lib/map/layout";
import type { Face } from "../../lib/map/scene";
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
  /** The one place Tab stops at; the arrow keys move it. */
  tabStop: boolean;
  /** The names of the lit places inside, when this one is closed. */
  chips: readonly { id: string; title: string; href: string }[];
  /** Its number on the worked example being followed. */
  step: { number: number; current: boolean } | null;
  meters: readonly Meter[];
  /** "8 parts": what opens on going in. */
  holds: string | null;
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
  tabStop,
  chips,
  step,
  meters,
  holds,
  plannedLabel,
  experimentalLabel,
}: PlaceViewProps) {
  const role = roleOf(place);
  const icon = role === "tile" || role === "cell" ? iconOf(node) : null;
  const { rect } = place;
  const style = {
    "--x": rect.x,
    "--y": rect.y,
    "--w": rect.w,
    "--h": rect.h,
    "--u": place.seenAt,
    "--head": place.head,
  } as CSSProperties;
  return (
    <div
      className="map-place"
      style={style}
      data-role={role}
      data-region={node.id.split("/", 1)[0]}
      data-face={face}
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
          {icon && <MapIcon name={icon} className="map-icon" />}
          <span className="map-title">{node.title[locale]}</span>
          {node.status !== "shipped" && (
            <span className="map-status">
              {node.status === "planned" ? plannedLabel : experimentalLabel}
            </span>
          )}
        </span>
        <span className="map-line">{node.line[locale]}</span>
        {node.stat && meters.length === 0 && (
          <span className="map-stat">
            <b>{node.stat.value[locale]}</b> {node.stat.label[locale]}
          </span>
        )}
        {holds && face === "card" && chips.length === 0 && <span className="map-holds">{holds}</span>}
      </a>
      {meters.length > 0 && (
        <span className="map-meters">
          {meters.map((meter) => (
            <span key={meter.label} className="map-meter" data-full={meter.value >= meter.limit ? "" : undefined}>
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
      {chips.length > 0 && (
        <span className="map-chips">
          {chips.map((chip) => (
            <a key={chip.id} href={chip.href} data-place={chip.id} tabIndex={-1} className="map-chip">
              {chip.title}
            </a>
          ))}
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
