/**
 * What the features are made of. All the code is one bar, and under it a row to a group, which is
 * also the bar's key: its sums, and in how many of its features something is written. A group
 * unfolds to its features, a feature to its code, commands, Skills and files, to how it is used,
 * and to its documents.
 */
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { FootprintSummary, MapDocument, Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { features, groups, wiring } from "../../../lib/map/drawn";
import { commandGroups, missingFor, pathOf, READERS, sizesOf } from "../../../lib/map/footprint";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { PlaceLink } from "../place-link";
import { BrokenPath, sourceUrl } from "../source-link";
import { useMapState } from "../state";
import "./by-feature.css";

const printOf = (id: string): FootprintSummary | undefined => world.footprints[id];
const prints = features.flatMap(({ id }) => printOf(id) ?? []);
const missing = missingFor(prints);

/** The groups with what is summed over their features. */
const sums = groups.map(({ id, features: own }) => {
  const inside = own.flatMap((feature) => printOf(feature.id) ?? []);
  const without = missingFor(inside);
  return { id, features: own, count: inside.length, sizes: sizesOf(inside), without };
});

/** The four sizes, in the order of their columns. */
const SIZES = ["code", "cli", "skills", "data"] as const;
type Size = (typeof SIZES)[number];
/** What a bar of full length stands for: the largest row of its column. */
const most = Object.fromEntries(
  SIZES.map((size) => [size, Math.max(1, ...sums.map((group) => group.sizes[size]))]),
) as Record<Size, number>;
most.code = Math.max(most.code, world.lines.shared);
const COLUMNS = 1 + SIZES.length + READERS.length;

/** How the code divides: the groups, and last what all features share. */
const shares = [...sums.map(({ sizes }) => sizes.code), world.lines.shared];
const colourOf = (index: number) =>
  ({ "--g": index < groups.length ? `var(--wt-g${index})` : "var(--st-bar)" }) as CSSProperties;

/** A line of the tree: a name, a few words behind it, and a size. */
interface Leaf {
  key: string;
  name: ReactNode;
  note?: string;
  size?: string;
}

/** So many lines of a list are shown first; one or two more are not worth a fold. */
const FIRST = 4;

function useFold<T>(items: readonly T[]) {
  const [open, setOpen] = useState(false);
  const folds = items.length > FIRST + 2;
  const button = folds && (
    <button
      type="button"
      className="map-more sf-fold"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      {open ? S.map.panel.less : S.map.panel.more(items.length - FIRST)}
    </button>
  );
  return { shown: folds && !open ? items.slice(0, FIRST) : items, button };
}

/** One of the four things a feature is made of, with its lines on their branches. */
function Branch({
  title,
  leaves,
  last,
}: {
  title: string;
  leaves: readonly Leaf[];
  last: boolean;
}) {
  const words = S.map.lists.byFeature;
  const { shown, button } = useFold(leaves);
  const line = (key: string, end: boolean, content: ReactNode) => (
    <li key={key} className="st-row">
      <span className="st-branches">
        <i data-branch={last ? "none" : "past"} />
        <i data-branch={end ? "last" : "to"} />
      </span>
      {content}
    </li>
  );
  return (
    <li>
      <div className="st-row">
        <span className="st-branches">
          <i data-branch={last ? "last" : "to"} />
        </span>
        <span className="sf-branch">
          {title}
          {leaves.length === 0 && <span className="st-note">{words.nothing}</span>}
        </span>
      </div>
      {leaves.length > 0 && (
        <ul>
          {shown.map(({ key, name, note, size }, index) =>
            line(
              key,
              !button && index === shown.length - 1,
              <>
                <span className="sf-leaf">
                  <span className="sf-name">{name}</span>
                  {note && <span className="st-note">{note}</span>}
                </span>
                {size && <span className="sf-size">{size}</span>}
              </>,
            ),
          )}
          {button && line("fold", true, button)}
        </ul>
      )}
    </li>
  );
}

function MadeOf({ print, locale }: { print: FootprintSummary; locale: SiteLocale }) {
  const words = S.map.lists.byFeature;
  const branches: { title: string; leaves: Leaf[] }[] = [
    {
      title: words.code,
      leaves: print.code.map(({ path, lines }) => ({
        key: path,
        name: (
          <a href={sourceUrl(path)} target="_blank" rel="noreferrer">
            <BrokenPath path={path} />
          </a>
        ),
        size: words.lines(grouped(lines)),
      })),
    },
    {
      title: words.cli,
      leaves: commandGroups(print.commands).map(({ name, rest }) => ({
        key: name,
        name: `penguin ${name}`,
        note: rest.join(", "),
      })),
    },
    {
      title: words.skills,
      leaves: print.skills.map(({ id, name, always, used, further }) => ({
        key: id,
        name: (
          <PlaceLink id={id} still>
            {name}
          </PlaceLink>
        ),
        note: words.skill(grouped(always), grouped(used), further > 0 ? grouped(further) : null),
      })),
    },
    {
      title: words.data,
      leaves: print.data.map((id) => ({
        key: id,
        name: (
          <PlaceLink id={id} still>
            <BrokenPath path={pathOf(id, wiring)} />
          </PlaceLink>
        ),
        note: wiring.entries.get(id)?.note?.[locale],
      })),
    },
  ];
  return (
    <ul className="sf-tree" aria-label={words.made}>
      {branches.map((branch, index) => (
        <Branch key={branch.title} {...branch} last={index === branches.length - 1} />
      ))}
    </ul>
  );
}

function DocumentLink({ page, locale }: { page: MapDocument; locale: SiteLocale }) {
  const href = page.href[locale];
  const away = !href.startsWith("/");
  return (
    <a
      href={away ? href : siteHref(href)}
      {...(away ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      {page.title[locale]}
    </a>
  );
}

function DocumentsFor({
  reader,
  id,
  print,
  locale,
}: {
  reader: Reader;
  id: string;
  print: FootprintSummary;
  locale: SiteLocale;
}) {
  const words = S.map.lists.byFeature;
  const pages = useMapState().documents?.[id]?.[reader] ?? [];
  // A Skill that has its own line in the tree is named here without its size.
  const inTree = (page: MapDocument) =>
    reader === "agent" && print.skills.some(({ name }) => name === page.title.en);
  const skills = pages.filter(inTree);
  const { shown, button } = useFold(pages.filter((page) => !inTree(page)));
  return (
    <div>
      <dt>{words.documentsFor[reader]}</dt>
      {skills.length > 0 && (
        <dd className="sf-names">
          <small>{words.skills}</small>
          {skills.map((page) => (
            <Fragment key={page.href.en}>
              {" "}
              <DocumentLink page={page} locale={locale} />
            </Fragment>
          ))}
        </dd>
      )}
      {shown.map((page) => (
        <dd key={page.href.en}>
          <DocumentLink page={page} locale={locale} />{" "}
          <small>{words.characters(grouped(page.size))}</small>
        </dd>
      ))}
      {button && <dd>{button}</dd>}
      {print.documents[reader] === 0 && <dd className="sf-missing">{words.missing}</dd>}
    </div>
  );
}

/** A way of use; one that leads from place to place goes on to a new line at its arrows only. */
function Usage({
  print,
  user,
  locale,
}: {
  print: FootprintSummary;
  user: "person" | "agent";
  locale: SiteLocale;
}) {
  // `null` is what an Agent cannot do.
  const way = print.usage[user]?.[locale] ?? S.map.lists.byFeature.cannot;
  return way.split(" → ").map((step, index) => (
    <Fragment key={step}>
      {index > 0 && " "}
      <span className="sf-step">{index > 0 ? `→ ${step}` : step}</span>
    </Fragment>
  ));
}

/** Whether a feature has something written for a reader; for a group, how many of them have. */
function Document({ reader, there, of }: { reader: Reader; there: number; of?: number }) {
  const words = S.map.lists.byFeature;
  return (
    <td role="cell" className="sf-document" data-missing={there === 0 ? "" : undefined}>
      <span className="sf-label">
        {reader === "person" && words.documentsShort}
        {words.readers[reader]}
      </span>
      {of !== undefined ? (
        words.written(there, of)
      ) : there > 0 ? (
        <>
          <MapIcon name="check" />
          <span className="sr-only">{words.there}</span>
        </>
      ) : (
        words.missing
      )}
    </td>
  );
}

/** A size as a number and a bar: the numbers end, and the bars begin, on one line each. */
function Measure({ size, value }: { size: Size; value: number }) {
  return (
    <td
      role="cell"
      className="sf-measure"
      data-size={size}
      data-none={value === 0 ? "" : undefined}
    >
      <div>
        <span>{grouped(value)}</span>
        <span className="sf-label">{S.map.lists.byFeature.label[size]}</span>
        <i style={{ "--share": value / most[size] } as CSSProperties} />
      </div>
    </td>
  );
}

const share = (lines: number) => `${((100 * lines) / world.lines.all).toFixed(1)}%`;

export function ByFeature({
  nodes,
  locale,
  open,
  onOpen,
  opened,
  onGroup,
}: {
  nodes: NodeIndex;
  locale: SiteLocale;
  /** The feature whose row is open; its group is open with it. */
  open: string | null;
  onOpen(feature: string | null): void;
  /** The groups that are open, among other things. */
  opened: ReadonlySet<string>;
  onGroup(id: string, open: boolean): void;
}) {
  const words = S.map.lists.byFeature;
  const root = useRef<HTMLTableElement>(null);
  const titleOf = (id: string) => nodes.get(id)?.title[locale] ?? id;

  // The row that is pressed stays under the pointer when the open one above it closes.
  const pressed = useRef<{ row: HTMLElement; top: number } | null>(null);
  const press = (row: HTMLElement, id: string, group: string) => {
    pressed.current = { row, top: row.getBoundingClientRect().top };
    onGroup(group, true);
    onOpen(id === open ? null : id);
  };
  useLayoutEffect(() => {
    if (pressed.current === null) return;
    const { row, top } = pressed.current;
    pressed.current = null;
    window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: "instant" });
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    const names = [...root.current!.querySelectorAll<HTMLElement>("th button")];
    const at = names.indexOf(event.target as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: names.length - 1 }[event.key];
    if (at < 0 || to === undefined) return;
    names[to]?.focus();
    event.preventDefault();
  };

  return (
    <>
      <div className="sf-whole" aria-hidden="true">
        {shares.map((lines, index) => (
          <i key={index} style={{ ...colourOf(index), flexGrow: lines }} />
        ))}
      </div>
      {/* The roles are written out: on a phone the rows are drawn as cards. */}
      <table ref={root} className="sf" role="table" aria-label={words.table} onKeyDown={onKeyDown}>
        <colgroup>
          {["title", ...SIZES].map((name) => (
            <col key={name} className={`sf-col-${name}`} />
          ))}
          {READERS.map((reader) => (
            <col key={reader} className="sf-col-reader" />
          ))}
        </colgroup>
        <thead role="rowgroup">
          <tr role="row" className="sf-heads">
            <td role="cell" colSpan={1 + SIZES.length} />
            <th role="columnheader" colSpan={READERS.length}>
              {words.documents}
            </th>
          </tr>
          <tr role="row">
            <th role="columnheader">{words.feature}</th>
            {SIZES.map((size) => (
              <th key={size} role="columnheader" className="sf-measure" data-size={size}>
                <div>
                  <span>
                    {words[size]} <small>{words.unit[size]}</small>
                  </span>
                </div>
              </th>
            ))}
            {READERS.map((reader) => (
              <th key={reader} role="columnheader" className="sf-document">
                {words.readers[reader]}
                <small>{words.written(prints.length - missing[reader], prints.length)}</small>
              </th>
            ))}
          </tr>
        </thead>
        {sums.map((group, index) => {
          const holds = group.features.some(({ id }) => id === open);
          const unfolded = holds || opened.has(group.id);
          const toggle = () => {
            onGroup(group.id, !unfolded);
            if (holds) onOpen(null);
          };
          return (
            <tbody key={group.id} role="rowgroup">
              <tr role="row" className="sf-group" data-group={group.id} onClick={toggle}>
                <th role="rowheader" className="sf-title">
                  <button type="button" aria-expanded={unfolded}>
                    <MapIcon name="chevronRight" />
                    <i style={colourOf(index)} />
                    {titleOf(group.id)}
                  </button>
                  <small>{share(group.sizes.code)}</small>
                </th>
                {SIZES.map((size) => (
                  <Measure key={size} size={size} value={group.sizes[size]} />
                ))}
                {READERS.map((reader) => (
                  <Document
                    key={reader}
                    reader={reader}
                    there={group.count - group.without[reader]}
                    of={group.count}
                  />
                ))}
              </tr>
              {unfolded &&
                group.features.map(({ id }) => {
                  const print = printOf(id);
                  if (!print) return null;
                  const isOpen = id === open;
                  const detail = `sf-${id.slice(id.lastIndexOf("/") + 1)}`;
                  const sizes = sizesOf([print]);
                  return (
                    <Fragment key={id}>
                      <tr
                        role="row"
                        className="sf-feature"
                        data-row={id}
                        data-open={isOpen ? "" : undefined}
                        onClick={(event) => press(event.currentTarget, id, group.id)}
                      >
                        <th role="rowheader" className="sf-title">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? detail : undefined}
                          >
                            <MapIcon name="chevronRight" />
                            {titleOf(id)}
                          </button>
                        </th>
                        {SIZES.map((size) => (
                          <Measure key={size} size={size} value={sizes[size]} />
                        ))}
                        {READERS.map((reader) => (
                          <Document key={reader} reader={reader} there={print.documents[reader]} />
                        ))}
                      </tr>
                      {isOpen && (
                        <tr role="row" className="sf-detail" id={detail}>
                          <td role="cell" colSpan={COLUMNS}>
                            <div>
                              <MadeOf print={print} locale={locale} />
                              <dl className="sf-documents">
                                {(["person", "agent"] as const).map((user) => (
                                  <div key={user}>
                                    <dt>{words.usedBy[user]}</dt>
                                    <dd>
                                      <Usage print={print} user={user} locale={locale} />
                                    </dd>
                                  </div>
                                ))}
                                {READERS.map((reader) => (
                                  <DocumentsFor
                                    key={reader}
                                    reader={reader}
                                    id={id}
                                    print={print}
                                    locale={locale}
                                  />
                                ))}
                              </dl>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
            </tbody>
          );
        })}
        <tbody role="rowgroup">
          <tr role="row" className="sf-group" data-group="shared">
            <th role="rowheader" className="sf-title">
              <span>
                <i style={colourOf(groups.length)} />
                {words.shared}
              </span>
              <small>{share(world.lines.shared)}</small>
            </th>
            <Measure size="code" value={world.lines.shared} />
            <td role="cell" colSpan={COLUMNS - 2} />
          </tr>
        </tbody>
      </table>
    </>
  );
}
