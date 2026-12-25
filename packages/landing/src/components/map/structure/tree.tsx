/** One tree, as a file listing: names on their branches, a few words behind them, sizes beside. */
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import type { TreeTab } from "../../../lib/map/drawn";
import { grouped, sizeOf } from "../../../lib/map/wiring";
import type { Branch, Lit, Row } from "../../../lib/map/wiring";

export interface TreeProps {
  tab: TreeTab;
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
  locale: SiteLocale;
}

/** The widest bar, and a branch in characters, as structure.css has it. */
const BAR = 72;
const BRANCH = 3.6;

const largest = (entries: readonly Row[]): number =>
  Math.max(
    0,
    ...entries.map(({ size, shared, children }) =>
      Math.max(shared === undefined ? (size ?? 0) : 0, largest(children ?? [])),
    ),
  );

/**
 * How wide the names are with their branches, so that the words behind them stand in line and
 * near. Every fourth name may be longer and moves its own words: one long name would push all.
 */
function namesWidth(entries: readonly Row[]): number {
  const widths: number[] = [];
  const visit = (rows: readonly Row[], level: number) => {
    for (const { name, children, shared } of rows) {
      // What is shared lies in a fold.
      if (shared !== undefined) continue;
      widths.push(level * BRANCH + name.length + (children ? 4 : 0));
      visit(children ?? [], level + 1);
    }
  };
  visit(entries, 1);
  widths.sort((a, b) => a - b);
  return widths[Math.floor(widths.length * 0.75)] ?? 0;
}

export function TreeView(props: TreeProps) {
  const { tab, branch, open, openFirst, onOpen, lit, own, chosen, onChoose, stop, locale } = props;
  const words = S.map.structure;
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
  const list = (entries: readonly Row[], before: readonly boolean[], within = false): ReactNode => (
    <ul>
      {entries.map((entry, index) => {
        const { id, name, note, children, size, count, limit, shared } = entry;
        const base = within || entry.base === true;
        const last = index === entries.length - 1;
        const isOpen = open.has(id);
        const inside = children?.length ?? 0;
        const total = size ?? sizeOf(children ?? []);
        const toggle = () => onOpen(id, !isOpen);
        const about = [
          note?.[locale],
          count !== undefined &&
            (limit === undefined ? words.inside(count) : words.insideOf(count, limit)),
        ].filter(Boolean);
        return (
          <li key={id}>
            <div
              className="st-row"
              data-entry={id}
              data-state={stateOf(id)}
              data-base={base ? "" : undefined}
              data-unserved={unserved.has(id) ? "" : undefined}
            >
              <span className="st-branches">
                {before.map((goesOn, level) => (
                  <i key={level} data-branch={goesOn ? "past" : "none"} />
                ))}
                <i data-branch={last ? "last" : "to"} />
              </span>
              <span className="st-text">
                <span
                  className="st-name"
                  style={{ "--level": before.length + 1 } as CSSProperties}
                  data-shared={shared === undefined ? undefined : ""}
                >
                  <button
                    type="button"
                    data-name=""
                    data-folds={children ? "" : undefined}
                    aria-pressed={shared === undefined ? id === chosen : undefined}
                    aria-expanded={children ? isOpen : undefined}
                    tabIndex={(stop ?? branch.entries[0]!.id) === id ? 0 : -1}
                    onClick={() => (shared === undefined ? onChoose(entry.place ?? id) : toggle())}
                  >
                    {shared === undefined ? name : words.shared(shared)}
                  </button>
                  {children && (!isOpen || !openFirst.has(id)) && (
                    <button
                      type="button"
                      className="st-more"
                      tabIndex={-1}
                      aria-label={
                        isOpen
                          ? words.shut(name || words.base)
                          : words.open(name || words.base, inside)
                      }
                      onClick={toggle}
                    >
                      {/* What is folded has its number beside it, or in the size. */}
                      {isOpen
                        ? "−"
                        : shared === undefined && size === undefined
                          ? `+${inside}`
                          : "+"}
                    </button>
                  )}
                </span>
                {about.length > 0 && <span className="st-note"># {about.join(S.map.comma)}</span>}
                {((base && shared === undefined) || unserved.has(id)) && (
                  <span className="sr-only">{base ? words.base : words.none}</span>
                )}
              </span>
              {total !== undefined && (
                <span className="st-size">
                  {grouped(total)}
                  {size !== undefined && shared === undefined && (
                    <i style={{ width: Math.max(1, Math.round((BAR * size) / most)) }} />
                  )}
                </span>
              )}
            </div>
            {children && isOpen && list(children, [...before, !last], base)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      className="st-tree"
      data-tree={branch.id}
      aria-label={words.tabs[tab]}
      style={{ "--names": `${namesWidth(branch.entries) + 2}ch` } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <div className="st-top">
        <h3>{branch.root}</h3>
        <span>{words.unit[tab]}</span>
      </div>
      {list(branch.entries, [])}
    </section>
  );
}
