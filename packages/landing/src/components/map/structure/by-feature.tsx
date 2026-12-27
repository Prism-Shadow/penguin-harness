/**
 * What each feature is made of and what is written about it: how the code divides among the groups,
 * then a row to a feature with its four sizes as bars on common lines. One row at a time is open to
 * its code, commands, Skills and files, to how it is used, and to its documents.
 */
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { FootprintSummary, MapDocument, Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { features, groups, wiring } from "../../../lib/map/drawn";
import { commandGroups, inContext, missingFor, pathOf, READERS } from "../../../lib/map/footprint";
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

/** The four sizes of a feature, in the order of their columns. */
const SIZES = {
  code: ({ lines }: FootprintSummary) => lines,
  cli: ({ commands }: FootprintSummary) => commands.length,
  skills: ({ skills }: FootprintSummary) => inContext(skills),
  data: ({ data }: FootprintSummary) => data.length,
} as const;
type Size = keyof typeof SIZES;
const sizes = Object.keys(SIZES) as Size[];
/** What a bar of full length stands for: the largest of its column. */
const most = Object.fromEntries(
  sizes.map((size) => [size, Math.max(1, ...prints.map(SIZES[size]))]),
) as Record<Size, number>;
/** Every column but the first, which holds the names of the groups. */
const COLUMNS = 1 + sizes.length + READERS.length;

/** How the code divides: the groups, and last what all features share. */
const shares = [
  ...groups.map((group) => ({
    id: group.id,
    lines: group.features.reduce((sum, { id }) => sum + (printOf(id)?.lines ?? 0), 0),
  })),
  { id: null, lines: world.lines.shared },
];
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
  const words = S.map.structure.byFeature;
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
  const words = S.map.structure.byFeature;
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
  const words = S.map.structure.byFeature;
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
  const way = print.usage[user]?.[locale] ?? S.map.structure.byFeature.cannot;
  return way.split(" → ").map((step, index) => (
    <Fragment key={step}>
      {index > 0 && " "}
      <span className="sf-step">{index > 0 ? `→ ${step}` : step}</span>
    </Fragment>
  ));
}

function Document({ print, reader }: { print: FootprintSummary; reader: Reader }) {
  const words = S.map.structure.byFeature;
  const there = print.documents[reader] > 0;
  return (
    <td role="cell" className="sf-document" data-missing={there ? undefined : ""}>
      <span className="sf-label">
        {reader === "person" && words.documentsShort}
        {words.readers[reader]}
      </span>
      {there ? (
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
function Measure({ size, print }: { size: Size; print: FootprintSummary }) {
  const value = SIZES[size](print);
  return (
    <td
      role="cell"
      className="sf-measure"
      data-size={size}
      data-none={value === 0 ? "" : undefined}
    >
      <div>
        <span>{grouped(value)}</span>
        <span className="sf-label">{S.map.structure.byFeature.label[size]}</span>
        <i style={{ "--share": value / most[size] } as CSSProperties} />
      </div>
    </td>
  );
}

/** All the code as one bar, and under it what each part of the bar is. */
function Shares({ titleOf }: { titleOf(id: string): string }) {
  const words = S.map.structure.byFeature;
  return (
    <div className="sf-shares">
      <h3>{words.shares}</h3>
      <div className="sf-whole" aria-hidden="true">
        {shares.map(({ id, lines }, index) => (
          <i key={id} style={{ ...colourOf(index), flexGrow: lines }} />
        ))}
      </div>
      <dl>
        {shares.map(({ id, lines }, index) => (
          <div key={id} style={colourOf(index)}>
            <dt>{id === null ? words.shared : titleOf(id)}</dt>
            <dd>
              <b>{((100 * lines) / world.lines.all).toFixed(1)}%</b>
              <span>{words.lines(grouped(lines))}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ByFeature({
  nodes,
  locale,
  open,
  onOpen,
}: {
  nodes: NodeIndex;
  locale: SiteLocale;
  /** The feature whose row is open. */
  open: string | null;
  onOpen(feature: string | null): void;
}) {
  const words = S.map.structure.byFeature;
  const root = useRef<HTMLTableElement>(null);
  const titleOf = (id: string) => nodes.get(id)?.title[locale] ?? id;

  // The row that is pressed stays under the pointer when the open one above it closes.
  const pressed = useRef<{ row: HTMLElement; top: number } | null>(null);
  const press = (row: HTMLElement, id: string) => {
    pressed.current = { row, top: row.getBoundingClientRect().top };
    onOpen(id === open ? null : id);
  };
  useLayoutEffect(() => {
    if (pressed.current === null) return;
    const { row, top } = pressed.current;
    pressed.current = null;
    window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: "instant" });
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    const names = [...root.current!.querySelectorAll<HTMLElement>(".sf-feature button")];
    const at = names.indexOf(event.target as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: names.length - 1 }[event.key];
    if (at < 0 || to === undefined) return;
    names[to]?.focus();
    event.preventDefault();
  };

  return (
    <>
      <Shares titleOf={titleOf} />
      {/* The roles are written out: on a phone the rows are drawn as cards. */}
      <table ref={root} className="sf" role="table" aria-label={words.table} onKeyDown={onKeyDown}>
        <colgroup>
          {["group", "feature", ...sizes].map((name) => (
            <col key={name} className={`sf-col-${name}`} />
          ))}
          {READERS.map((reader) => (
            <col key={reader} className="sf-col-reader" />
          ))}
        </colgroup>
        <thead role="rowgroup">
          <tr role="row" className="sf-heads">
            <td role="cell" colSpan={2 + sizes.length} />
            <th role="columnheader" colSpan={READERS.length}>
              {words.documents}
            </th>
          </tr>
          <tr role="row">
            <th role="columnheader" colSpan={2}>
              {words.feature}
            </th>
            {sizes.map((size) => (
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
        {groups.map((group, index) => {
          const opened = group.features.some(({ id }) => id === open);
          return (
            <tbody key={group.id} role="rowgroup" style={colourOf(index)}>
              {group.features.map(({ id }, at) => {
                const print = printOf(id);
                if (!print) return null;
                const isOpen = id === open;
                const detail = `sf-${id.slice(id.lastIndexOf("/") + 1)}`;
                return (
                  <Fragment key={id}>
                    <tr
                      role="row"
                      className="sf-feature"
                      data-row={id}
                      data-open={isOpen ? "" : undefined}
                      onClick={(event) => press(event.currentTarget, id)}
                    >
                      {at === 0 && (
                        <th
                          role="rowheader"
                          className="sf-group"
                          rowSpan={group.features.length + (opened ? 1 : 0)}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {titleOf(group.id)}
                        </th>
                      )}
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
                      {sizes.map((size) => (
                        <Measure key={size} size={size} print={print} />
                      ))}
                      {READERS.map((reader) => (
                        <Document key={reader} print={print} reader={reader} />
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
      </table>
    </>
  );
}
