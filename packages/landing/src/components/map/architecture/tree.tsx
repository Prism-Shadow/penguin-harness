/** One of the trees below the diagram: names, and one number behind each. */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Legend, LegendEntry } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";

export interface Pointing {
  /** What the pointer or the keyboard is on; null when it leaves. */
  onPoint(id: string | null): void;
  onChoose(id: string): void;
}

export function Tree({
  legend,
  lit,
  ends,
  share,
  open,
  onOpen,
  onPoint,
  onChoose,
}: Pointing & {
  legend: Legend;
  /** The entries that stand out; null when nothing is chosen. */
  lit: ReadonlySet<string> | null;
  /** Those a line leads to. */
  ends: ReadonlySet<string> | null;
  /** The chosen module's part of the tree's number. */
  share: number | undefined;
  open: ReadonlySet<string>;
  onOpen(id: string): void;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.architecture;
  const { title, of, unit } = words.trees[legend.id];
  const count = (n: number) => n.toLocaleString(locale);
  const largest = Math.max(1, ...legend.entries.map(({ size }) => size));
  const folds = legend.entries.some(({ children }) => children);
  /** In place of a share of nothing. */
  const nothing = !legend.entries.some(({ id }) => lit?.has(id))
    ? words.none
    : legend.id === "data"
      ? words.later
      : words.shared;
  const rows = (entries: readonly LegendEntry[]) =>
    entries.map(({ id, name, size, children }) => {
      const unfolded = open.has(id);
      return (
        <li key={id}>
          <div
            className="ar-row"
            data-entry={id}
            data-lit={lit?.has(id) ? "" : undefined}
            data-end={ends?.has(id) ? "" : undefined}
          >
            {children && (
              <button
                type="button"
                className="ar-fold"
                aria-expanded={unfolded}
                aria-label={words.inside(name)}
                onClick={() => onOpen(id)}
              >
                <MapIcon name="chevronRight" />
              </button>
            )}
            <button
              type="button"
              className="ar-entry"
              onPointerEnter={() => onPoint(id)}
              onPointerLeave={() => onPoint(null)}
              onFocus={() => onPoint(id)}
              onBlur={() => onPoint(null)}
              onClick={() => onChoose(id)}
            >
              {size > 0 && <i style={{ width: `${(100 * size) / largest}%` }} aria-hidden="true" />}
              <span>{name}</span>
              <b>{count(size)}</b>
            </button>
          </div>
          {children && unfolded && <ul>{rows(children)}</ul>}
        </li>
      );
    });
  return (
    <section
      className="ar-tree"
      data-tree={legend.id}
      data-folds={folds ? "" : undefined}
      aria-labelledby={`ar-tree-${legend.id}`}
    >
      <h3 id={`ar-tree-${legend.id}`}>
        {title}
        <span data-share={share ? "" : undefined}>
          {share === 0 ? (
            nothing
          ) : (
            <>
              {share === undefined && of} <b>{count(share ?? legend.total)}</b>
              {share !== undefined && ` / ${count(legend.total)}`} {unit}
            </>
          )}
        </span>
      </h3>
      <ul className="ar-list">{rows(legend.entries)}</ul>
    </section>
  );
}
