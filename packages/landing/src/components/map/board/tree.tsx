/** One of the trees: names, and one number behind each. */
import { Fragment } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { diskSpace } from "../../../../../docs/map/src/disk-space";
import type { Legend, LegendEntry } from "../../../../../docs/map/src/types";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";

export interface Pointing {
  /** What the pointer or the keyboard is on; null when it leaves. */
  onPoint(id: string | null): void;
  onChoose(id: string): void;
}

/** A long name goes on in the next row after a sign, not within a word. */
const breakable = (name: string) =>
  name.split(/(?<=[/_-])/).map((part, at) => (
    <Fragment key={at}>
      {at > 0 && <wbr />}
      {part}
    </Fragment>
  ));

export function Tree({
  legend,
  lit,
  ends,
  active,
  chosen,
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
  /** What is lit, and whether it is held. */
  active: string | null;
  chosen: string | null;
  /** The chosen module's part of the tree's number. */
  share: number | undefined;
  open: ReadonlySet<string>;
  onOpen(id: string): void;
}) {
  const { locale } = useSiteLocale();
  const words = S.map.board;
  const { title, of, unit } = words.trees[legend.id];
  const count = legend.id === "data" ? diskSpace : (n: number) => n.toLocaleString(locale);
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
            className="bd-row"
            data-entry={id}
            data-lit={lit?.has(id) ? "" : undefined}
            data-end={ends?.has(id) ? "" : undefined}
          >
            {children && (
              <button
                type="button"
                className="bd-fold"
                aria-expanded={unfolded}
                aria-label={words.inside(name)}
                onClick={() => onOpen(id)}
              >
                <MapIcon name="chevronRight" />
              </button>
            )}
            <button
              type="button"
              className="bd-entry"
              aria-pressed={chosen === id}
              aria-describedby={active === id ? "bd-used" : undefined}
              onPointerEnter={() => onPoint(id)}
              onPointerLeave={() => onPoint(null)}
              onFocus={() => onPoint(id)}
              onBlur={() => onPoint(null)}
              onClick={() => onChoose(id)}
            >
              {size > 0 && <i style={{ width: `${(100 * size) / largest}%` }} aria-hidden="true" />}
              <span>{breakable(name)}</span>
              <b>{count(size)}</b>
            </button>
          </div>
          {children && unfolded && <ul>{rows(children)}</ul>}
        </li>
      );
    });
  return (
    <section
      className="bd-tree"
      data-tree={legend.id}
      data-folds={folds ? "" : undefined}
      aria-labelledby={`bd-tree-${legend.id}`}
    >
      <h3 id={`bd-tree-${legend.id}`}>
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
      <ul className="bd-list">{rows(legend.entries)}</ul>
    </section>
  );
}
