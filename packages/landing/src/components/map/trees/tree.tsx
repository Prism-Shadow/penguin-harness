/** One tree, as a file listing: names on their branches, a few words behind them, sizes beside. */
import type { KeyboardEvent, ReactNode } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import { grouped } from "../../../lib/map/wiring";
import type { Branch, Lit, Row } from "../../../lib/map/wiring";

export interface TreeProps {
  branch: Branch;
  open: ReadonlySet<string>;
  /** What stands open from the start: it says nothing about closing. */
  openFirst: ReadonlySet<string>;
  onOpen(id: string, open: boolean): void;
  lit: Lit | null;
  /** The entry that is pointed at or chosen itself. */
  own: string | null;
  /** The chosen one, or the one that holds it. */
  chosen: string | null;
  onChoose(id: string): void;
  /** The entry the Tab key stops at; the arrow keys go on from there. */
  stop: string | null;
  marks: ReadonlyMap<string, string> | null;
  locale: SiteLocale;
}

const BAR = 44;

const largest = (entries: readonly Row[]): number =>
  Math.max(0, ...entries.map((entry) => Math.max(entry.size ?? 0, largest(entry.children ?? []))));

function Size({ value, most }: { value: number; most: number }) {
  return (
    <span className="wt-size">
      {grouped(value)}
      <i data-end="" style={{ width: Math.max(1, Math.round((BAR * value) / most)) }} />
    </span>
  );
}

export function TreeView(props: TreeProps) {
  const { branch, open, openFirst, onOpen, lit, own, chosen, onChoose, stop, marks, locale } =
    props;
  const words = S.map.trees;
  const unserved = new Set(branch.unserved);
  const most = largest(branch.entries);
  const stateOf = (id: string) =>
    lit === null
      ? undefined
      : id === own
        ? "on"
        : lit.entries.has(id)
          ? "near"
          : lit.path.has(id)
            ? "path"
            : "away";

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const name = (event.target as HTMLElement).closest<HTMLElement>("[data-name]");
    if (!name) return;
    const names = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-name]")];
    const at = names.indexOf(name);
    const id = name.closest<HTMLElement>("[data-entry]")!.dataset.entry!;
    const folds = name.dataset.folds !== undefined;
    const go = (to: HTMLElement | undefined) => to?.focus();
    if (event.key === "ArrowDown") go(names[at + 1]);
    else if (event.key === "ArrowUp") go(names[at - 1]);
    else if (event.key === "Home") go(names[0]);
    else if (event.key === "End") go(names[names.length - 1]);
    else if (event.key === "ArrowRight" && folds && !open.has(id)) onOpen(id, true);
    else if (event.key === "ArrowRight" && folds) go(names[at + 1]);
    else if (event.key === "ArrowLeft" && folds && open.has(id)) onOpen(id, false);
    else if (event.key === "ArrowLeft")
      go(
        name
          .closest("li")!
          .parentElement!.closest("li")
          ?.querySelector<HTMLElement>("[data-name]") ?? undefined,
      );
    else return;
    event.preventDefault();
  };

  // What lies in a folder that every feature uses is used by every feature too.
  const list = (entries: readonly Row[], before: readonly boolean[], shared = false): ReactNode => (
    <ul>
      {entries.map((entry, index) => {
        const { id, name, note, children, size, count, limit, fold } = entry;
        const base = shared || entry.base === true;
        const last = index === entries.length - 1;
        const isOpen = open.has(id);
        const mark = marks?.get(id);
        const inside = children?.length ?? 0;
        const toggle = () => onOpen(id, !isOpen);
        return (
          <li key={id}>
            <div
              className="wt-row"
              data-entry={id}
              data-state={stateOf(id)}
              data-base={base ? "" : undefined}
              data-unserved={unserved.has(id) ? "" : undefined}
            >
              <span className="wt-text">
                {before.map((goesOn, level) => (
                  <i key={level} data-branch={goesOn ? "past" : "none"} />
                ))}
                <i data-branch={last ? "last" : "to"} />
                <button
                  type="button"
                  data-name=""
                  data-end=""
                  data-folds={children ? "" : undefined}
                  className={children && fold === undefined ? "wt-folder" : undefined}
                  aria-pressed={fold === undefined ? id === chosen : undefined}
                  aria-expanded={children ? isOpen : undefined}
                  tabIndex={(stop ?? branch.entries[0]!.id) === id ? 0 : -1}
                  onClick={() => (fold === undefined ? onChoose(entry.place ?? id) : toggle())}
                >
                  {name}
                </button>
                {mark !== undefined && (
                  <span className="map-mark" data-end="">
                    {mark}
                  </span>
                )}
                {count !== undefined && (
                  <span className="wt-count" data-end="">
                    {limit === undefined ? count : words.ofLimit(count, limit)}
                  </span>
                )}
                {children && (!isOpen || !openFirst.has(id)) && (
                  <button
                    type="button"
                    className="wt-more"
                    data-end=""
                    tabIndex={-1}
                    title={
                      fold === undefined ? undefined : children.map((one) => one.name).join("  ")
                    }
                    aria-label={isOpen ? words.shut(name) : words.open(name, inside)}
                    onClick={toggle}
                  >
                    {fold !== undefined
                      ? words.rest(fold)
                      : isOpen
                        ? "−"
                        : // The number of what is folded stands beside it, or in the size.
                          size === undefined
                          ? `+${inside}`
                          : "+"}
                  </button>
                )}
                {note && (
                  <span className="wt-note" data-end="">
                    # {note[locale]}
                  </span>
                )}
                {(base || unserved.has(id)) && (
                  <span className="sr-only">{base ? words.base : words.unserved}</span>
                )}
              </span>
              {size !== undefined && <Size value={size} most={most} />}
            </div>
            {children && isOpen && list(children, [...before, !last], base)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      className="wt-tree"
      data-tree={branch.id}
      aria-label={words.names[branch.id]}
      onKeyDown={onKeyDown}
    >
      <div className="wt-row wt-head">
        <span className="wt-text">
          <h3>{branch.root}</h3>
          <span className="wt-count" title={branch.limit === undefined ? undefined : words.limit}>
            {branch.limit === undefined
              ? words.count(branch.count)
              : words.ofLimit(branch.count, branch.limit)}
          </span>
          {branch.unserved.length > 0 && (
            <button type="button" className="wt-unserved" data-list={branch.id}>
              {words.unservedCount(branch.unserved.length)}
            </button>
          )}
        </span>
        {most > 0 && <span className="wt-size">{words.unit[branch.id]}</span>}
      </div>
      {list(branch.entries, [])}
    </section>
  );
}
