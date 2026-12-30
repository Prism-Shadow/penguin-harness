/** One of the trees beside the map: names, and one number behind each. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Legend, LegendEntry } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";

export interface Pointing {
  /** What the pointer or the keyboard is on; null when it leaves. */
  onPoint(id: string | null): void;
  onChoose(id: string): void;
}

export function LegendTree({
  legend,
  lit,
  share,
  open,
  onOpen,
  onPoint,
  onChoose,
}: Pointing & {
  legend: Legend;
  /** The entries that stand out; null when nothing is chosen. */
  lit: ReadonlySet<string> | null;
  /** The chosen component's part of the tree's number. */
  share: number | undefined;
  open: ReadonlySet<string>;
  onOpen(id: string): void;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.world.legends[legend.id];
  const count = (n: number) => n.toLocaleString(locale);
  const largest = Math.max(...legend.entries.map(({ size }) => size));
  const rows = (entries: readonly LegendEntry[]) =>
    entries.map(({ id, name, size, children }) => {
      const unfolded = open.has(id);
      return (
        <li key={id}>
          <div className="wm-row" data-entry={id} data-lit={lit?.has(id) ? "" : undefined}>
            <button
              type="button"
              className="wm-name"
              onPointerEnter={() => onPoint(id)}
              onPointerLeave={() => onPoint(null)}
              onFocus={() => onPoint(id)}
              onBlur={() => onPoint(null)}
              onClick={() => onChoose(id)}
            >
              <span>{name}</span>
              <i style={{ width: `${(100 * size) / largest}%` }} aria-hidden="true" />
              <b>{count(size)}</b>
            </button>
            {children && (
              <button
                type="button"
                className="wm-fold"
                aria-expanded={unfolded}
                aria-label={S.map.world.inside(name)}
                onClick={() => onOpen(id)}
              >
                <MapIcon name="chevronRight" />
              </button>
            )}
          </div>
          {children && unfolded && <ul>{rows(children)}</ul>}
        </li>
      );
    });
  return (
    <section className="wm-legend" data-legend={legend.id} aria-labelledby={`wm-${legend.id}`}>
      <h3 id={`wm-${legend.id}`}>
        {words.title}
        <span data-share={share === undefined ? undefined : ""}>
          {share === 0 ? (
            S.map.world[legend.entries.some(({ id }) => lit?.has(id)) ? "shared" : "none"]
          ) : (
            <>
              <b>{count(share ?? legend.total)}</b> {words.unit}
            </>
          )}
        </span>
      </h3>
      <ul>{rows(legend.entries)}</ul>
    </section>
  );
}
