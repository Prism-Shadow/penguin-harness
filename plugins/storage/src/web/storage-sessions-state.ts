/**
 * The conversation list behind Clean up old chats and Manage chats (Settings › Storage): the
 * Sessions of the Projects the user can open, by size or by last activity, the choice, and the
 * delete — the archive page's batch delete, the one way a Session is deleted.
 *
 * - The list is read for the filters (an Agent, archived or not, last active more than N days
 *   ago, the order); only the newest read lands, and the rows shown stay until it does. The
 *   server lists at most 500 and says when more matched.
 * - Nothing is chosen until the person chooses it: a delete here is for good. A running Session is
 *   listed but cannot be chosen. A tick is about the row as it stood: it carries the time that row
 *   was read, whatever is read later, and a read that finds the row used, archived or unarchived
 *   since, running, or not listed any more, drops it.
 * - What a delete is asked about is fixed when it is asked (`ask`): the ids, each with the time of its
 *   tick, and their size. There is nothing to ask while a list is on its way or could not be read,
 *   or when the server is too old to say when it was.
 * - Deleting sends exactly those ids, a few at a time: each request is answered long before the
 *   page would give up on it, `run` counts what is done, and `stop` ends it at the next request.
 *   What was answered for leaves the list; what was not sent stays, still chosen. A request without
 *   an answer ends the run, and what it named is no longer chosen: the server may be at it yet.
 * - The run is the store's, not the page's: it goes on when the reader leaves, and `remove` ends
 *   with the last answer, before the list is read again, so its message is never late.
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

/**
 * Ids one request names. The route takes 500, but a call unanswered for 20 s is given up on, and a
 * chat with a large Trace can take the server a second or more.
 */
export const BATCH_MAX = 10;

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

/** Idle for a month, archived or not: Clean up old chats as it opens. */
export const OLD_SESSIONS: SessionFilters = {
  agent: null,
  listing: "all",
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
  /** What is, or was last, asked about. */
  asked: AskedDelete | null;
  /** The delete under way; null when none is. */
  run: DeleteRun | null;
  /** What the last delete came to, until the next is asked about. */
  ended: RemoveOutcome | null;
  /** The review is on screen: it says itself how a delete ended. */
  onScreen: boolean;
}

export interface DeleteRun {
  /** How many of the ids asked about the server has answered for. */
  done: number;
  /** It ends with the request now on its way. */
  stopping: boolean;
}

/** What the person is asked to delete, as it stood when they were asked. */
export interface AskedDelete {
  /** Those with one `until` together, so that a request can name it. */
  ids: readonly string[];
  bytes: number;
  /** For each id, when the row that was ticked was read: used after that, it stays. */
  until: ReadonlyMap<string, string>;
}

/** A tick: the row it was set on, and when that row was read. */
interface Tick {
  row: StorageSessionRow;
  until: string;
}

/** What a delete did, in full: one message says all of it. */
export interface RemoveOutcome {
  deleted: number;
  /** Used, archived or unarchived since they were ticked, and left alone. */
  kept: number;
  /** Not there any more: deleted elsewhere meanwhile. */
  gone: number;
  /** Still there: the server could not delete them. */
  failed: number;
  /** Sent without an answer coming back: they may be gone. */
  unsure: number;
  /** Never sent: stopped, or a request failed before their turn. */
  left: number;
  /** Why the rest was not deleted, when a request failed. */
  failure?: { reason: string; error: unknown };
}

export interface SessionsStoreState extends SessionsState {
  /** Reads the list for `filters`. */
  load: (filters: SessionFilters) => Promise<void>;
  /** Sets the choice; a running Session is never in it. */
  setSelected: (next: ReadonlySet<string>) => void;
  /** The chosen Sessions, to be asked about; null when none is chosen or the list is not there. */
  ask: () => AskedDelete | null;
  /** Deletes those of `asked` that nobody used since they were ticked. */
  remove: (asked: AskedDelete) => Promise<RemoveOutcome>;
  /** Ends the delete under way once the request on its way is answered. */
  stop: () => void;
  /** The review came on screen; gives back what to call when it leaves, which drops the reads. */
  show: () => () => void;
}

/** A Session's size on the page: its Trace and, once measured, its scratchpad. */
export function sessionBytes(row: StorageSessionRow): number {
  return row.traceBytes + (row.scratchpadBytes ?? 0);
}

/** The chosen rows of the list on screen. */
export function chosenSessions(state: SessionsState): StorageSessionRow[] {
  return (state.list?.sessions ?? []).filter((row) => state.selected.has(row.sessionId));
}

/** Whether a row reads as it did when it was ticked. */
const unchanged = (row: StorageSessionRow, ticked: StorageSessionRow) =>
  !row.running && row.lastActiveAt === ticked.lastActiveAt && row.archived === ticked.archived;

export function createSessionsStore() {
  let gen = 0;
  /** The ticks behind `selected`, by id. */
  const ticks = new Map<string, Tick>();
  return createStore<SessionsStoreState>((set, get) => {
    /** Drops the ticks that `stays` refuses; answers the choice that is left. */
    const choice = (stays: (id: string, tick: Tick) => boolean): ReadonlySet<string> => {
      for (const [id, tick] of ticks) if (!stays(id, tick)) ticks.delete(id);
      return new Set(ticks.keys());
    };

    const read = async (filters: SessionFilters) => {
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
        const selected = choice((id, tick) => {
          const row = rows.get(id);
          return row !== undefined && unchanged(row, tick.row);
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
      asked: null,
      run: null,
      ended: null,
      onScreen: false,

      load: read,

      setSelected: (next) => {
        const { list } = get();
        for (const row of list?.sessions ?? []) {
          const id = row.sessionId;
          if (row.running || !next.has(id) || ticks.has(id)) continue;
          // The row can tell of activity after `asOf`: it is read a moment later.
          const { asOf } = list!;
          const until =
            asOf === undefined || Date.parse(row.lastActiveAt) > Date.parse(asOf)
              ? row.lastActiveAt
              : asOf;
          ticks.set(id, { row, until });
        }
        set({ selected: choice((id) => next.has(id)) });
      },

      ask: () => {
        const { list, loading, error } = get();
        const rows = chosenSessions(get());
        if (list === null || loading || error !== null || rows.length === 0) return null;
        if (list.asOf === undefined) return null;
        const until = new Map(rows.map(({ sessionId: id }) => [id, ticks.get(id)!.until]));
        const times = [...new Set(until.values())];
        const asked: AskedDelete = {
          ids: times.flatMap((time) => [...until.keys()].filter((id) => until.get(id) === time)),
          bytes: rows.reduce((n, row) => n + sessionBytes(row), 0),
          until,
        };
        set({ asked, ended: null });
        return asked;
      },

      remove: async (asked) => {
        const { ids, until } = asked;
        set({ asked, ended: null, run: { done: 0, stopping: false } });
        const outcome: RemoveOutcome = {
          deleted: 0,
          kept: 0,
          gone: 0,
          failed: 0,
          unsure: 0,
          left: 0,
        };
        let done = 0;
        while (done < ids.length && get().run?.stopping !== true) {
          const time = until.get(ids[done]!)!;
          const part = ids.slice(done, done + BATCH_MAX).filter((id) => until.get(id) === time);
          try {
            const answer = await api.deleteSessions({ sessionIds: part, until: time });
            outcome.deleted += answer.done;
            outcome.kept += answer.kept?.length ?? 0;
            outcome.gone += answer.missing.length;
            outcome.failed += answer.failed?.length ?? 0;
            done += part.length;
            set({ run: { done, stopping: get().run?.stopping === true } });
          } catch (err) {
            const refused = err instanceof ApiError && err.status >= 400 && err.status < 500;
            if (!refused) outcome.unsure = part.length;
            outcome.failure = { reason: apiErrorText(err), error: err };
            break;
          }
        }
        outcome.left = ids.length - done - outcome.unsure;
        // What was answered for is off the list at once; the read is the server's word on the rest,
        // and brings back a chat that was kept, no longer chosen.
        const answered = new Set(ids.slice(0, done));
        const sent = new Set(ids.slice(0, done + outcome.unsure));
        const { list, filters } = get();
        set({
          run: null,
          ended: outcome,
          list: list && {
            ...list,
            sessions: list.sessions.filter((row) => !answered.has(row.sessionId)),
          },
          selected: choice((id) => !sent.has(id)),
        });
        void read(filters);
        return outcome;
      },

      stop: () => {
        const { run } = get();
        if (run !== null) set({ run: { ...run, stopping: true } });
      },

      show: () => {
        set({ onScreen: true });
        return () => {
          gen += 1;
          set({ onScreen: false });
        };
      },
    };
  });
}

export type SessionsStore = ReturnType<typeof createSessionsStore>;
