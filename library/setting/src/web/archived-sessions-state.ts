/**
 * The archive page's state (Settings › Archived chats): the groups the server counts, the rows
 * each shown group has loaded, the selection, and the actions that move Sessions out of the
 * archive — unarchive, which returns them to the sidebar, and delete.
 *
 * - The groups come first (one request, with their counts); then each shown group's first page.
 *   Groups show twenty at a time, and a group shows one page of ten rows at a time
 *   (archived-sessions-paging.ts): a page not held yet is read below the last row held while
 *   the page shown stays, and a page already held turns at once.
 * - The selection: rows chosen one by one, and groups chosen whole with Select all — every
 *   Session the group's count saw, loaded or not, but the rows unticked since and those a row's
 *   own button has acted on. A whole group is pinned to the time its count was read at, so
 *   acting on it touches no Session archived, created or run after that. A row picked carries the
 *   time it was read at the same way: used after that, a delete keeps it (and says so), and the
 *   next read unticks it. Turning a page keeps the selection: it names Sessions, not places.
 * - A new query or filter starts over: no rows, every group on its first page, no selection.
 * - An action takes its rows off the page at once, then reads the counts and every shown group
 *   again (as far as each was read, so each keeps its page), so what is left is the server's
 *   word. A page left with no rows falls back to the last page that has some.
 * - One group's reads go one after another: a page turned while the group reads itself again
 *   continues below what that read brings, and a read again after a turn reaches the new page.
 * - The page follows the user channel: a Session archived, unarchived, deleted or opened by a
 *   program elsewhere refreshes it the same way, debounced; a run starting or settling redraws
 *   its row's busy glyph in place, with nothing read again.
 * - An admin's groups include the machines their Projects use (this server asks each one): a
 *   machine's group is read from that machine, acted on there — its rows by id, the whole group
 *   pinned to the machine's own count time — and its events reach the page through this
 *   server's channel, wrapped as `machine_event`. Machines that could not be asked are named.
 *   The machines' groups are asked apart from this server's and join them when they answer.
 *
 * A vanilla store with its async actions, so the page's whole behaviour is exercised in Node
 * against the fetch fake (the component only renders it and asks before a delete).
 */
import { createStore } from "zustand/vanilla";
import type { Failure } from "@prismshadow/penguin-web/internal";
import type {
  ArchivedSessionGroup,
  ArchivedSessionGroupsResponse,
  ArchivedSessionSource,
  ArchivedSessionsBatch,
  ArchivedSessionsBatchResponse,
  ArchivedSessionsQuery,
  ServerEvent,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import * as api from "@prismshadow/penguin-web/internal";
import { isPageSource } from "@prismshadow/amsp/records";
import {
  ApiError,
  apiErrorText,
  activityKeyOf,
  failureOf,
  showDeletionLeftovers,
} from "@prismshadow/penguin-web/internal";
import {
  ARCHIVE_ROW_PAGE,
  joinBelow,
  pageRows,
  readThrough,
  rowsThrough,
  settlePage,
} from "./archived-sessions-paging";
import type { HeldRows } from "./archived-sessions-paging";

/** Groups shown before "more groups". */
export const ARCHIVE_GROUP_PAGE = 20;

/** The largest page one request may ask for (the route's own cap). */
const ROWS_MAX = 100;

/** Ids one batch request may name (the route's own cap). */
const BATCH_MAX = 500;

/**
 * Sessions one delete request takes. A call unanswered for 20 s is given up on while the server
 * goes on, and a Session with a large Trace can take it a second or more.
 */
export const DELETE_BATCH = 10;

/** How long a burst of live events gathers before the page reads itself again. */
export const ARCHIVE_REFRESH_DELAY_MS = 300;

/** The page's filters: the title query, and the two pickers (null = all). */
export interface ArchiveFilters {
  q: string;
  source: ArchivedSessionSource | null;
  projectId: string | null;
}

/**
 * One group's rows: those held from its top through the furthest page read, whether the server
 * has more below them, and the page shown.
 */
export interface GroupRows extends HeldRows {
  /**
   * When these rows were read, or earlier, by the clock of the server they are on: the time of the
   * counts they were asked for with. The counts on the page can be newer, while the rows of the
   * next read are on their way or when that read failed.
   */
  asOf: string | null;
  /** The page shown, 0-based. */
  page: number;
  /** The group is being read from its top (its first read, or the page reading itself again). */
  loading: boolean;
  /** A turn to a page not held yet is on its way: the page shown stays, and the pager waits. */
  turning: boolean;
}

/** A group with nothing read yet. */
const NO_ROWS: GroupRows = {
  asOf: null,
  sessions: [],
  hasMore: false,
  page: 0,
  loading: false,
  turning: false,
};

/**
 * What an action acts on: some rows by id (a row's own buttons, with the machine of the group
 * they are in and, for a delete, the row's time and whether it is shown running, which the delete
 * then stops), or the selection (the bar's).
 */
export type ArchiveTarget =
  | { kind: "ids"; ids: string[]; machineId?: string; until?: string; evenInUse?: true }
  | { kind: "selection" };

/** What a row on screen is known up to: used, archived or unarchived after it, a delete keeps it. */
export function rowTime(rows: GroupRows, row: SessionInfo): string | undefined {
  const { asOf } = rows;
  if (asOf === null) return undefined;
  // A row can tell of activity after the time of its read.
  return Date.parse(row.lastActiveAt) > Date.parse(asOf) ? row.lastActiveAt : asOf;
}

/**
 * A group chosen whole with Select all: every Session its count saw at `until`, loaded or not,
 * but the rows unticked since. Its Project and Workspace ride along, so the batch names the
 * group even if a refresh drops it from the page.
 */
export interface WholeGroup {
  projectId: string;
  workspace: string;
  /** The machine the group is on; absent on this server. */
  machineId?: string;
  /** The time the group's count was read at, by the clock of the server that counted it. */
  until: string;
  /** How many Sessions the group held at `until`. */
  count: number;
  /** Rows unticked since the group was chosen: left out of every action. */
  excluded: ReadonlySet<string>;
}

/** A row picked, as it stood then: a delete keeps it when it was used after `until`. */
export interface PickedRow {
  /** When it was read, by the clock of the server it is on. */
  until: string;
  lastActiveAt: string;
}

/** What is chosen: rows one by one (by id), and groups whole (by groupKey). */
export interface ArchiveSelection {
  picked: ReadonlyMap<string, PickedRow>;
  wholes: ReadonlyMap<string, WholeGroup>;
}

const NO_SELECTION: ArchiveSelection = { picked: new Map(), wholes: new Map() };

export interface DeleteRun {
  /** Answered for by the server: deleted, kept or failed. */
  done: number;
  total: number;
  /** It ends with the request now on its way. */
  stopping: boolean;
}

export interface ArchiveState {
  filters: ArchiveFilters;
  /** The groups, newest first; null until the first answer. */
  groups: ArchivedSessionGroup[] | null;
  /** Sum of the groups' counts. */
  total: number;
  /** When the server took the counts on screen; null until the first answer. */
  asOf: string | null;
  /** Groups shown (a multiple of ARCHIVE_GROUP_PAGE). */
  groupLimit: number;
  /** Each shown group's rows, by groupKey. */
  rows: ReadonlyMap<string, GroupRows>;
  /** What is chosen, across groups. */
  selection: ArchiveSelection;
  /** An action is running: its buttons stay disabled until it settles. */
  busy: boolean;
  /** A delete that takes more than one request: how far it is; null when none runs. */
  run: DeleteRun | null;
  /** Why the last read failed — its words and, for a failure, its report; null when it did not. */
  error: Failure | null;
  /** Machines whose archive could not be read this time, by alias. */
  unreachable: string[];
}

/**
 * A group's key: its machine (none for this server), its Project and its Workspace (a path or
 * `temp`), which no id or path can forge. The same path on two machines is two directories.
 */
export const groupKey = (
  group: Pick<ArchivedSessionGroup, "projectId" | "workspace" | "machineId">,
): string => `${group.machineId ?? ""}\0${group.projectId}\0${group.workspace}`;

/** Newest activity first, then Project, machine and Workspace: the order the server lists groups in. */
function groupOrder(a: ArchivedSessionGroup, b: ArchivedSessionGroup): number {
  if (a.latest !== b.latest) return a.latest > b.latest ? -1 : 1;
  if (a.projectId !== b.projectId) return a.projectId < b.projectId ? -1 : 1;
  const am = a.machineId ?? "";
  const bm = b.machineId ?? "";
  if (am !== bm) return am < bm ? -1 : 1;
  return a.workspace < b.workspace ? -1 : a.workspace > b.workspace ? 1 : 0;
}

/** The groups on screen: the first `groupLimit`. */
export function shownGroups(state: ArchiveState): ArchivedSessionGroup[] {
  return (state.groups ?? []).slice(0, state.groupLimit);
}

/** The rows of one group on screen: its page's, out of those held. */
export function shownRows(rows: GroupRows | undefined): SessionInfo[] {
  return rows === undefined ? [] : pageRows(rows.sessions, rows.page);
}

/** How many Sessions the selection names: the rows picked, and each whole group's count but its unticked rows. */
export function selectedCount(state: ArchiveState): number {
  let n = state.selection.picked.size;
  for (const whole of state.selection.wholes.values()) {
    n += Math.max(0, whole.count - whole.excluded.size);
  }
  return n;
}

/** Whether a row of the group `key` is chosen: picked, or in a whole group and not unticked. */
export function isChosen(state: ArchiveState, key: string, sessionId: string): boolean {
  const whole = state.selection.wholes.get(key);
  return whole !== undefined
    ? !whole.excluded.has(sessionId)
    : state.selection.picked.has(sessionId);
}

/**
 * Whether every Session of the group is chosen — what turns its Select all into Deselect all:
 * chosen whole with nothing unticked, or every row picked once all of them are loaded.
 */
export function wholeGroupChosen(state: ArchiveState, group: ArchivedSessionGroup): boolean {
  const key = groupKey(group);
  const whole = state.selection.wholes.get(key);
  if (whole !== undefined) return whole.excluded.size === 0;
  const rows = state.rows.get(key);
  return (
    rows !== undefined &&
    !rows.hasMore &&
    rows.sessions.length > 0 &&
    rows.sessions.length >= group.count &&
    rows.sessions.every((s) => state.selection.picked.has(s.sessionId))
  );
}

/** How many Sessions an action on `target` acts on, as the confirm before a delete counts them. */
export function targetCount(state: ArchiveState, target: ArchiveTarget): number {
  return target.kind === "ids" ? target.ids.length : selectedCount(state);
}

const query = (filters: ArchiveFilters): ArchivedSessionsQuery => ({
  ...(filters.q.trim() !== "" ? { q: filters.q.trim() } : {}),
  ...(filters.source !== null ? { source: filters.source } : {}),
  ...(filters.projectId !== null ? { projectId: filters.projectId } : {}),
});

export interface ArchiveStoreState extends ArchiveState {
  /** Reads everything again under `filters` (a new query or filter starts over). */
  load: (filters: ArchiveFilters) => Promise<void>;
  /** Reads the counts and every shown group again, keeping each group's page. */
  refresh: () => Promise<void>;
  showMoreGroups: () => Promise<void>;
  /**
   * Shows `page` of the group `key` (the pager steps one at a time): at once when its rows are
   * held, else once they are read, the page shown staying until then.
   */
  turnPage: (key: string, page: number) => Promise<void>;
  /** Ticks or unticks one row of the group `key`. */
  toggle: (key: string, sessionId: string) => void;
  /** Select all on the group `key`, or Deselect all once all of it is chosen. */
  toggleGroup: (key: string) => void;
  clearSelection: () => void;
  unarchive: (target: ArchiveTarget) => Promise<boolean>;
  remove: (target: ArchiveTarget) => Promise<boolean>;
  /** Ends the delete under way once the request on its way is answered; the rest stays chosen. */
  stop: () => void;
  /**
   * Hears the user channel: a change to what the archive lists refreshes the page soon; a run
   * state redraws its row where it stands.
   */
  noteEvent: (ev: ServerEvent) => void;
  /** Stops a pending refresh (the page is closing). */
  dispose: () => void;
}

/**
 * Whether a user-channel event can change what the archive lists: this server's own, or one a
 * connected machine said (this server relays it as `machine_event`).
 */
export function touchesArchive(ev: ServerEvent): boolean {
  if (ev.type === "machine_event") return touchesArchive(ev.event);
  if (ev.type === "session_archived" || ev.type === "session_deleted") return true;
  // What a program opens is archived from the start: it may be one of this page's rows now.
  return (
    ev.type === "session_created" &&
    (ev.source === "api" ||
      ev.source === "schedule" ||
      ev.source === "cli" ||
      ev.source === "workbench" ||
      isPageSource(ev.source))
  );
}

/** What a delete that ended without a failure left. */
export interface ActionLeft {
  kept: number;
  failed: number;
  /** No longer in the archive when their turn came: restored or deleted meanwhile, by someone else. */
  gone: number;
  /** When it was stopped: how many went, and how many were not reached. */
  stopped?: { done: number; left: number };
}

/** How far an action came that did not finish. */
export interface ActionBroke {
  action: "unarchive" | "delete";
  /** A delete whose answer never came: it may still be under way. */
  mayGoOn: boolean;
  /** Acted on before that, and what is left of what was asked. */
  done: number;
  left: number;
}

export function createArchiveStore(
  onError: (message: string, error: unknown, how?: ActionBroke) => void = () => undefined,
  /** Hears what a delete left: used since they were picked, not deletable, or not reached (stopped). */
  onStayed: (counts: ActionLeft) => void = () => undefined,
) {
  /** Invalidates the answers of a read (a load or a refresh) that a newer one replaced. */
  let gen = 0;
  /** Invalidates a page turn's answer: only a new query or filter, or the page closing, does. */
  let epoch = 0;
  /** Each group's reads, chained one after another by groupKey. */
  const turns = new Map<string, Promise<void>>();
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  /** Runs `task` once the group's reads before it have settled. Tasks report their own failures. */
  const inTurn = (key: string, task: () => Promise<void>): Promise<void> => {
    const next = (turns.get(key) ?? Promise.resolve()).then(task);
    turns.set(key, next);
    return next;
  };

  return createStore<ArchiveStoreState>((set, get) => {
    /** One group's rows, `limit` of them below `before` (from the top when absent), from its machine. */
    const fetchRows = async (group: ArchivedSessionGroup, limit: number, before?: SessionInfo) =>
      api.listArchivedSessions({
        ...query(get().filters),
        projectId: group.projectId,
        workspace: group.workspace,
        limit,
        ...(before !== undefined ? { before: activityKeyOf(before) } : {}),
        ...(group.machineId !== undefined ? { machineId: group.machineId } : {}),
      });

    const setRows = (key: string, rows: GroupRows) => {
      const next = new Map(get().rows);
      next.set(key, rows);
      set({ rows: next });
    };

    /** What goes on in a loaded row, redrawn where the row stands (its place is not re-sorted). */
    const patchRow = (sessionId: string, live: Partial<SessionInfo>) => {
      let next: Map<string, GroupRows> | null = null;
      for (const [key, rows] of get().rows) {
        const i = rows.sessions.findIndex((s) => s.sessionId === sessionId);
        if (i === -1) continue;
        next ??= new Map(get().rows);
        const sessions = rows.sessions.slice();
        sessions[i] = { ...sessions[i]!, ...live };
        next.set(key, { ...rows, sessions });
      }
      if (next !== null) set({ rows: next });
    };

    /**
     * Reads each of `groups` from its top: a group not read yet its first page, one held as far
     * as it was read (its page, and the pages before it and those turned past, whose picked rows
     * stay held and chosen). The rows shown stay until the answer lands; the page then stands
     * where the rows let it.
     */
    const fillGroups = async (g: number, groups: ArchivedSessionGroup[]) => {
      await Promise.all(
        groups.map((group) => {
          const key = groupKey(group);
          return inTurn(key, async () => {
            if (g !== gen) return;
            const held = get().rows.get(key);
            const need =
              held === undefined
                ? ARCHIVE_ROW_PAGE
                : Math.max(held.sessions.length, rowsThrough(held.page));
            const asOf = group.asOf ?? get().asOf;
            setRows(key, { ...(held ?? NO_ROWS), loading: true });
            try {
              const read = await readThrough(
                (limit, before) => fetchRows(group, limit, before),
                need,
                ROWS_MAX,
              );
              if (g !== gen) return;
              const now = get().rows.get(key) ?? NO_ROWS;
              setRows(key, {
                ...now,
                ...read,
                asOf,
                page: settlePage(now.page, read),
                loading: false,
              });
            } catch (err) {
              if (g !== gen) return;
              const now = get().rows.get(key);
              if (now !== undefined) setRows(key, { ...now, loading: false });
              set({
                error: failureOf(err, { what: "archived conversations could not be listed" }),
              });
            }
          });
        }),
      );
    };

    /**
     * Puts `groups` on the page in the server's order — rows of groups that are gone go with
     * them — then loads the shown ones among `fill`, and unchooses what the page no longer holds.
     */
    const place = async (
      g: number,
      next: ArchivedSessionGroup[],
      fields: { asOf: string; unreachable: string[] },
      fill: readonly ArchivedSessionGroup[],
    ) => {
      const groups = [...next].sort(groupOrder);
      const present = new Set(groups.map(groupKey));
      const rows = new Map([...get().rows].filter(([key]) => present.has(key)));
      const total = groups.reduce((n, group) => n + group.count, 0);
      set({ groups, total, rows, error: null, ...fields });
      const filling = new Set(fill.map(groupKey));
      await fillGroups(
        g,
        groups.slice(0, get().groupLimit).filter((group) => filling.has(groupKey(group))),
      );
      if (g !== gen) return;
      // A row picked that the page no longer holds (unarchived or deleted elsewhere), or that was
      // used since, is unchosen, and so is a whole group that is gone.
      const held = new Map(
        [...get().rows.values()].flatMap((r) =>
          r.sessions.map((s) => [s.sessionId, s.lastActiveAt] as const),
        ),
      );
      const { picked, wholes } = get().selection;
      const keptPicks = [...picked].filter(([id, row]) => held.get(id) === row.lastActiveAt);
      // A whole group holds no more than the server counts now, whoever took the others.
      const counts = new Map(groups.map((group) => [groupKey(group), group.count]));
      const keptWholes = [...wholes].flatMap(([key, whole]) => {
        const count = Math.min(whole.count, counts.get(key) ?? 0);
        return count > 0 ? [[key, count < whole.count ? { ...whole, count } : whole] as const] : [];
      });
      if (
        keptPicks.length !== picked.size ||
        keptWholes.length !== wholes.size ||
        keptWholes.some(([key, whole]) => wholes.get(key) !== whole)
      ) {
        set({ selection: { picked: new Map(keptPicks), wholes: new Map(keptWholes) } });
      }
    };

    /**
     * Reads the groups, then their rows; a group already held is read as far as it was, so it
     * keeps its page.
     *
     * This server's groups and the machines' are asked apart: this server's first, on the page
     * the moment they come, the machines' after that. A machine that holds its connection but
     * answers nothing must not keep the archive this server holds off the page for as long as
     * its read takes to time out. Until the machines' answer lands, a refresh keeps the machine
     * groups it showed.
     */
    const read = async () => {
      const g = ++gen;
      const filters = query(get().filters);
      let local: ArchivedSessionGroupsResponse;
      try {
        local = await api.listArchivedSessionGroups(filters, "here");
      } catch (err) {
        if (g !== gen) return;
        set({ error: failureOf(err, { what: "archived conversations could not be listed" }) });
        if (get().groups === null) set({ groups: [], total: 0 });
        return;
      }
      if (g !== gen) return;
      const shownMachines = (get().groups ?? []).filter((group) => group.machineId !== undefined);
      await place(
        g,
        [...local.groups, ...shownMachines],
        { asOf: local.asOf, unreachable: get().unreachable },
        local.groups,
      );
      if (g !== gen) return;
      const remote = await api.listArchivedSessionGroups(filters, "machines").catch(() => null);
      if (g !== gen || remote === null) return;
      await place(
        g,
        [...local.groups, ...remote.groups],
        {
          asOf: local.asOf,
          unreachable: (remote.unreachable ?? []).map((machine) => machine.alias),
        },
        remote.groups,
      );
    };

    /**
     * Takes these Sessions off the page at once (an action's own result): the rows below close
     * up, and a page left with none falls back to the last page that has some. A group chosen
     * whole counts the ones it held out, so the bar and the delete confirm count what is left
     * of it.
     */
    const dropRows = (ids: ReadonlySet<string>) => {
      const rows = new Map<string, GroupRows>();
      for (const [key, held] of get().rows) {
        const sessions = held.sessions.filter((s) => !ids.has(s.sessionId));
        rows.set(key, {
          ...held,
          sessions,
          page: settlePage(held.page, { sessions, hasMore: held.hasMore }),
        });
      }
      const { picked, wholes } = get().selection;
      const keptWholes = new Map<string, WholeGroup>();
      for (const [key, whole] of wholes) {
        const gone = (get().rows.get(key)?.sessions ?? []).filter((s) => ids.has(s.sessionId));
        const count = whole.count - gone.length;
        const excluded = new Set([...whole.excluded].filter((id) => !ids.has(id)));
        // Nothing of the group left chosen: it is not chosen any more.
        if (count > excluded.size) keptWholes.set(key, { ...whole, count, excluded });
      }
      set({
        rows,
        selection: {
          picked: new Map([...picked].filter(([id]) => !ids.has(id))),
          wholes: keptWholes,
        },
      });
    };

    /** The machine each held row is on (absent: this server), from the group that holds it. */
    const machinesOfHeld = (): Map<string, string | undefined> => {
      const machineOfKey = new Map((get().groups ?? []).map((g) => [groupKey(g), g.machineId]));
      const out = new Map<string, string | undefined>();
      for (const [key, rows] of get().rows) {
        for (const s of rows.sessions) out.set(s.sessionId, machineOfKey.get(key));
      }
      return out;
    };

    /**
     * The batch requests for a target: chunks of ids for the rows named or picked — one run of
     * chunks per server they are on — and one filter per whole group, pinned to the time its count
     * was read at, without its unticked rows. For a delete the rows picked go with the time
     * they were read at, those of one time together. A machine's batch names the machine.
     * A delete goes a few at a time: a group's filter is sent again, with the same time, until the
     * server says that none is left.
     */
    const batchesOf = (
      target: ArchiveTarget,
      action: "unarchive" | "delete",
    ): ArchivedSessionsBatch[] => {
      const together = new Map<
        string,
        { ids: string[]; machineId?: string; until?: string; evenInUse?: true }
      >();
      if (target.kind === "ids") {
        const { ids, machineId } = target;
        // Unarchiving loses nothing: it takes no time.
        together.set(
          "",
          action === "delete" ? target : { ids, ...(machineId !== undefined ? { machineId } : {}) },
        );
      } else {
        const held = machinesOfHeld();
        for (const [id, row] of get().selection.picked) {
          const machineId = held.get(id);
          const until = action === "delete" ? row.until : undefined;
          const key = `${machineId ?? ""} ${until ?? ""}`;
          const batch = together.get(key) ?? {
            ids: [],
            ...(until !== undefined ? { until } : {}),
            ...(machineId !== undefined ? { machineId } : {}),
          };
          batch.ids.push(id);
          together.set(key, batch);
        }
      }
      const size = action === "delete" ? DELETE_BATCH : BATCH_MAX;
      const out: ArchivedSessionsBatch[] = [];
      for (const { ids, until, evenInUse, machineId } of together.values()) {
        for (let i = 0; i < ids.length; i += size) {
          out.push({
            sessionIds: ids.slice(i, i + size),
            ...(until !== undefined ? { until } : {}),
            ...(evenInUse === true ? { evenInUse } : {}),
            ...(machineId !== undefined ? { machineId } : {}),
          });
        }
      }
      if (target.kind === "ids") return out;
      for (const whole of get().selection.wholes.values()) {
        out.push({
          filter: {
            ...query(get().filters),
            projectId: whole.projectId,
            workspace: whole.workspace,
            until: whole.until,
            ...(whole.excluded.size > 0 ? { exclude: [...whole.excluded] } : {}),
            ...(action === "delete" ? { limit: DELETE_BATCH } : {}),
          },
          ...(whole.machineId !== undefined ? { machineId: whole.machineId } : {}),
        });
      }
      return out;
    };

    /**
     * Takes what an answer accounts for off the page and out of the selection, so a later request
     * that fails leaves only what was not acted on. A row that was kept, or could not be deleted,
     * stays on the page and is unticked. Of a group with more to come only the count is known.
     */
    const settle = (
      batch: ArchivedSessionsBatch,
      answer: ArchivedSessionsBatchResponse,
      more: boolean,
    ) => {
      if ("sessionIds" in batch) {
        const stay = new Set([...(answer.kept ?? []), ...(answer.failed ?? [])]);
        dropRows(new Set(batch.sessionIds.filter((id) => !stay.has(id))));
        const { picked, wholes } = get().selection;
        const left = new Map([...picked].filter(([id]) => !stay.has(id)));
        set({ selection: { picked: left, wholes } });
        return;
      }
      const { filter, machineId } = batch;
      const key = groupKey({
        projectId: filter.projectId!,
        workspace: filter.workspace!,
        ...(machineId !== undefined ? { machineId } : {}),
      });
      const whole = get().selection.wholes.get(key);
      if (whole === undefined) return;
      // Those kept leave the choice, as the rows unticked do, and stay on the page.
      const excluded = new Set([...whole.excluded, ...(answer.kept ?? [])]);
      if (!more) {
        const shown = get().rows.get(key)?.sessions ?? [];
        dropRows(new Set(shown.map((s) => s.sessionId).filter((id) => !excluded.has(id))));
      }
      const { picked, wholes } = get().selection;
      const next = new Map(wholes);
      if (more) next.set(key, { ...whole, count: whole.count - answer.done, excluded });
      else next.delete(key);
      set({ selection: { picked, wholes: next } });
    };

    const act = async (
      target: ArchiveTarget,
      call: (batch: ArchivedSessionsBatch) => Promise<ArchivedSessionsBatchResponse>,
      action: "unarchive" | "delete",
    ): Promise<boolean> => {
      const asked = targetCount(get(), target);
      const counts = action === "delete" && asked > DELETE_BATCH;
      set({ busy: true, run: counts ? { done: 0, total: asked, stopping: false } : null });
      const stopping = () => get().run?.stopping === true;
      let done = 0;
      // A group's requests name the same kept chat again.
      const kept = new Set<string>();
      let failed = 0;
      try {
        for (const batch of batchesOf(target, action)) {
          let more = true;
          while (more && !stopping()) {
            const answer = await call(batch);
            done += answer.done;
            for (const id of answer.kept ?? []) kept.add(id);
            failed += answer.failed?.length ?? 0;
            more = answer.more === true && answer.done > 0;
            settle(batch, answer, more);
            const { run } = get();
            if (run) set({ run: { ...run, done: Math.min(asked, done + kept.size + failed) } });
          }
        }
        const left = Math.max(0, asked - done - kept.size - failed);
        const stopped = stopping() && left > 0 ? { done, left } : undefined;
        // Asked about, and no answer named it: restored meanwhile, or deleted elsewhere.
        const gone = action === "delete" && !stopped ? left : 0;
        if (kept.size + failed + gone > 0 || stopped) {
          onStayed({ kept: kept.size, failed, gone, ...(stopped && { stopped }) });
        }
        return true;
      } catch (err) {
        // Without the server's own refusal nobody knows how far a delete came, or whether it goes on.
        const refused = err instanceof ApiError && err.status >= 400 && err.status < 500;
        const mayGoOn = action === "delete" && !refused;
        onError(apiErrorText(err), err, {
          action,
          mayGoOn,
          done,
          left: Math.max(0, asked - done - kept.size - failed),
        });
        return false;
      } finally {
        set({ busy: false, run: null });
        await get().refresh();
      }
    };

    return {
      filters: { q: "", source: null, projectId: null },
      groups: null,
      total: 0,
      asOf: null,
      groupLimit: ARCHIVE_GROUP_PAGE,
      rows: new Map(),
      selection: NO_SELECTION,
      busy: false,
      run: null,
      error: null,
      unreachable: [],

      load: async (filters) => {
        epoch += 1;
        turns.clear();
        set({
          filters,
          groups: null,
          total: 0,
          asOf: null,
          groupLimit: ARCHIVE_GROUP_PAGE,
          rows: new Map(),
          selection: NO_SELECTION,
          error: null,
          unreachable: [],
        });
        await read();
      },

      refresh: async () => {
        await read();
      },

      showMoreGroups: async () => {
        const before = get().groupLimit;
        const groupLimit = before + ARCHIVE_GROUP_PAGE;
        set({ groupLimit });
        const fresh = (get().groups ?? []).slice(before, groupLimit);
        await fillGroups(gen, fresh);
      },

      turnPage: async (key, page) => {
        const held = get().rows.get(key);
        const group = get().groups?.find((g) => groupKey(g) === key);
        if (held === undefined || group === undefined || held.turning || page === held.page) return;
        // Held, or past the group's last row: nothing to read.
        if (held.sessions.length >= rowsThrough(page) || !held.hasMore) {
          setRows(key, { ...held, page: settlePage(page, held) });
          return;
        }
        // The step, not the page: a read of the group landing first may have moved the page.
        const step = page - held.page;
        const e = epoch;
        setRows(key, { ...held, turning: true });
        // A new query, the page closing, or the group gone from the page: nothing to land on.
        const current = () => (e === epoch ? get().rows.get(key) : undefined);
        await inTurn(key, async () => {
          const from = current();
          if (from === undefined) return;
          const target = Math.max(0, from.page + step);
          try {
            const read = await readThrough(
              (limit, before) => fetchRows(group, limit, before),
              rowsThrough(target),
              ROWS_MAX,
              from,
            );
            const now = current();
            if (now === undefined) return;
            // What changed meanwhile (rows acted on, a run state) stands; the rows read go below it.
            const landed = {
              sessions: joinBelow(now.sessions, read.sessions.slice(from.sessions.length)),
              hasMore: read.hasMore,
            };
            setRows(key, { ...now, ...landed, page: settlePage(target, landed), turning: false });
          } catch (err) {
            const now = current();
            if (now === undefined) return;
            setRows(key, { ...now, turning: false });
            onError(apiErrorText(err), err);
          }
        });
      },

      toggle: (key, sessionId) => {
        const { picked, wholes } = get().selection;
        const whole = wholes.get(key);
        if (whole !== undefined) {
          // A row of a whole group is unticked by leaving it out, and ticked again by taking it back.
          const excluded = new Set(whole.excluded);
          if (excluded.has(sessionId)) excluded.delete(sessionId);
          else excluded.add(sessionId);
          const next = new Map(wholes);
          // Every row unticked: nothing of the group is chosen any more.
          if (excluded.size >= whole.count) next.delete(key);
          else next.set(key, { ...whole, excluded });
          set({ selection: { picked, wholes: next } });
          return;
        }
        const next = new Map(picked);
        if (!next.delete(sessionId)) {
          const rows = get().rows.get(key) ?? NO_ROWS;
          const row = rows.sessions.find((s) => s.sessionId === sessionId);
          const until = row && rowTime(rows, row);
          if (until === undefined) return;
          next.set(sessionId, { until, lastActiveAt: row!.lastActiveAt });
        }
        set({ selection: { picked: next, wholes } });
      },

      toggleGroup: (key) => {
        const state = get();
        const group = state.groups?.find((g) => groupKey(g) === key);
        if (group === undefined || state.asOf === null) return;
        // The group's rows picked one by one are folded into the whole group, or dropped with it.
        const held = new Set((state.rows.get(key)?.sessions ?? []).map((s) => s.sessionId));
        const picked = new Map([...state.selection.picked].filter(([id]) => !held.has(id)));
        const wholes = new Map(state.selection.wholes);
        if (wholeGroupChosen(state, group)) wholes.delete(key);
        else {
          // A machine's group was counted by the machine's clock: its batch is pinned to that. Rows
          // on screen that are older than the count say no more than they did then.
          const counted = group.asOf ?? state.asOf;
          const shown = state.rows.get(key)?.asOf ?? counted;
          wholes.set(key, {
            projectId: group.projectId,
            workspace: group.workspace,
            ...(group.machineId !== undefined ? { machineId: group.machineId } : {}),
            until: Date.parse(shown) < Date.parse(counted) ? shown : counted,
            count: group.count,
            excluded: new Set(),
          });
        }
        set({ selection: { picked, wholes } });
      },

      clearSelection: () => set({ selection: NO_SELECTION }),

      unarchive: (target) => act(target, (batch) => api.unarchiveSessions(batch), "unarchive"),

      // A delete that left files on disk names them; the Sessions are deleted either way.
      remove: (target) =>
        act(
          target,
          async (batch) => {
            const answer = await api.deleteSessions(batch);
            showDeletionLeftovers("session", answer);
            return answer;
          },
          "delete",
        ),

      stop: () => {
        const { run } = get();
        if (run !== null) set({ run: { ...run, stopping: true } });
      },

      noteEvent: (ev) => {
        // A machine's own run state arrives wrapped, and redraws its row the same way.
        const said = ev.type === "machine_event" ? ev.event : ev;
        if (said.type === "session_state") {
          patchRow(said.sessionId, { status: said.state });
          return;
        }
        if (said.type === "session_approvals") {
          patchRow(said.sessionId, { pendingApprovalCount: said.count });
          return;
        }
        if (said.type === "session_background") {
          const { processes, subagents } = said;
          patchRow(said.sessionId, { backgroundTasks: { processes, subagents } });
          return;
        }
        if (!touchesArchive(ev) || refreshTimer !== null) return;
        refreshTimer = setTimeout(() => {
          refreshTimer = null;
          // An action in flight refreshes when it settles.
          if (!get().busy) void get().refresh();
        }, ARCHIVE_REFRESH_DELAY_MS);
      },

      dispose: () => {
        gen += 1;
        epoch += 1;
        if (refreshTimer !== null) clearTimeout(refreshTimer);
        refreshTimer = null;
      },
    };
  });
}

export type ArchiveStore = ReturnType<typeof createArchiveStore>;
