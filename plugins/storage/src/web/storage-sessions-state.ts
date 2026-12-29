/**
 * The conversation list behind Clean up old chats and Manage chats (Settings › Storage): the
 * Sessions of the Projects the user can open, by size or by last activity, the choice, and the
 * delete — the archive page's batch delete, the one way a Session is deleted.
 *
 * - The list is read for the filters (an Agent, archived or not, last active more than N days
 *   ago, the order); only the newest read lands, and the rows shown stay until it does. The
 *   server lists at most 500 and says when more matched.
 * - A running Session is listed but cannot be chosen. A read that opens with everything chosen
 *   (Clean up old chats) chooses every row but those. A tick is about the row as it stood: it
 *   carries the time that row was read, whatever is read later, and a read that finds the row used,
 *   archived or unarchived since, running, or not listed any more, drops it.
 * - Deleting sends exactly the chosen ids, at most 500 per request (the route's cap), with the time
 *   of their ticks, those of one time together: the server keeps a Session used since. What was sent
 *   is off the list at once, then the list is read again. A server too old to say when it read the
 *   list can't tell, so nothing is deleted there.
 *
 * A vanilla store, so the dialog's behaviour runs in Node against the fetch fake.
 */
import { createStore } from "zustand/vanilla";
import type {
  StorageSessionListing,
  StorageSessionRow,
  StorageSessionSort,
  StorageSessionsResponse,
} from "../types";
import { ApiError, apiErrorText } from "@prismshadow/penguin-web-plugin";
import * as api from "./api";

/** Ids one batch request may name (the route's own cap). */
const BATCH_MAX = 500;

export interface SessionFilters {
  /** One Agent of one Project; null for every Agent. */
  agent: { projectId: string; agentId: string } | null;
  listing: StorageSessionListing;
  /** Last active more than this many days ago; null for any time. */
  olderThanDays: number | null;
  sort: StorageSessionSort;
}

/** Every Session, largest first: Manage chats as it opens. */
export const ALL_SESSIONS: SessionFilters = {
  agent: null,
  listing: "all",
  olderThanDays: null,
  sort: "size",
};

/** Archived and idle for a month, everything chosen: Clean up old chats as it opens. */
export const OLD_SESSIONS: SessionFilters = {
  agent: null,
  listing: "archived",
  olderThanDays: 30,
  sort: "size",
};

export interface SessionsState {
  filters: SessionFilters;
  /** The last answer; null until the first one. */
  list: StorageSessionsResponse | null;
  loading: boolean;
  /** Why the last read failed; null when it did not. */
  error: string | null;
  /** The chosen Sessions, by id. */
  selected: ReadonlySet<string>;
  /** A delete is on its way. */
  busy: boolean;
}

export interface SessionsStoreState extends SessionsState {
  /** Reads the list for `filters`; `chooseAll` chooses every row that can be chosen once it lands. */
  load: (filters: SessionFilters, options?: { chooseAll?: boolean }) => Promise<void>;
  /** Sets the choice; a running Session is never in it. */
  setSelected: (next: ReadonlySet<string>) => void;
  /** Deletes the chosen Sessions not used since they were ticked; null when nothing went. */
  remove: () => Promise<Removed | null>;
  /** Drops the answers still on their way (the dialog is closing). */
  dispose: () => void;
}

/** What a delete did. */
export interface Removed {
  deleted: number;
  /** Left alone: used, archived or unarchived after the tick, or in use. */
  kept: number;
}

/** A Session's size on the page: its Trace and, once measured, its scratchpad. */
export function sessionBytes(row: StorageSessionRow): number {
  return row.traceBytes + (row.scratchpadBytes ?? 0);
}

/** The chosen rows of the list on screen. */
export function chosenSessions(state: SessionsState): StorageSessionRow[] {
  return (state.list?.sessions ?? []).filter((row) => state.selected.has(row.sessionId));
}

/** A tick: the row it was set on, and when that row was read. */
interface Tick {
  row: StorageSessionRow;
  until: string;
}

/** Whether a row reads as it did when it was ticked. */
const unchanged = (row: StorageSessionRow, ticked: StorageSessionRow) =>
  !row.running && row.lastActiveAt === ticked.lastActiveAt && row.archived === ticked.archived;

export function createSessionsStore(
  /** `mayGoOn`: nobody knows how far the delete came, or whether the server still goes on. */
  onError: (message: string, error: unknown, mayGoOn: boolean) => void = () => undefined,
) {
  let gen = 0;
  /** The ticks behind `selected`, by id. */
  const ticks = new Map<string, Tick>();
  return createStore<SessionsStoreState>((set, get) => {
    /** Drops the ticks that `stays` refuses; answers the choice that is left. */
    const choice = (stays: (id: string, tick: Tick) => boolean): ReadonlySet<string> => {
      for (const [id, tick] of ticks) if (!stays(id, tick)) ticks.delete(id);
      return new Set(ticks.keys());
    };
    /** Ticks the rows of `list` that `wanted` names and that can be chosen; one ticked stays as it was. */
    const tick = (list: StorageSessionsResponse | null, wanted: (id: string) => boolean) => {
      for (const row of list?.sessions ?? []) {
        const id = row.sessionId;
        if (row.running || !wanted(id) || ticks.has(id)) continue;
        // The row can tell of activity after `asOf`: it is read a moment later.
        const { asOf } = list!;
        const until =
          asOf === undefined || Date.parse(row.lastActiveAt) > Date.parse(asOf)
            ? row.lastActiveAt
            : asOf;
        ticks.set(id, { row, until });
      }
    };

    const read = async (filters: SessionFilters, chooseAll: boolean) => {
      const g = ++gen;
      set({ filters, loading: true, error: null });
      try {
        const list = await api.listStorageSessions({
          ...(filters.agent !== null
            ? { projectId: filters.agent.projectId, agentId: filters.agent.agentId }
            : {}),
          listing: filters.listing,
          ...(filters.olderThanDays !== null ? { olderThanDays: filters.olderThanDays } : {}),
          sort: filters.sort,
        });
        if (g !== gen) return;
        const rows = new Map(list.sessions.map((row) => [row.sessionId, row]));
        if (chooseAll) tick(list, () => true);
        const selected = choice((id, ticked) => {
          const row = rows.get(id);
          return row !== undefined && unchanged(row, ticked.row);
        });
        set({ list, loading: false, selected });
      } catch (err) {
        if (g !== gen) return;
        set({ loading: false, error: apiErrorText(err) });
      }
    };

    return {
      filters: ALL_SESSIONS,
      list: null,
      loading: false,
      error: null,
      selected: new Set(),
      busy: false,

      load: (filters, options) => read(filters, options?.chooseAll === true),

      setSelected: (next) => {
        tick(get().list, (id) => next.has(id));
        set({ selected: choice((id) => next.has(id)) });
      },

      remove: async () => {
        const chosen = chosenSessions(get()).map((row) => row.sessionId);
        if (chosen.length === 0 || get().list?.asOf === undefined) return null;
        const byTime = new Map<string, string[]>();
        for (const id of chosen) {
          const { until } = ticks.get(id)!;
          byTime.set(until, [...(byTime.get(until) ?? []), id]);
        }
        set({ busy: true });
        const removed: Removed = { deleted: 0, kept: 0 };
        const gone = new Set<string>();
        try {
          for (const [until, ids] of byTime) {
            for (let i = 0; i < ids.length; i += BATCH_MAX) {
              const part = ids.slice(i, i + BATCH_MAX);
              const answer = await api.deleteSessions({ sessionIds: part, until });
              removed.deleted += answer.done;
              removed.kept += answer.kept?.length ?? 0;
              for (const id of part) gone.add(id);
            }
          }
          return removed;
        } catch (err) {
          const refused = err instanceof ApiError && err.status >= 400 && err.status < 500;
          onError(apiErrorText(err), err, !refused);
          return removed.deleted > 0 ? removed : null;
        } finally {
          // What was sent is off the list at once; the read below is the server's word on the rest.
          const list = get().list;
          if (list !== null && gone.size > 0) {
            set({
              list: { ...list, sessions: list.sessions.filter((row) => !gone.has(row.sessionId)) },
              selected: choice((id) => !gone.has(id)),
            });
          }
          set({ busy: false });
          await read(get().filters, false);
        }
      },

      dispose: () => {
        gen += 1;
      },
    };
  });
}

export type SessionsStore = ReturnType<typeof createSessionsStore>;
