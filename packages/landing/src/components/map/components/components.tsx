/**
 * The components, a row to each: how much code it is, how many commands and entries of the data
 * folder, and the three guides written for it, for a person, for a coding agent that changes it
 * and for an Agent that uses it, each with how much there is to read. A row unfolds to the code,
 * commands, Skills and files themselves, how it is used, and what else is written.
 */
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type {
  FootprintSummary,
  Guide,
  MapDocument,
  Reader,
} from "../../../../../docs/map/src/types";
import { COMPONENTS, readAddress, siteHref, writeAddress } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { features, groups, wiring } from "../../../lib/map/drawn";
import { commandGroups, pathOf } from "../../../lib/map/footprint";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { useArrival } from "../arrival";
import { MapIcon } from "../map-icon";
import { PlaceLink } from "../place-link";
import { BrokenPath, sourceUrl } from "../source-link";
import { useMapState } from "../state";
import "../figure.css";
import "./components.css";

const IDS = "capabilities/";
const READERS: readonly Reader[] = ["person", "developer", "agent"];
const COUNTS = ["cli", "data"] as const;
const COLUMNS = 2 + COUNTS.length + READERS.length;

const printOf = (id: string): FootprintSummary | undefined => world.footprints[id];
/** What a bar of full length stands for. */
const mostLines = Math.max(...features.map(({ id }) => printOf(id)?.lines ?? 0));
/** How the code divides: the groups, and last what all components share. */
const shares = [
  ...groups.map((group) =>
    group.features.reduce((sum, { id }) => sum + (printOf(id)?.lines ?? 0), 0),
  ),
  world.lines.shared,
];
const colourOf = (index: number) =>
  ({ "--g": index < groups.length ? `var(--wt-g${index})` : "var(--st-bar)" }) as CSSProperties;
const share = (lines: number) => `${((100 * lines) / world.lines.all).toFixed(1)}%`;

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
  const words = S.map.components;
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
  const words = S.map.components;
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
  const way = print.usage[user]?.[locale] ?? S.map.components.cannot;
  return way.split(" → ").map((step, index) => (
    <Fragment key={step}>
      {index > 0 && " "}
      <span className="sf-step">{index > 0 ? `→ ${step}` : step}</span>
    </Fragment>
  ));
}

/** What else is written for a reader, beside the guide in its column. */
function MoreFor({ reader, id, locale }: { reader: Reader; id: string; locale: SiteLocale }) {
  const pages = useMapState().documents?.[id]?.[reader] ?? [];
  const { shown, button } = useFold(pages);
  if (pages.length === 0) return null;
  return (
    <div>
      <dt>{S.map.components.moreFor[reader]}</dt>
      {shown.map((page) => (
        <dd key={page.href.en}>
          <DocumentLink page={page} locale={locale} />
        </dd>
      ))}
      {button && <dd>{button}</dd>}
    </div>
  );
}

/** The guide of a reader, as a link that says how much there is to read. */
function GuideCell({
  reader,
  guide,
  title,
  locale,
}: {
  reader: Reader;
  guide: Guide;
  title: string;
  locale: SiteLocale;
}) {
  const words = S.map.components;
  const size = grouped(guide.size[locale]);
  const name = `${words.guideOf(title, words.readers[reader])}, ${size} ${words.unit[reader]}`;
  const id = guide.href.en.replace(/^\/map\/|\/$/g, "");
  return (
    <td role="cell" className="sf-guide" data-reader={reader}>
      <span className="sf-label">{words.readers[reader]}</span>
      {reader === "person" ? (
        <PlaceLink id={id} still label={name}>
          {size}
        </PlaceLink>
      ) : (
        <a href={guide.href[locale]} target="_blank" rel="noreferrer" aria-label={name}>
          {size}
        </a>
      )}{" "}
      <span className="sf-label">{words.unit[reader]}</span>
    </td>
  );
}

function Row({
  id,
  open,
  onPress,
}: {
  id: string;
  open: boolean;
  onPress(row: HTMLElement, id: string): void;
}) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.components;
  const node = nodes.get(id);
  const print = printOf(id);
  if (!node || !print) return null;
  const title = node.title[locale];
  const detail = `sf-${id.slice(IDS.length)}`;
  const counts = { cli: print.commands.length, data: print.data.length };
  return (
    <>
      <tr
        role="row"
        className="sf-feature"
        data-row={id}
        data-open={open ? "" : undefined}
        onClick={(event) => {
          if (!(event.target as Element).closest("a")) onPress(event.currentTarget, id);
        }}
      >
        <th role="rowheader" className="sf-title">
          <button type="button" aria-expanded={open} aria-controls={open ? detail : undefined}>
            <MapIcon name="chevronRight" />
            {title}
          </button>
          <small>{node.line[locale]}</small>
        </th>
        <td role="cell" className="sf-code" data-none={print.lines > 0 ? undefined : ""}>
          {print.lines > 0 ? (
            <div>
              <span>{grouped(print.lines)}</span>{" "}
              <span className="sf-label">{words.unit.code}</span>
              <i style={{ "--share": print.lines / mostLines } as CSSProperties} />
            </div>
          ) : (
            <div>
              <small>{words.counted}</small>
            </div>
          )}
        </td>
        {COUNTS.map((name) => (
          <td key={name} role="cell" className="sf-count" data-none={counts[name] ? undefined : ""}>
            <span className="sf-wide">{counts[name]}</span>
            <span className="sf-label">{words.count[name](counts[name])}</span>
          </td>
        ))}
        {READERS.map((reader) => (
          <GuideCell
            key={reader}
            reader={reader}
            guide={print.guides[reader]}
            title={title}
            locale={locale}
          />
        ))}
      </tr>
      {open && (
        <tr role="row" className="sf-detail" id={detail}>
          <td role="cell" colSpan={COLUMNS}>
            <div>
              {print.goal && (
                <p className="sf-goal">
                  <b>{words.goal}</b>
                  {print.goal[locale]}
                </p>
              )}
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
                {(["person", "developer", "agent"] as const).map((reader) => (
                  <MoreFor key={reader} reader={reader} id={id} locale={locale} />
                ))}
              </dl>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export function Components() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const location = useLocation();
  const navigate = useNavigate();
  const words = S.map.components;
  const root = useRef<HTMLDivElement>(null);
  const { tree, mark } = useMemo(
    () => readAddress(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const asked = tree === COMPONENTS;
  const own = useArrival(root, asked, "[data-open]");
  // What is read about beside the table leaves the open row as it was.
  const [last, setLast] = useState<string | null>(null);
  const open = asked ? mark && IDS + mark : last;
  if (open !== last) setLast(open);

  // The row that is pressed stays under the pointer when the open one above it closes.
  const pressed = useRef<{ row: HTMLElement; top: number } | null>(null);
  const press = (row: HTMLElement, id: string) => {
    pressed.current = { row, top: row.getBoundingClientRect().top };
    const to = writeAddress({ tree: COMPONENTS, mark: id === open ? null : id.slice(IDS.length) });
    own.current = to;
    void navigate(to);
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
    <div ref={root} id="components" className="st">
      <div className="sf-whole" aria-hidden="true">
        {shares.map((lines, index) => (
          <i key={index} style={{ ...colourOf(index), flexGrow: lines }} />
        ))}
      </div>
      {/* The roles are written out: on a phone the rows are drawn as cards. */}
      <table className="sf" role="table" aria-label={words.table} onKeyDown={onKeyDown}>
        <colgroup>
          {["title", "code", ...COUNTS, ...READERS].map((name) => (
            <col key={name} className={`sf-col-${name}`} />
          ))}
        </colgroup>
        <thead role="rowgroup">
          <tr role="row" className="sf-heads">
            <td role="cell" colSpan={COLUMNS - READERS.length} />
            <th role="columnheader" colSpan={READERS.length}>
              {words.guides}
            </th>
          </tr>
          <tr role="row">
            <th role="columnheader">{words.component}</th>
            <th role="columnheader" className="sf-code">
              <div>
                <span>
                  {words.code} <small>{words.unit.code}</small>
                </span>
              </div>
            </th>
            {COUNTS.map((name) => (
              <th key={name} role="columnheader" className="sf-count">
                {words[name]} <small>{words.unit[name]}</small>
              </th>
            ))}
            {READERS.map((reader) => (
              <th key={reader} role="columnheader" className="sf-guide" data-reader={reader}>
                {words.readers[reader]} <small>{words.unit[reader]}</small>
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group, index) => (
          <tbody key={group.id} role="rowgroup">
            <tr role="row" className="sf-group" data-group={group.id}>
              <th role="rowheader" colSpan={COLUMNS}>
                <i style={colourOf(index)} />
                {nodes.get(group.id)?.title[locale]}
                <small>{share(shares[index]!)}</small>
              </th>
            </tr>
            {group.features.map(({ id }) => (
              <Row key={id} id={id} open={id === open} onPress={press} />
            ))}
          </tbody>
        ))}
        <tbody role="rowgroup">
          <tr role="row" className="sf-group" data-group="shared">
            <th role="rowheader">
              <i style={colourOf(groups.length)} />
              {words.shared}
              <small>{share(world.lines.shared)}</small>
            </th>
            <td role="cell" className="sf-code">
              <div>
                <span>{grouped(world.lines.shared)}</span>
              </div>
            </td>
            <td role="cell" colSpan={COLUMNS - 2} />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
