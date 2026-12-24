/**
 * The conversation list behind Clean up old chats and Manage chats (Settings › Storage): the
 * Sessions of the Projects the user can open, by size or by last activity, the choice, and the
 * delete — the archive page's batch delete, the one way a Session is deleted.
 *
 * - The list is read for the filters (an Agent, archived or not, last active more than N days
 *   ago, the order); only the newest read lands, and the rows shown stay until it does. The
 *   server lists at most 500 and says when more matched.
 * - Nothing is chosen until the person chooses it: a delete here is for good. A running Session is
 *   listed but cannot be chosen. A read again keeps the choice on the rows it still lists that are
 *   not running, and drops the rest.
 * - What a delete is asked about is fixed when it is asked (`ask`): the ids, their size and when the
 *   list was read. There is nothing to ask while a list is on its way or could not be read.
 * - Deleting sends exactly those ids, at most 500 per request (the route's cap), takes them off the
 *   list at once, then reads it again; it is busy until that has landed.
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
  /** A delete is on its way. */
  busy: boolean;
}

/** What the person is asked to delete, as it stood when they were asked. */
export interface AskedDelete {
  ids: readonly string[];
  bytes: number;
  /** When the list they were chosen from was read. */
  until: string | undefined;
}

/** What a delete did, in full: one message says all of it. */
export interface RemoveOutcome {
  deleted: number;
  /** Used again since they were listed, and left alone. */
  kept: number;
  /** Not there any more: deleted elsewhere meanwhile. */
  gone: number;
  /** Still there: the server could not delete them. */
  failed: number;
  /** Why the rest was not deleted, when a request failed. */
  failure?: {
    reason: string;
    error: unknown;
    /** The request broke off without a refusal: some of what it named may be gone. */
    unsure: boolean;
  };
}

export interface SessionsStoreState extends SessionsState {
  /** Reads the list for `filters`. */
  load: (filters: SessionFilters) => Promise<void>;
  /** Sets the choice; a running Session is never in it. */
  setSelected: (next: ReadonlySet<string>) => void;
  /** The chosen Sessions, to be asked about; null when none is chosen or the list is not there. */
  ask: () => AskedDelete | null;
  /** Deletes those of `asked` that nobody used since they were listed. */
  remove: (asked: AskedDelete) => Promise<RemoveOutcome>;
  /** Drops the answers still on their way (the dialog is closing). */
  dispose: () => void;
}

/** A Session's size on the page: its Trace and, once measured, its scratchpad. */
export function sessionBytes(row: StorageSessionRow): number {
  return row.traceBytes + (row.scratchpadBytes ?? 0);
}

/** The chosen rows of the list on screen. */
export function chosenSessions(state: SessionsState): StorageSessionRow[] {
  return (state.list?.sessions ?? []).filter((row) => state.selected.has(row.sessionId));
}

/** The choice kept to the rows of `rows` that can be chosen. */
const choosable = (rows: readonly StorageSessionRow[], wanted: (id: string) => boolean) =>
  new Set(rows.filter((row) => !row.running && wanted(row.sessionId)).map((row) => row.sessionId));

export function createSessionsStore() {
  let gen = 0;
  return createStore<SessionsStoreState>((set, get) => {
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
        const { selected } = get();
        set({
          list,
          loading: false,
          selected: choosable(list.sessions, (id) => selected.has(id)),
        });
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

      load: read,

      setSelected: (next) =>
        set({ selected: choosable(get().list?.sessions ?? [], (id) => next.has(id)) }),

      ask: () => {
        const { list, loading, error } = get();
        const rows = chosenSessions(get());
        if (list === null || loading || error !== null || rows.length === 0) return null;
        return {
          ids: rows.map((row) => row.sessionId),
          bytes: rows.reduce((n, row) => n + sessionBytes(row), 0),
          until: list.asOf,
        };
      },

      remove: async ({ ids, until }) => {
        set({ busy: true });
        const outcome: RemoveOutcome = { deleted: 0, kept: 0, gone: 0, failed: 0 };
        const sent = new Set<string>();
        try {
          for (let i = 0; i < ids.length; i += BATCH_MAX) {
            const part = ids.slice(i, i + BATCH_MAX);
            const answer = await api.deleteSessions({
              sessionIds: part,
              ...(until !== undefined ? { until } : {}),
            });
            outcome.deleted += answer.done;
            outcome.kept += answer.kept?.length ?? 0;
            outcome.gone += answer.missing.length;
            outcome.failed += answer.failed?.length ?? 0;
            for (const id of part) sent.add(id);
          }
          return outcome;
        } catch (err) {
          const refused = err instanceof ApiError && err.status >= 400 && err.status < 500;
          return {
            ...outcome,
            failure: { reason: apiErrorText(err), error: err, unsure: !refused },
          };
        } finally {
          // What was sent is off the list at once; the read below is the server's word on the rest,
          // and brings back a chat that was kept, no longer chosen.
          const list = get().list;
          if (list !== null && sent.size > 0) {
            set({
              list: { ...list, sessions: list.sessions.filter((row) => !sent.has(row.sessionId)) },
              selected: new Set([...get().selected].filter((id) => !sent.has(id))),
            });
          }
          await read(get().filters);
          set({ busy: false });
        }
      },

      dispose: () => {
        gen += 1;
      },
    };
  });
}

export type SessionsStore = ReturnType<typeof createSessionsStore>;
