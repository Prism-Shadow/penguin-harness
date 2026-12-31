/**
 * The archive page's state (Settings › Archived chats): the groups the server counts, the rows
 * each shown group has loaded, the selection, and the actions that move Sessions out of the
 * archive: unarchive, which returns them to the sidebar, and delete.
 *
 * - The groups come first, then each shown group's first page (archived-sessions-paging.ts). One
 *   group's reads go one after another; a new query or filter starts everything over.
 * - Rows are chosen one by one, and groups whole: every Session the group's count saw, loaded or
 *   not, but the rows unticked since. Both carry the time they were read at, so an action touches
 *   no Session archived, created or used after that.
 * - An action takes its rows off the page at once, then reads all that is shown again, so what is
 *   left is the server's word.
 * - A Session archived, unarchived or deleted elsewhere refreshes the page, debounced; a run
 *   starting or settling redraws its row in place.
 */
import { createStore } from "zustand/vanilla";
import type {
  ArchivedSessionGroup,
  ArchivedSessionGroupsResponse,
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
  readThrough,
  rowsThrough,
  settlePage,
} from "./archived-sessions-paging";
import {
  NO_ROWS,
  NO_SELECTION,
  groupKey,
  groupOrder,
  onMachine,
  rowTime,
  runningPicks,
  runsSomething,
  targetCount,
  usedSinceAsked,
  wholeGroupChosen,
  type ArchiveFilters,
  type ArchiveState,
  type ArchiveTarget,
  type GroupRows,
  type Stops,
  type WholeGroup,
} from "./archived-sessions-model";

export * from "./archived-sessions-model";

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
        ...onMachine(group.machineId),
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
     * Reads the groups, then their rows. This server's come first and are on the page at once: a
     * machine that answers nothing must not keep them off it. Until the machines' answer lands, a
     * refresh keeps the machine groups it showed.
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
        { ids: string[]; machineId?: string; until?: string } & Stops
      >();
      if (target.kind === "ids") {
        const { ids, machineId } = target;
        // Unarchiving loses nothing: it takes no time.
        together.set("", action === "delete" ? target : { ids, ...onMachine(machineId) });
      } else {
        const held = machinesOfHeld();
        const running = action === "delete" ? runningPicks(get()) : undefined;
        for (const [id, row] of get().selection.picked) {
          const machineId = held.get(id);
          const until = action === "delete" ? row.until : undefined;
          const stopRunning = running?.has(id);
          const key = `${machineId ?? ""} ${until ?? ""} ${stopRunning ? "stop" : ""}`;
          const batch = together.get(key) ?? {
            ids: [],
            ...(until !== undefined ? { until } : {}),
            ...(stopRunning ? { stopRunning } : {}),
            ...onMachine(machineId),
          };
          batch.ids.push(id);
          together.set(key, batch);
        }
      }
      const size = action === "delete" ? DELETE_BATCH : BATCH_MAX;
      const out: ArchivedSessionsBatch[] = [];
      for (const { ids, until, evenInUse, stopRunning, machineId } of together.values()) {
        for (let i = 0; i < ids.length; i += size) {
          out.push({
            sessionIds: ids.slice(i, i + size),
            ...(until !== undefined ? { until } : {}),
            ...(evenInUse === true ? { evenInUse } : {}),
            ...(stopRunning === true ? { stopRunning } : {}),
            ...onMachine(machineId),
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
          ...onMachine(whole.machineId),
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
        ...onMachine(machineId),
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
      const kept = new Set(usedSinceAsked(get(), target));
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

      refresh: read,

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
          next.set(sessionId, {
            until,
            lastActiveAt: row!.lastActiveAt,
            runs: runsSomething(row!),
          });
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
            ...onMachine(group.machineId),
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
