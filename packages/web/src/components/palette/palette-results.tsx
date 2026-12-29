/**
 * The palette's results: the meta row, the list and the foot. Each source is a hook run in their
 * render, so an arriving answer draws the panel once. All of them run for as long as the panel is
 * open: a tab switch only changes which are asked, and those left out keep the answer they had.
 */
import { memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HistoryIcon } from "kubai-icons-react/line";
import { LineIcon } from "../ui/group-list";
import { S } from "../../lib/strings";
import { modHeld } from "../../lib/shortcuts/mod-held";
import { arrangeSections, listedOf, type SourceRows } from "../../lib/palette/palette-arrange";
import { closePalette, paletteState } from "../../lib/palette/palette-store";
import { layOut, rowHeight, rowsIn, type PaletteEntry } from "../../lib/palette/palette-view";
import { forgetQuery, readRecentQueries, rememberQuery } from "../../lib/palette/recent-queries";
import type {
  PaletteItem,
  PaletteQuery,
  PaletteSource,
  PaletteSourceResult,
  PaletteTab,
} from "../../lib/palette/palette-types";
import { useCoarsePointer } from "../../lib/use-coarse-pointer";
import { PaletteEmpty } from "./palette-empty";
import { PaletteFoot } from "./palette-foot";
import { FULL_ROOM_REM, PaletteRows, type PaletteListHandle } from "./palette-rows";
import {
  LIST_BOX,
  META_BOX,
  PanelNowContext,
  pixelsPerRem,
  type PanelLink,
} from "./palette-shared";

/** Rows per group: a few of each source in All, the whole answer (to a bound) on a source's own tab. */
const ALL_RECENT_ROWS = 3;
const ALL_RESULT_ROWS = 5;
const TAB_ROWS = 50;
/** Recent searches offered: the list is for things to open, and these stand among them. */
const RECENT_QUERY_ROWS = 2;
/** Their group's name among the sections. */
const RECENT_QUERIES = "recent-queries";
/** How long typing pauses before the new count is announced. */
const ANNOUNCE_DELAY_MS = 600;

const NO_ITEMS: readonly PaletteItem[] = [];
const RECENT_QUERY_MARK = <LineIcon icon={HistoryIcon} />;

/** Never asked yet: a source of a tab the reader has not opened. */
const IDLE: PaletteQuery = {
  text: "",
  tab: "all",
  place: { projectId: null, machine: "all" },
  ready: false,
};

/** Runs every source's hook: those of the tab with its query, the others with the last one they had. */
function useAnswers(
  sources: readonly PaletteSource[],
  query: PaletteQuery,
): ReadonlyMap<string, PaletteSourceResult> {
  const last = useRef(new Map<string, PaletteQuery>());
  const answers = new Map<string, PaletteSourceResult>();
  for (const source of sources) {
    const asked =
      (query.tab === "all" || source.tab === query.tab) &&
      !(source.recentOnly === true && query.text !== "");
    if (asked) last.current.set(source.id, query);
    // A hook, called once per source in a fixed order: the key above starts a new instance
    // whenever the set of sources changes.
    const answer = source.use;
    const result = answer(asked ? query : (last.current.get(source.id) ?? IDLE));
    if (!asked) continue;
    // A deferred source shows no rows before the panel is ready, whatever it answers; it may
    // still say it has things to find.
    answers.set(
      source.id,
      source.defer === true && !query.ready
        ? { items: NO_ITEMS, ...(result.available === true ? { available: true } : {}) }
        : result,
    );
  }
  return answers;
}

/**
 * The sources without what one before them lists already, by its id or by the place it opens: a row
 * stands in one group, and a place is offered once (the app Models, not also Settings' row for its
 * page). A row that is on the page already (`standing`) stays, whichever group finds its place later.
 */
function listedOnce(
  sources: readonly SourceRows[],
  perSource: number,
  standing: readonly PaletteItem[],
): SourceRows[] {
  const taken = new Set<string>();
  const stands = new Set(standing.map((item) => item.id));
  const places = new Set(standing.flatMap((item) => item.place ?? []));
  return sources.map((source) => {
    const items = source.items.filter(
      ({ id, place }) =>
        !taken.has(id) && (place === undefined || stands.has(id) || !places.has(place)),
    );
    const own = items.length === source.items.length ? source : { ...source, items };
    for (const item of listedOf(own, perSource)) {
      taken.add(item.id);
      if (item.place !== undefined) places.add(item.place);
    }
    return own;
  });
}

/**
 * The meta row, the list and the foot, with every source run in this one render: an answer is a
 * render of this component and nothing above it.
 */
export const PaletteResults = memo(function PaletteResults({
  sources: unordered,
  allTabs,
  query,
  userId,
  listId,
  list,
  link,
  live,
  wide,
  due,
  onGo,
  onLit,
  standing,
  onDrawn,
  onCommit,
}: {
  sources: readonly PaletteSource[];
  allTabs: readonly PaletteTab[];
  query: PaletteQuery;
  userId: string | null;
  listId: string;
  list: React.RefObject<PaletteListHandle | null>;
  link: React.RefObject<PanelLink | null>;
  live: React.RefObject<HTMLDivElement | null>;
  wide: boolean;
  /** Whether other results than these are due in this frame. */
  due: () => boolean;
  onGo: (next: { tab?: PaletteTab; text?: string }) => void;
  onLit: (lit: { id: string; item: PaletteItem } | null) => void;
  /** The entries on the page for the view with this key: they keep their place in the next one. */
  standing: (key: string) => readonly PaletteEntry[] | undefined;
  /** These results are in the page. Returns the way to call off what it started. */
  onDrawn: () => (() => void) | undefined;
  onCommit?: (() => void) | undefined;
}) {
  const { tab, text } = query;
  const finger = useCoarsePointer();
  const sources = useMemo(() => [...unordered].sort((a, b) => a.order - b.order), [unordered]);
  const answers = useAnswers(sources, query);
  /** The sources that answered at all, and those that showed they have something to find. */
  const [seen] = useState(() => ({ answered: new Set<string>(), withData: new Set<string>() }));
  for (const [id, result] of answers) {
    // Nothing found for a word does not say there is nothing: only an empty field asks for that.
    // Nor does a source that waits for the panel say so before it is ready.
    if (text === "" && query.ready && result.pending !== true) seen.answered.add(id);
    if (result.items.length > 0 || result.available === true) seen.withData.add(id);
  }
  const [recentQueries, setRecentQueries] = useState(() => readRecentQueries(userId));

  // A tab is offered while one of its sources has data, or has not answered yet; the tab on
  // screen always stays. A source that answered with nothing (no workspace folder yet) is not.
  const tabs = allTabs.filter(
    (t) =>
      t === "all" ||
      t === tab ||
      sources.some((s) => s.tab === t && (seen.withData.has(s.id) || !seen.answered.has(s.id))),
  );
  const recent = text === "";
  const perSource = tab === "all" ? (recent ? ALL_RECENT_ROWS : ALL_RESULT_ROWS) : TAB_ROWS;
  const active = sources.filter((s) => answers.has(s.id));
  const placeKey = `${query.place.projectId ?? ""}\n${query.place.machine ?? ""}`;
  const key = `${tab}\n${placeKey}\n${text}`;
  // On the page they are what the reader sees: read as this list is made, never kept.
  const stood = standing(key) ?? [];
  const starting = recent ? active.find((s) => s.starts === true) : undefined;
  // With nothing typed the source the highlight starts on says which row that is; without one of
  // those on this tab, the first row is known once no group before it can still bring any.
  const leads = () => {
    for (const s of starting === undefined ? active : [starting]) {
      const { items, pending: due } = answers.get(s.id)!;
      if (items.length > 0) return true;
      if (due === true || (s.defer === true && !query.ready)) return false;
    }
    return query.ready;
  };
  // Until then none is listed: a group that came before those on the page would push them down.
  const held = recent && query.ready && stood.length === 0 && !leads();
  const pending = active.some((s) => answers.get(s.id)!.pending === true);
  const rowRem = rowHeight(finger, pixelsPerRem());
  const stoodRows = stood.filter((entry) => entry.kind === "row");
  const once = listedOnce(
    active.map((s) => {
      const { items, of = 0 } = answers.get(s.id)!;
      const heading =
        of > items.length ? S.commandPalette.headings.ofMany(s.heading(), of) : s.heading();
      const later = s.laterHeading?.();
      return {
        id: s.id,
        heading,
        items,
        whole: s.recentOnly === true,
        ...(later !== undefined ? { later } : {}),
      };
    }),
    perSource,
    stoodRows.map((row) => row.item),
  );
  const arranged = arrangeSections(once, text, {
    perSource,
    others: S.commandPalette.headings.others,
    // What it leaves free belongs to the sources that have yet to answer.
    ...(pending ? {} : { room: rowsIn(list.current?.height() ?? FULL_ROOM_REM, rowRem) }),
    standing: stoodRows.map((row) => ({ section: row.section, id: row.item.id })),
  });
  const sections = held ? [] : arranged;
  const listed = sections.reduce((n, s) => n + s.items.length, 0);
  // What the count says. A few of everything while nothing is typed on All: those listed.
  // Anywhere else, what there is, and that there may be more while a source cannot tell.
  let total = listed;
  let more = false;
  if (!recent || tab !== "all") {
    total = 0;
    for (const { total: known, more: open, items } of answers.values()) {
      total += known ?? items.length;
      more ||= open === true;
    }
    // A place two groups found is one find. (Of an item two of them have, one says so in its `total`.)
    for (const { id, items } of once)
      for (const item of answers.get(id)!.items)
        if (item.place !== undefined && !items.includes(item)) total -= 1;
    more ||= pending;
  }

  const entries: PaletteEntry[] = [];
  const queries = recent && tab === "all" && !held ? recentQueries.slice(0, RECENT_QUERY_ROWS) : [];
  // Headings tell the groups apart; a tab that shows one group says what it is in its own name.
  // Where a second group may still come the first has its heading from the start, and one that
  // stands without stays so: a heading that joined it later would push the rows down.
  const headed =
    sections.length + (queries.length > 0 ? 1 : 0) > 1 ||
    (active.length > 1 && (tab === "all" || !recent));
  const forget = (q?: string) => {
    forgetQuery(userId, q);
    setRecentQueries(readRecentQueries(userId));
  };
  const listQueries = () => {
    if (queries.length === 0) return;
    entries.push({
      kind: "heading",
      id: RECENT_QUERIES,
      label: S.commandPalette.headings.recentQueries,
      action: {
        label: S.commandPalette.clear,
        run: () => forget(),
      },
    });
    for (const q of queries)
      entries.push({
        kind: "row",
        section: RECENT_QUERIES,
        item: {
          id: `recent-query:${q}`,
          title: q,
          icon: RECENT_QUERY_MARK,
          staysOpen: true,
          run: () => onGo({ text: q }),
          secondary: { label: S.commandPalette.forgetQuery, run: () => forget(q) },
        },
      });
  };
  // Under the first group: what is most often opened stays at the top, a press of Enter away. Once
  // they stand on the page, under the groups that stand above them.
  const sectionsStood = stood.flatMap((e) => (e.kind === "row" ? [e.section] : []));
  const queriesAt = sectionsStood.indexOf(RECENT_QUERIES);
  const over = new Set(sectionsStood.slice(0, Math.max(0, queriesAt)));
  const groupsOver = queriesAt === -1 ? 1 : sections.filter((s) => over.has(s.id)).length;
  sections.forEach((section, i) => {
    if (i === groupsOver) listQueries();
    const own = sources.find((s) => s.id === section.source);
    const answer = own && answers.get(own.id);
    const there = answer?.total ?? answer?.items.length ?? 0;
    // On All a group lists the best few of its finds: its heading leads to the others.
    const rest =
      !recent &&
      tab === "all" &&
      own !== undefined &&
      there > Math.max(perSource, section.items.length);
    const first = entries.length === 0 ? stood[0] : undefined;
    if (first === undefined ? headed || rest : first.kind === "heading")
      entries.push({
        kind: "heading",
        id: section.id,
        label: section.heading,
        ...(rest
          ? {
              action: {
                label: S.commandPalette.showAll(`${there}${answer?.more === true ? "+" : ""}`),
                run: () => onGo({ tab: own.tab }),
              },
            }
          : {}),
      });
    for (const item of section.items) entries.push({ kind: "row", section: section.id, item });
  });
  if (sections.length <= groupsOver) listQueries();
  if (tab !== "all" && listed > 0 && (total > listed || (more && listed >= TAB_ROWS)))
    entries.push({
      kind: "note",
      text: recent ? S.commandPalette.latestListed(listed) : S.commandPalette.firstListed(listed),
    });
  const from = starting && answers.get(starting.id)!;
  const startId = from?.start ?? from?.items[0]?.id;
  const view = layOut(key, text, entries, startId, rowRem);

  const run = (item: PaletteItem, second: boolean) => {
    const act = second && item.secondary !== undefined ? item.secondary.run : item.run;
    if (item.staysOpen !== true) {
      if (!recent) rememberQuery(userId, text);
      // Close first: an action may open an overlay of its own, or open the palette again.
      closePalette();
    }
    act();
  };
  const searchAll =
    !recent && tab !== "all" && !pending && view.rows.length === 0 && tabs.includes("all")
      ? () => onGo({ tab: "all" })
      : undefined;
  // Some of it could not be asked for: that is not "nothing found", nor is what is found all.
  const failures = [...answers.values()].flatMap((a) => (a.retry === undefined ? [] : [a.retry]));
  const unfinished = failures.length > 0 && !pending;
  const again =
    unfinished && view.rows.length === 0 ? () => failures.forEach((retry) => retry()) : undefined;
  // Nothing found yet with a source that cannot tell: "0+" says nothing the empty list does not.
  const untold = total === 0 && more;
  const says =
    again !== undefined
      ? S.commandPalette.unfinished
      : untold
        ? S.commandPalette.noResults
        : S.commandPalette.count(total, more);
  const heard =
    unfinished && again === undefined ? `${S.commandPalette.unfinished}, ${says}` : says;
  // Whether something is found is known once all have answered.
  const certain = recent ? leads() : query.ready && !pending;
  link.current = { tabs, run, instead: again ?? searchAll, certain };
  useEffect(onDrawn);

  // Each commit of these results, for a listener that counts them (a test).
  useEffect(() => {
    onCommit?.();
  });

  // What a screen reader hears: the tab's name and its count as a tab opens, the count alone
  // once typing pauses. Written straight into the panel's one live region.
  useEffect(() => {
    const region = live.current;
    if (region === null) return;
    if (pending) {
      if (listed > 0) return;
      const timer = setTimeout(() => {
        region.textContent = S.commandPalette.searching;
      }, ANNOUNCE_DELAY_MS);
      return () => clearTimeout(timer);
    }
    // The region remembers the tab it last named, across the results it outlives.
    if (region.dataset.tab !== tab) {
      region.dataset.tab = tab;
      region.textContent = `${S.commandPalette.tabs[tab]}, ${heard}`;
      return;
    }
    const timer = setTimeout(() => {
      region.textContent = heard;
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [live, tab, heard, pending, listed]);

  // As the panel starts to close its results stay as they are: what was chosen may lead to another
  // Project, and the sources, which still run while it fades, then answer for that one.
  const shown = useRef<ReactNode>(null);
  if (!paletteState().open && shown.current !== null) return shown.current;
  return (shown.current = (
    <>
      <div data-palette-meta="" className={META_BOX}>
        {/* Where all three have no room beside each other the place gives way first, down to its
            mark, then this; the count is always whole. */}
        <span className="min-w-0 grow truncate font-medium text-foreground">
          {unfinished
            ? S.commandPalette.unfinished
            : recent
              ? S.commandPalette.listed[tab]
              : S.commandPalette.results}
        </span>
        <PlaceSlot />
        {/* Room for the longest it mostly says: the place beside it keeps still. */}
        <span
          data-palette-count=""
          className="min-w-max shrink-999 basis-18 text-end whitespace-nowrap tabular-nums"
        >
          {pending && total === 0 ? S.commandPalette.searching : untold ? "" : says}
        </span>
      </div>
      <PaletteRows
        ref={list}
        id={listId}
        label={S.commandPalette.title}
        view={view}
        place={placeKey}
        waits={!query.ready}
        superseded={due}
        wide={wide}
        describe={(section) => `${listId}-in-${section}`}
        onLit={onLit}
        onRun={(item, event) => run(item, modHeld(event) && item.secondary !== undefined)}
        empty={
          <PaletteEmpty
            pending={pending}
            headed={headed}
            rowRem={rowRem}
            recent={recent}
            tab={tab}
            onSearchAll={searchAll}
            onRetry={again}
          />
        }
        className={LIST_BOX}
      />
      {/* Each section's name, for the rows to be described by: its heading may be scrolled away. */}
      <div hidden>
        {[...new Set(entries.map((e) => (e.kind === "row" ? e.section : "")))].map((section) => (
          <span key={section} id={`${listId}-in-${section}`}>
            {section === RECENT_QUERIES
              ? S.commandPalette.headings.recentQueries
              : sections.find((s) => s.id === section)?.heading}
          </span>
        ))}
      </div>
      <PaletteFoot tabs={tabs} wide={wide} waits={!query.ready} idle={view.rows.length === 0} />
    </>
  ));
});

/** Where the search looks, as the host draws it. */
function PlaceSlot() {
  return useContext(PanelNowContext).picker;
}
