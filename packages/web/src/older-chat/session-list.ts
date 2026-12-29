/**
 * What the older sidebar still takes from the conversation list, as it was: pages of groups, lists
 * that are revealed a page at a time, and every row with its marks. The new sidebar has none of it;
 * this folder goes in the commit that brings it.
 */
import { useMemo } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  SIDEBAR_PAGE_SIZE,
  cutAtWatermark as cutRows,
  hiddenRowCount,
  type ActivityKey,
} from "../lib/session-grouping";
import { mostRecentFirst } from "../lib/session-merge";
import { useSessions } from "../state/sessions";

export * from "./group-list";
export * from "./session-row-menu";

/** The list, and each Agent's loaded rows, most recently active first. */
export function useOlderSessions() {
  const list = useSessions();
  const { sessions } = list;
  const byAgent = useMemo(() => {
    const map = new Map<string, SessionInfo[]>();
    for (const s of [...sessions].sort(mostRecentFirst)) {
      const rows = map.get(s.agentId);
      if (rows) rows.push(s);
      else map.set(s.agentId, [s]);
    }
    return map;
  }, [sessions]);
  return { ...list, byAgent };
}

/** `keep`: the open conversation, which has its row wherever it falls. */
export const cutAtWatermark = <T extends ActivityKey>(
  rows: readonly T[],
  watermark: ActivityKey | null,
  keep?: string | null,
): T[] => cutRows(rows, watermark, (row) => row.sessionId === keep);

/**
 * Groups (Agents / Workspace groups) rendered per sidebar page. With dozens of groups the
 * full list renders too tall to scan (#139), so the sidebar paginates them: one page at a
 * time, stepped by the pager below the list. A pure display window — every group's data
 * loading is unchanged, and the manual group order is committed over the whole sequence,
 * not the page on screen.
 */
export const SIDEBAR_GROUP_PAGE_SIZE = 10;

/** Pages `total` groups take (always at least one, so an empty list still has a page 1). */
export function groupPageCount(total: number, pageSize = SIDEBAR_GROUP_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * A stored page number pinned inside the pages that currently exist. Groups come and go
 * (a Workspace is removed, an Agent is deleted, a Project switch swaps the whole list),
 * and a page that outlived its groups must land on the last real one rather than render
 * an empty sidebar.
 */
export function clampGroupPage(
  page: number,
  total: number,
  pageSize = SIDEBAR_GROUP_PAGE_SIZE,
): number {
  return Math.min(Math.max(page, 0), groupPageCount(total, pageSize) - 1);
}

/** The page a group at `index` of the ordered sequence renders on (0-based both ends). */
export function groupPageOf(index: number, pageSize = SIDEBAR_GROUP_PAGE_SIZE): number {
  return Math.floor(Math.max(index, 0) / pageSize);
}

/** The groups of one page, in the order given (the caller has already sorted them). */
export function groupPageSlice<T>(
  groups: readonly T[],
  page: number,
  pageSize = SIDEBAR_GROUP_PAGE_SIZE,
): T[] {
  const start = clampGroupPage(page, groups.length, pageSize) * pageSize;
  return groups.slice(start, start + pageSize);
}

/**
 * The display window of one list — a sidebar group's rows, or a group of the archive page;
 * both obey the same rule and both read it from here (time mode's list spreads it over its
 * buckets: sectionWindow). The list shows
 * `SIDEBAR_PAGE_SIZE` rows, every click on its one reveal row ("Show N more chats", N =
 * `hidden`) reveals one page more (revealStep), and a "show less" stands beside the reveal
 * row (not after it) from the moment the list is revealed past its first page, folding it
 * back to exactly that page. Rows beyond the cap stay in memory — a fetch that returned far
 * more than a page (a group fans out over every contributing Agent) is revealed a page at a
 * time instead of all at once.
 *
 * `cap` is the list's current display cap, `loaded` the rows in memory, `total` its
 * exact server share and `fullyLoaded` whether every Agent that could hold one of its
 * rows is fetched out (see hiddenRowCount for why that last one decides the count).
 * "Show less" needs both a raised cap and more loaded rows than a page — otherwise there
 * is nothing for it to fold away.
 */
export function revealPlan({
  cap,
  loaded,
  total,
  fullyLoaded,
}: {
  cap: number;
  loaded: number;
  total: number;
  fullyLoaded: boolean;
}): { shown: number; hidden: number; canCollapse: boolean } {
  const shown = Math.min(Math.max(cap, 0), loaded);
  return {
    shown,
    hidden: hiddenRowCount({ shown, loaded, total, fullyLoaded }),
    canCollapse: cap > SIDEBAR_PAGE_SIZE && loaded > SIDEBAR_PAGE_SIZE,
  };
}

/**
 * One click on a list's reveal row: the cap becomes one page more than the rows on screen,
 * and the click asks the server for the next page only when that cap runs past the rows
 * already in memory and some stream behind the list still has more (`canFetch`). Rows a
 * previous fetch over-returned are revealed without a request. Counting from what is shown
 * rather than from the old cap keeps a click to one page even after a fetch that came back
 * short or failed: the next click asks for the same page again instead of promising two. The
 * cap never drops below where it was, though — a window whose rows sit behind a folded time
 * bucket shows fewer than its cap, and a reveal must not shrink what that bucket opens onto.
 */
export function revealStep({
  cap,
  shown,
  loaded,
  canFetch,
}: {
  cap: number;
  shown: number;
  loaded: number;
  canFetch: boolean;
}): { cap: number; fetch: boolean } {
  const next = Math.max(cap, Math.max(shown, 0) + SIDEBAR_PAGE_SIZE);
  return { cap: next, fetch: canFetch && loaded < next };
}

/**
 * The display window of one list drawn as consecutive sections that fold — time mode's
 * buckets, which are stretches of a single activity-ordered list rather than lists of their
 * own, so the cap, the count and the reveal row belong to the list: revealPlan's rule, spread
 * over the sections.
 *
 * `cap` counts rows on screen and is spent section by section, in order, so the newest bucket
 * fills first. A folded section spends none of it: its rows are behind the reader's own fold,
 * not behind the reveal row, so folding a bucket lets the next rows into view instead of
 * leaving the window spent on rows nobody can see. A section is drawn only while some of the
 * cap is left when the walk reaches it; every section after that is past the window's edge and
 * not drawn at all — which also means a drawn folded section, once opened, always gets a row.
 *
 * Per section, `rows` is null when it is not drawn, otherwise the rows it shows open; a folded
 * one gets the rows it would show if opened, which is what its fold opens onto and closes
 * from. `shown` counts the rows on screen and `hidden` what the reveal row still hides — the
 * rows the window has not reached, counted as hiddenRowCount counts them. `reachable` is the
 * loaded rows the cap could ever be spent on (those of open sections), which is what decides
 * whether a reveal needs the next server page (revealStep).
 */
export function sectionWindow<T>({
  sections,
  cap,
  total,
  fullyLoaded,
}: {
  sections: readonly { rows: readonly T[]; folded: boolean }[];
  cap: number;
  total: number;
  fullyLoaded: boolean;
}): {
  rows: (T[] | null)[];
  shown: number;
  hidden: number;
  reachable: number;
  canCollapse: boolean;
} {
  const budget = Math.max(cap, 0);
  let left = budget;
  let folded = 0;
  let loaded = 0;
  let reachable = 0;
  const rows = sections.map((section) => {
    loaded += section.rows.length;
    if (!section.folded) reachable += section.rows.length;
    if (left === 0) return null;
    const taken = section.rows.slice(0, left);
    if (section.folded) folded += section.rows.length;
    else left -= taken.length;
    return taken;
  });
  const shown = budget - left;
  return {
    rows,
    shown,
    hidden: hiddenRowCount({ shown: shown + folded, loaded, total, fullyLoaded }),
    reachable,
    canCollapse: shown > SIDEBAR_PAGE_SIZE,
  };
}
