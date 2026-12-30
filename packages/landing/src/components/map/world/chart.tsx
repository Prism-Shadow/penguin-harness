/** The map itself: land as dots, the Agent engine as the hub, and a flight to each component. */
import { Fragment } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeIndex } from "../../../lib/map/data";
import { CITIES, COLUMNS, flight, HUB, LAND_PATH, REGIONS, ROWS } from "../../../lib/map/geography";
import type { Spot } from "../../../lib/map/geography";
import type { Lit } from "../../../lib/map/lit";
import { S } from "../../../lib/strings";
import type { Pointing } from "./legend";

const at = ({ x, y }: Spot) => ({ left: `${(100 * x) / COLUMNS}%`, top: `${(100 * y) / ROWS}%` });
const CITY_IDS = Object.keys(CITIES);

export function Chart({
  nodes,
  lit,
  pinned,
  onPoint,
  onChoose,
}: Pointing & { nodes: NodeIndex; lit: Lit | null; pinned: string | null }) {
  const { locale } = useSiteLocale();
  const legs = lit?.route?.slice(1).map((to, index) => [lit.route![index]!, to] as const) ?? [];
  return (
    <div className="wm-chart" data-lit={lit ? "" : undefined}>
      <svg viewBox={`0 0 ${COLUMNS} ${ROWS}`} aria-hidden="true">
        <path className="wm-land" d={LAND_PATH} />
        {CITY_IDS.map((id) => (
          <path
            key={id}
            className="wm-flight"
            data-lit={!lit?.route && lit?.cities.has(id) ? "" : undefined}
            d={flight(HUB, CITIES[id]!)}
          />
        ))}
        {legs.map(([from, to], index) => (
          <path
            key={index}
            className="wm-flight"
            data-lit=""
            d={flight(CITIES[from]!, CITIES[to]!)}
          />
        ))}
      </svg>
      <span className="wm-hub" style={at(HUB)}>
        <i />
        {S.map.world.hub}
      </span>
      {Object.entries(REGIONS).map(([group, spot]) => (
        <Fragment key={group}>
          <span className="wm-region" style={at(spot)}>
            {nodes.get(group)?.title[locale]}
          </span>
          {CITY_IDS.filter((id) => nodes.get(id)?.parent === group).map((id) => (
            <button
              key={id}
              type="button"
              className="wm-city"
              data-city={id}
              data-lit={lit?.cities.has(id) ? "" : undefined}
              aria-pressed={pinned === id}
              style={at(CITIES[id]!)}
              onPointerEnter={() => onPoint(id)}
              onPointerLeave={() => onPoint(null)}
              onFocus={() => onPoint(id)}
              onBlur={() => onPoint(null)}
              onClick={() => onChoose(id)}
            >
              <i />
              {nodes.get(id)?.title[locale]}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
