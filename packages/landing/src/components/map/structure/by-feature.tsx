/**
 * What each feature is made of, how a person and an Agent use it, and what is written about it: a
 * table with a row to a feature, of which one at a time is open to its code, commands, Skills and
 * files, and to its documents.
 */
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Footprint, MapDocument, Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import type { NodeIndex } from "../../../lib/map/data";
import { features, groups, wiring } from "../../../lib/map/drawn";
import {
  commandGroups,
  inContext,
  missingFor,
  pathOf,
  READERS,
  short,
} from "../../../lib/map/footprint";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { PlaceLink } from "../place-link";
import { BrokenPath, sourceUrl } from "../source-link";
import "./by-feature.css";

const COLUMNS = 10;
const printOf = (id: string): Footprint | undefined => world.footprints[id];
const prints = features.flatMap(({ id }) => printOf(id) ?? []);
const missing = missingFor(prints);
const most = Math.max(1, ...prints.map(({ lines }) => lines));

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

function MadeOf({ print, locale }: { print: Footprint; locale: SiteLocale }) {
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
        note: rest.join(" · "),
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
  print,
  locale,
}: {
  reader: Reader;
  print: Footprint;
  locale: SiteLocale;
}) {
  const words = S.map.structure.byFeature;
  const pages = print.documents[reader];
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
      {pages.length === 0 && <dd className="sf-missing">{words.missing}</dd>}
    </div>
  );
}

/** A way of use; one that leads from place to place goes on to a new line at its arrows only. */
function Usage({
  print,
  user,
  locale,
}: {
  print: Footprint;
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

function Document({ print, reader }: { print: Footprint; reader: Reader }) {
  const words = S.map.structure.byFeature;
  const there = print.documents[reader].length > 0;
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

function Count({ value, label, children }: { value: number; label: string; children?: ReactNode }) {
  return (
    <td role="cell" className="sf-number" data-none={value === 0 ? "" : undefined}>
      {children ?? value}
      <span className="sf-label">{label}</span>
    </td>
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
    // The roles are written out: on a phone the rows are drawn as cards.
    <table ref={root} className="sf" role="table" aria-label={words.table} onKeyDown={onKeyDown}>
      <colgroup>
        {["feature", "code", "cli", "skills", "data", "use", "use"].map((name, index) => (
          <col key={index} className={`sf-col-${name}`} />
        ))}
        <col span={2} className="sf-col-reader" />
        <col className="sf-col-developer" />
      </colgroup>
      <thead role="rowgroup">
        <tr role="row" className="sf-heads">
          <td role="cell" />
          <th role="columnheader" colSpan={4}>
            {words.made}
          </th>
          <th role="columnheader" colSpan={2}>
            {words.use}
          </th>
          <th role="columnheader" colSpan={3}>
            {words.documents}
          </th>
        </tr>
        <tr role="row">
          <th role="columnheader">{words.feature}</th>
          {(["code", "cli", "skills", "data"] as const).map((part) => (
            <th key={part} role="columnheader" className="sf-number">
              {words[part]}
              <small>{words.unit[part]}</small>
            </th>
          ))}
          <th role="columnheader" className="sf-usage">
            {words.users.person}
          </th>
          <th role="columnheader" className="sf-usage">
            {words.users.agent}
          </th>
          {READERS.map((reader) => (
            <th key={reader} role="columnheader" className="sf-document">
              {words.readers[reader]}
              <small>{missing[reader] > 0 && words.missingCount(missing[reader])}</small>
            </th>
          ))}
        </tr>
      </thead>
      {groups.map((group, index) => (
        <tbody
          key={group.id}
          role="rowgroup"
          style={{ "--g": `var(--wt-g${index})` } as CSSProperties}
        >
          <tr role="row" className="sf-group">
            <th role="rowheader" colSpan={COLUMNS}>
              {titleOf(group.id)}
            </th>
          </tr>
          {group.features.map(({ id }) => {
            const print = printOf(id);
            if (!print) return null;
            const isOpen = id === open;
            const characters = inContext(print.skills);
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
                  <th role="rowheader">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={isOpen ? detail : undefined}
                    >
                      <MapIcon name="chevronRight" />
                      {titleOf(id)}
                    </button>
                  </th>
                  <Count value={print.lines} label={words.unit.code}>
                    {grouped(print.lines)}
                    <i style={{ "--share": print.lines / most } as CSSProperties} />
                  </Count>
                  <Count value={print.commands.length} label={words.label.cli} />
                  <Count value={characters} label={words.label.skills}>
                    {short(characters)}
                  </Count>
                  <Count value={print.data.length} label={words.label.data} />
                  <td role="cell" className="sf-usage">
                    <Usage print={print} user="person" locale={locale} />
                  </td>
                  <td
                    role="cell"
                    className="sf-usage"
                    data-none={print.usage.agent === null ? "" : undefined}
                  >
                    <Usage print={print} user="agent" locale={locale} />
                  </td>
                  {READERS.map((reader) => (
                    <Document key={reader} print={print} reader={reader} />
                  ))}
                </tr>
                {isOpen && (
                  <tr role="row" className="sf-detail" id={detail}>
                    <td role="cell" colSpan={COLUMNS}>
                      <div>
                        <MadeOf print={print} locale={locale} />
                        <div>
                          {/* Where the row has no room for them. */}
                          <dl className="sf-documents sf-uses">
                            {(["person", "agent"] as const).map((user) => (
                              <div key={user}>
                                <dt>{words.usedBy[user]}</dt>
                                <dd>
                                  <Usage print={print} user={user} locale={locale} />
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <dl className="sf-documents">
                            {READERS.map((reader) => (
                              <DocumentsFor
                                key={reader}
                                reader={reader}
                                print={print}
                                locale={locale}
                              />
                            ))}
                          </dl>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      ))}
      <tfoot role="rowgroup">
        {(["shared", "all"] as const).map((sum) => (
          <tr key={sum} role="row">
            <th role="rowheader">{words[sum]}</th>
            <td role="cell" className="sf-number">
              {grouped(world.lines[sum])}
              <span className="sf-label">{words.unit.code}</span>
            </td>
            <td role="cell" colSpan={COLUMNS - 2} />
          </tr>
        ))}
      </tfoot>
    </table>
  );
}
