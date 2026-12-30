/**
 * The conversations of the current Project, of all its Agents and on all its machines, in one store
 * a window. The sidebar's rows come from pages (session-pages.ts); between them the server's events
 * move the rows. Two more kinds of row are held that the sidebar does not draw (isSidebarRow): the
 * one the chat page shows, whatever list it is in, so that its writes reach it, and the person's
 * archived conversations with a run going on, since what they ask must be seen.
 */
import type {
  SessionCategory,
  SessionCategoryCounts,
  SessionInfo,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import { createStore } from "zustand/vanilla";
import { ApiError } from "../api/client";
import * as api from "../api/endpoints";
import { cachedMachineSessions, rememberMachineSessions } from "../lib/machine-cache";
import { forgetSessionUploads } from "../lib/draft-uploads";
import { isCurrentProject, ofProject } from "../lib/project-scope";
import { AWAY_GRACE_MS, unlessServerAway } from "../lib/server-reach";
import {
  SIDEBAR_PAGE_SIZE,
  activityKeyOf,
  compareActivityDesc,
  isOrgSession,
  isOwnArchived,
  isSidebarRow,
  matchesSessionQuery,
  sessionCategory,
  splitPage,
  workspaceGroupKey,
  type ActivityKey,
  type StreamPosition,
} from "../lib/session-grouping";
import { machineForSession, rememberSessionMachine } from "../lib/session-machines";
import { RUN_FIELDS, heardOf, newest, question } from "../lib/session-news";
import { noteRunEnded } from "../lib/session-seen";
import { machineRests } from "./machine-rest";
import {
  REST_PAGE_SIZE,
  askFirstPages,
  askPages,
  listFrom,
  pageKey,
  scopeOf,
  sourcesFor,
  streamOf,
  unansweredHere,
  type PageAnswer,
  type Source,
  type Stream,
  type StreamAsk,
} from "./session-pages";
import type {
  ListedRows,
  ListingChange,
  LiveRowFields,
  SearchOutcome,
  SessionsStoreState,
} from "./sessions-types";

/** A reload this server answered nothing to is tried again, later each time up to the most. */
const RELOAD_RETRY_MIN_MS = 2_000;
const RELOAD_RETRY_MAX_MS = 30_000;
/** The same while there is no list at all: the page waits for nothing else. */
const RELOAD_MISSING_MAX_MS = 10_000;
/** How long changes to the list gather: a batch says up to 500 at once, one event each. */
export const LISTING_CHANGE_DELAY_MS = 60;
/** The most ids remembered of each kind, the oldest out first: only a very long day gets there. */
const DELETED_MAX = 500;
const IDS_MAX = 1000;

export const NOTHING_LISTED: ListedRows & Pick<SessionsStoreState, "loading" | "failure"> = {
  sessions: [],
  pageState: new Map(),
  countsByAgent: new Map(),
  workspaceCountsByAgent: new Map(),
  workspaceLatestByAgent: new Map(),
  workspaceLatestActiveByAgent: new Map(),
  loading: true,
  failure: null,
};

/** Runs `flush` once, a moment after the first call, or now. */
function soon(flush: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    clearTimeout(timer);
    timer = undefined;
    flush();
  };
  return { now, later: () => void (timer ??= setTimeout(now, LISTING_CHANGE_DELAY_MS)) };
}

export function createSessionsStore() {
  /** Counts what makes an answer on its way out of date. */
  let gen = 0;
  /** Reloads on their way: whoever makes one out of date asks again. */
  let reloading = 0;
  /** Reloads in a row that this server answered nothing to, and the one booked after them. */
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Since when the list of this context is missing. */
  let missing: { context: string; since: number } | null = null;

  /** Sessions being looked up, with the newest status heard meanwhile. */
  const adopting = new Map<
    string,
    { done: Promise<void>; latest: { status: SessionStatus; row: LiveRowFields } }
  >();
  /** Each adopted id's number: a reload that started before may lack the row, and keeps it. */
  let adoptions = 0;
  const adoptedAt = new Map<string, number>();
  /** Looked up and not of this list: not asked about again. */
  const declined = new Set<string>();
  /** Last heard to be archived: the notice of a creation that comes after that is late. */
  const putAway = new Set<string>();
  /** Streams of `wholeOf` that were read to their end for a list opened whole. */
  const whole = new Set<string>();
  let wholeOf: string | null = null;
  /** Rows only the open search holds. */
  const found = new Set<string>();
  /** For each search on its way, the ids whose listing changed since it asked. */
  const searching = new Set<Set<string>>();
  /** Active rows put in that the totals may lack; the notice of a creation says which do. */
  const uncounted = new Set<string>();
  /** The conversation the page last opened. */
  let opened: string | null = null;
  const listing = new Map<string, ListingChange>();
  const created = new Map<string, { session: SessionInfo; source: Source }>();
  const { hear, withNews } = heardOf();

  return createStore<SessionsStoreState>((set, get) => {
    const heldRow = (sessionId: string) => get().sessions.find((s) => s.sessionId === sessionId);
    const isHere = (projectId: string) => isCurrentProject(projectId, get().projectId);
    const rests = machineRests(() => void get().reload());

    /** Moves an Agent's totals with one row; one in no list was never counted. */
    const adjustCount = (session: SessionInfo, category: SessionCategory | null, by: number) => {
      if (category === null || isOrgSession(session)) return;
      const { agentId, workspace, sessionId } = session;
      const moved = (counts: SessionCategoryCounts) => ({
        ...counts,
        [category]: Math.max(0, counts[category] + by),
      });
      const { countsByAgent, workspaceCountsByAgent } = get();
      const counts = countsByAgent.get(agentId);
      if (counts) set({ countsByAgent: new Map(countsByAgent).set(agentId, moved(counts)) });
      const groups = workspaceCountsByAgent.get(agentId);
      if (!groups) return;
      const group = workspaceGroupKey(workspace, machineForSession(sessionId));
      const next = { ...groups, [group]: moved(groups[group] ?? { active: 0, archived: 0 }) };
      set({ workspaceCountsByAgent: new Map(workspaceCountsByAgent).set(agentId, next) });
    };
    const moveCount = (from: SessionInfo, to: SessionInfo) => {
      adjustCount(from, sessionCategory(from), -1);
      adjustCount(to, sessionCategory(to), 1);
    };

    /** Puts a row first. It is counted when its stream was read to the end, so it must be new. */
    const insert = (given: SessionInfo) => {
      const session = withNews(given);
      const { sessionId, agentId } = session;
      // One looked up for the Project just left is not this list's.
      if (!ofProject(session, get().projectId)) return;
      if (heldRow(sessionId) === undefined && sessionCategory(session) === "active") {
        const read = get().pageState.get(pageKey(agentId, "", machineForSession(sessionId)));
        if (read?.hasMore === false) adjustCount(session, "active", 1);
        else uncounted.add(sessionId);
      }
      set({ sessions: [session, ...get().sessions.filter((s) => s.sessionId !== sessionId)] });
    };

    /** Changes one held row; nothing is drawn for one that is not held, or stays as it is. */
    const change = (
      sessionId: string,
      to: (row: SessionInfo) => SessionInfo,
      rest?: Partial<SessionsStoreState>,
    ) => {
      const row = heldRow(sessionId);
      const next = row && to(row);
      if (next === row) {
        if (rest) set(rest);
      } else set({ ...rest, sessions: get().sessions.map((s) => (s === row ? next! : s)) });
    };

    /** Whether some page of this list is asked about the Agent; else it has no group to show in. */
    const isListed = (agentId: string, source: Source) =>
      get().agentIds.includes(agentId) ||
      (source !== null && (get().agentIdsByMachine[source] ?? []).includes(agentId));

    const joinCreated = (given: SessionInfo, source: Source, readAgain: () => void) => {
      const { sessionId, agentId, workspace, createdAt } = given;
      const { projectId, deletedSessionIds } = get();
      // The row is as it was made: whatever was heard of it is newer, also what came before.
      const session = withNews(given, { asked: 0, sets: [] });
      if (!ofProject(session, projectId) || !isSidebarRow(session)) return;
      if (putAway.has(sessionId) || deletedSessionIds.has(sessionId)) return;
      if (listing.get(sessionId)?.kind === "deleted" || !isListed(agentId, source)) return;
      // A reload on its way may have been read before this.
      if (reloading > 0) readAgain();
      if (get().loading) return;
      rememberSessionMachine(sessionId, source);
      declined.delete(sessionId);
      // One held already was made in this window, or its notice came before.
      if (heldRow(sessionId) === undefined) {
        insert(session);
        if (source !== null)
          rememberMachineSessions(projectId!, source, [
            session,
            ...cachedMachineSessions(projectId!, source).filter((s) => s.sessionId !== sessionId),
          ]);
      }
      // Below where its stream was read to, that answer had it and counted it.
      const read = get().pageState.get(pageKey(agentId, "", source));
      if (uncounted.delete(sessionId) && read !== undefined)
        if (read.cursor === null || compareActivityDesc(given, read.cursor) < 0)
          adjustCount(session, "active", 1);
      const group = workspaceGroupKey(workspace, machineForSession(sessionId));
      const stamped = (byAgent: ListedRows["workspaceLatestByAgent"]) => {
        const groups = byAgent.get(agentId);
        if ((groups?.[group] ?? "") >= createdAt) return byAgent;
        return new Map(byAgent).set(agentId, { ...groups, [group]: createdAt });
      };
      set({
        workspaceLatestByAgent: stamped(get().workspaceLatestByAgent),
        workspaceLatestActiveByAgent: stamped(get().workspaceLatestActiveByAgent),
      });
    };
    /**
     * A chat mostly starts as it is made: its status comes right behind and brings this with it, so
     * its row is drawn once, running from the start.
     */
    const flushCreated = soon(() => {
      const joining = [...created.values()];
      created.clear();
      let asked = false;
      const readAgain = () => {
        if (!asked) void get().reload();
        asked = true;
      };
      for (const { session, source } of joining) joinCreated(session, source, readAgain);
    });

    const withDeleted = (ids: readonly string[]) => {
      const next = new Set(get().deletedSessionIds);
      for (const id of ids) newest(next, id, DELETED_MAX);
      return next;
    };
    const flushListing = soon(() => {
      const changes = [...listing.values()];
      listing.clear();
      for (const changed of searching) for (const { sessionId } of changes) changed.add(sessionId);
      let rows = get().sessions;
      const gone: string[] = [];
      let readAgain = false;
      for (const { kind, sessionId, projectId } of changes) {
        const row = rows.find((s) => s.sessionId === sessionId);
        if (kind === "deleted") {
          gone.push(sessionId);
          if (row === undefined) continue;
          adjustCount(row, sessionCategory(row), -1);
          rows = rows.filter((s) => s !== row);
          continue;
        }
        const archived = kind === "archived";
        // It may have been looked up, and declined, while it was archived.
        if (!archived) declined.delete(sessionId);
        // Not held: only a fetch knows its place, or what its group's count is now.
        if (row === undefined) readAgain ||= projectId === get().projectId;
        else if (row.archived !== archived) {
          const next = { ...row, archived };
          moveCount(row, next);
          rows = rows.map((s) => (s === row ? next : s));
        }
      }
      // A reload on its way was read before this: its rows, and its totals, still have what went.
      if (rows !== get().sessions || (gone.length > 0 && reloading > 0)) {
        gen += 1;
        readAgain ||= reloading > 0;
      }
      set({
        sessions: rows,
        ...(gone.length > 0 ? { deletedSessionIds: withDeleted(gone) } : {}),
      });
      if (readAgain) void get().reload();
    });

    const wholeStreams = (projectId: string) => {
      if (wholeOf !== projectId) whole.clear();
      wholeOf = projectId;
      return whole;
    };

    /**
     * One page of every stream asked for, below where it was read to. A group's first page goes on
     * from its Agent's whole stream, whose rows of that folder are the first of the group's; when
     * that one is at its end, so is the group, without a request.
     *
     * "dropped": a reload or another Project replaced the list the page was read for.
     */
    const readPages = async (
      asks: readonly StreamAsk[],
      size = SIDEBAR_PAGE_SIZE,
    ): Promise<"done" | "more" | "unanswered" | "dropped"> => {
      const { projectId, machineIds, pageState, countsByAgent } = get();
      if (!projectId) return "done";
      const targets = new Map<Source, (Stream & { before: ActivityKey | null })[]>();
      const read = new Map<string, StreamPosition>();
      for (const { agentIds, workspaceGroup } of asks) {
        const scope = scopeOf(workspaceGroup);
        for (const agentId of new Set(agentIds))
          for (const source of sourcesFor(machineIds, workspaceGroup)) {
            const key = pageKey(agentId, scope, source);
            const own = pageState.get(key);
            const from = own ?? pageState.get(pageKey(agentId, "", source));
            if (from?.hasMore === false) {
              if (own === undefined) read.set(key, from);
              continue;
            }
            // Nothing read of the Agent at all: its total says whether to ask.
            if (own === undefined && scope === "" && !countsByAgent.get(agentId)?.active) continue;
            const target = { agentId, scope, source, before: from?.cursor ?? null };
            targets.set(source, [...(targets.get(source) ?? []), target]);
          }
      }
      if (targets.size === 0 && read.size === 0) return "done";
      const g = gen;
      const asking = question();
      const answers = await Promise.all(
        [...targets].map(async ([source, wanted]) => {
          const results = await askPages(
            projectId,
            source,
            wanted.map((want) => ({ ...want, size })),
          ).catch(() => []);
          return wanted.map((target, i) => ({ target, result: results[i] }));
        }),
      );
      if (g !== gen || !isHere(projectId)) return "dropped";
      const seen = new Set(get().deletedSessionIds);
      for (const { sessionId } of get().sessions) seen.add(sessionId);
      const appended: SessionInfo[] = [];
      let unanswered = false;
      let more = false;
      for (const { target, result } of answers.flat()) {
        // Its state stays as it was, so the page can be asked for again.
        if (result === undefined || !result.ok) {
          unanswered ||= result?.reason !== "absent";
          continue;
        }
        const { items, hasMore } = splitPage(result.sessions, size);
        for (const row of items) {
          if (seen.has(row.sessionId)) continue;
          seen.add(row.sessionId);
          appended.push(withNews(row, asking));
          rememberSessionMachine(row.sessionId, target.source);
        }
        const last = items.at(-1);
        more ||= hasMore;
        read.set(pageKey(target.agentId, target.scope, target.source), {
          hasMore,
          cursor: last === undefined ? target.before : activityKeyOf(last),
        });
      }
      set({
        ...(appended.length > 0 ? { sessions: [...get().sessions, ...appended] } : {}),
        pageState: new Map([...get().pageState, ...read]),
      });
      return unanswered ? "unanswered" : more ? "more" : "done";
    };

    const reload = async () => {
      const { projectId, agentIds, machineIds, agentIdsByMachine } = get();
      // Nothing to ask about, and `loading` stays: nothing was loaded.
      if (!projectId || agentIds.length === 0) return;
      clearTimeout(retryTimer);
      const context = JSON.stringify([projectId, agentIds]);
      if (get().loading && missing?.context !== context)
        missing = { context, since: performance.now() };
      const g = ++gen;
      const isCurrent = () => g === gen && isHere(projectId);
      const adoptMark = adoptions;
      const asking = question();
      const { rested, probed } = rests.round(machineIds);
      const sizeOf = (key: string) =>
        wholeStreams(projectId).has(key) ? REST_PAGE_SIZE : SIDEBAR_PAGE_SIZE;

      const machines = machineIds.filter((id) => !rested.has(id) || probed.has(id));
      const groups = [...get().pageState.keys()].map(streamOf);
      /** Every stream on screen as the reload begins; one Agent's is enough for a probe. */
      const wantedOf = (source: Source) => {
        const own = source === null ? [] : (agentIdsByMachine[source] ?? []);
        const ids = [...new Set([...agentIds, ...own])];
        return (source !== null && probed.has(source) ? ids.slice(0, 1) : ids).flatMap(
          (agentId) => [
            { agentId, scope: "", size: sizeOf(pageKey(agentId, "", source)) },
            ...groups
              .filter((s) => s.agentId === agentId && s.source === source && s.scope !== "")
              .map(({ scope }) => ({
                agentId,
                scope,
                size: sizeOf(pageKey(agentId, scope, source)),
              })),
          ],
        );
      };
      const wanted = new Map([null, ...machines].map((source) => [source, wantedOf(source)]));
      const ask = (source: Source) => askFirstPages(projectId, source, wanted.get(source)!);

      const show = (answers: readonly PageAnswer[], pending: ReadonlySet<string>) => {
        const unanswered = answers.flatMap((a) =>
          a.source !== null && !a.answered ? [a.source] : [],
        );
        // A probed one is silent too: one Agent's answer is not the machine's list.
        const silent = new Set([...unanswered, ...rested, ...pending]);
        const held = get();
        const listed = listFrom(answers, held, {
          projectId,
          silent,
          pending,
          fresh: (row) => withNews(row, asking),
          keep: (row) =>
            (adoptedAt.get(row.sessionId) ?? 0) > adoptMark ||
            found.has(row.sessionId) ||
            (row.sessionId === opened && !isOrgSession(row) && sessionCategory(row) === "active"),
        });
        for (const [id, at] of adoptedAt) if (at <= adoptMark) adoptedAt.delete(id);
        uncounted.clear();
        // One that rests stays silent while it is asked again, or a page that said it is out of
        // reach would flip back to "still asking" each time.
        const asked = (id: string) => pending.has(id) && !rested.has(id);
        missing = null;
        set({
          ...listed,
          loading: false,
          failure: null,
          silentMachineIds: machineIds.filter((id) => silent.has(id) && !asked(id)),
          askingMachineIds: machineIds.filter(asked),
        });
      };

      /** This server answered nothing: what is on screen stays, and it is asked again. */
      const again = (answers: readonly PageAnswer[], unanswered: ReadonlySet<string>) => {
        const most = get().loading ? RELOAD_MISSING_MAX_MS : RELOAD_RETRY_MAX_MS;
        const delay = Math.min(most, RELOAD_RETRY_MIN_MS * 2 ** retries);
        retries += 1;
        console.warn(
          `[sessions] this server answered for none of the Agents (${[...unanswered].join(", ")}); ` +
            `the list on screen is kept and asked again in ${delay} ms`,
        );
        retryTimer = setTimeout(() => void get().reload(), delay);
        // With no list to keep, it is said once it has outlasted a hiccup.
        if (missing?.context !== context || performance.now() - missing.since < AWAY_GRACE_MS)
          return;
        const cause = answers.find((a) => a.cause !== undefined)?.cause;
        unlessServerAway(cause, () => {
          if (missing?.context === context && get().loading) set({ failure: { cause } });
        });
      };

      // This server's answer is on screen first: a machine that says nothing may hold up nothing.
      reloading += 1;
      try {
        const here = await ask(null);
        if (!isCurrent()) return;
        const unanswered = unansweredHere(here);
        if (unanswered.size === agentIds.length) return again(here, unanswered);
        retries = 0;
        show(here, new Set(machines));
        if (machines.length > 0) {
          const there = (await Promise.all(machines.map(ask))).flat();
          // Whether a machine answers is so whichever reload is the current one by now.
          for (const id of machines)
            rests.heard(
              id,
              there.some((a) => a.source === id && a.answered),
              probed.has(id),
            );
          if (!isCurrent()) return;
          show([...here, ...there], new Set());
        }
        set({ listRound: get().listRound + 1 });
      } finally {
        reloading -= 1;
      }
    };

    const searchFor = async (query: string, signal?: AbortSignal): Promise<SearchOutcome> => {
      const { projectId, agentIds, machineIds, offlineMachineIds, agentIdsByMachine } = get();
      if (!projectId || query.trim() === "") return { missing: [] };
      const isOver = () => signal?.aborted === true || !isHere(projectId);
      const missing = new Set<Source>(offlineMachineIds);
      const changed = new Set<string>();
      searching.add(changed);

      const hold = (rows: readonly SessionInfo[], source: Source) => {
        const held = new Map(get().sessions.map((s) => [s.sessionId, s]));
        const appended: SessionInfo[] = [];
        const retitled = new Map<string, SessionInfo>();
        for (const row of rows) {
          const { sessionId, title } = row;
          // The server matches an id, a path or an Agent too.
          if (!matchesSessionQuery(row, query)) continue;
          const old = held.get(sessionId);
          if (old === undefined) {
            if (get().deletedSessionIds.has(sessionId)) continue;
            if (changed.has(sessionId) || listing.has(sessionId)) continue;
            held.set(sessionId, row);
            appended.push(row);
            rememberSessionMachine(sessionId, source);
          } else if (old.title !== title) retitled.set(sessionId, { ...old, title });
          found.add(sessionId);
        }
        if (appended.length === 0 && retitled.size === 0) return;
        const known = get().sessions.map((s) => retitled.get(s.sessionId) ?? s);
        set({ sessions: [...known, ...appended] });
      };
      const askServer = async (source: Source) => {
        const own = source === null ? [] : (agentIdsByMachine[source] ?? []);
        let wanted = [...new Set([...agentIds, ...own])].map((agentId) => ({
          agentId,
          size: REST_PAGE_SIZE,
          search: query.trim(),
          before: null as ActivityKey | null,
        }));
        while (wanted.length > 0) {
          const asking = question();
          const answers = await askPages(projectId, source, wanted, signal);
          if (isOver()) return;
          const rows: SessionInfo[] = [];
          wanted = wanted.flatMap((want, i) => {
            const answer = answers[i];
            if (answer === undefined || !answer.ok) {
              if (answer?.reason !== "absent") missing.add(source);
              return [];
            }
            const { items, hasMore } = splitPage(answer.sessions, REST_PAGE_SIZE);
            rows.push(...items.map((row) => withNews(row, asking)));
            const last = items.at(-1);
            return hasMore && last !== undefined ? [{ ...want, before: activityKeyOf(last) }] : [];
          });
          hold(rows, source);
        }
      };
      await Promise.all(
        [null, ...machineIds].map(async (source) => {
          // A resting one said nothing just now, and would hold up the search.
          if (source !== null && rests.has(source)) missing.add(source);
          else
            await askServer(source).catch(() => {
              if (!isOver()) missing.add(source);
            });
        }),
      );
      searching.delete(changed);
      return { missing: [...missing] };
    };

    const adopt = async (
      sessionId: string,
      source: Source,
      entry: { latest: { status: SessionStatus; row: LiveRowFields } },
    ) => {
      const { projectId } = get();
      let fetched: SessionInfo | null = null;
      let gone = false;
      try {
        fetched = withNews((await api.getSession(sessionId, source)).session);
      } catch (err) {
        // Gone, never this server's, or refused: each is an answer. Anything else may pass.
        gone = err instanceof ApiError && (err.status === 404 || err.status === 403);
      }
      adopting.delete(sessionId);
      if (get().projectId !== projectId) return;
      // What a program opened, and a subagent, stay where they are listed.
      if (
        fetched === null ||
        fetched.projectId !== projectId ||
        !(isSidebarRow(fetched) || isOwnArchived(fetched))
      ) {
        if (fetched !== null || gone) newest(declined, sessionId, IDS_MAX);
        return;
      }
      if (!isListed(fetched.agentId, source)) return;
      if (get().deletedSessionIds.has(sessionId) || heldRow(sessionId) !== undefined) return;
      rememberSessionMachine(sessionId, source);
      insert(fetched);
      adoptedAt.set(sessionId, ++adoptions);
      const { status, row } = entry.latest;
      if (row.lastActiveAt >= fetched.lastActiveAt) get().setStatus(sessionId, status, row);
    };

    return {
      ...NOTHING_LISTED,
      projectId: null,
      agentIds: [],
      machineIds: [],
      offlineMachineIds: [],
      silentMachineIds: [],
      askingMachineIds: [],
      listRound: 0,
      agentIdsByMachine: {},
      deletedSessionIds: new Set(),
      liveStatuses: new Map(),

      reload,
      loadMoreFor: async (agentIds, workspaceGroup) => {
        await readPages([{ agentIds, workspaceGroup }]);
      },
      loadGroups: async (groups) => {
        await readPages(groups);
      },
      loadRestFor: async (agentIds, workspaceGroup) => {
        const { projectId, machineIds } = get();
        if (!projectId) return true;
        for (const source of sourcesFor(machineIds, workspaceGroup))
          for (const agentId of agentIds)
            wholeStreams(projectId).add(pageKey(agentId, scopeOf(workspaceGroup), source));
        // Each page moves its stream's cursor down, so this ends.
        for (let dropped = 0; dropped < 10;) {
          const outcome = await readPages([{ agentIds, workspaceGroup }], REST_PAGE_SIZE);
          if (outcome === "unanswered") return false;
          if (outcome === "done" || !isHere(projectId)) return true;
          if (outcome === "dropped") dropped += 1;
        }
        return false;
      },
      releaseRest: (agentIds, workspaceGroup) => {
        for (const source of sourcesFor(get().machineIds, workspaceGroup))
          for (const agentId of agentIds)
            whole.delete(pageKey(agentId, scopeOf(workspaceGroup), source));
      },
      searchFor,
      endSearch: () => found.clear(),

      add: (session) => {
        gen += 1;
        opened = session.sessionId;
        insert(session);
        if (reloading > 0) void get().reload();
      },
      addCreated: (session, source) => {
        // The list on its way may have been read before this.
        if (get().loading) return void get().reload();
        created.set(session.sessionId, { session, source });
        flushCreated.later();
      },
      adoptLiveSession: (sessionId, source, status, row) => {
        if (created.has(sessionId)) flushCreated.now();
        const running = adopting.get(sessionId);
        if (running !== undefined) {
          running.latest = { status, row };
          return running.done;
        }
        const isKnown = declined.has(sessionId) || get().deletedSessionIds.has(sessionId);
        if (get().projectId === null || isKnown || heldRow(sessionId) !== undefined)
          return Promise.resolve();
        const entry = { done: Promise.resolve(), latest: { status, row } };
        adopting.set(sessionId, entry);
        entry.done = adopt(sessionId, source, entry);
        return entry.done;
      },
      remove: (sessionId) => {
        gen += 1;
        const row = heldRow(sessionId);
        if (row) adjustCount(row, sessionCategory(row), -1);
        forgetSessionUploads(sessionId);
        // In one update: a page that sees its row go must know at once that the id is dead.
        set({
          deletedSessionIds: withDeleted([sessionId]),
          sessions: get().sessions.filter((s) => s.sessionId !== sessionId),
        });
        if (reloading > 0) void get().reload();
      },
      archiveGroup: (groupKey, kept = []) => {
        gen += 1;
        const { sessions, countsByAgent, workspaceCountsByAgent } = get();
        const inGroup = sessions.filter(
          (s) =>
            isSidebarRow(s) &&
            workspaceGroupKey(s.workspace, machineForSession(s.sessionId)) === groupKey,
        );
        const stay = inGroup.filter((s) => kept.includes(s.sessionId));
        // All of its counted share goes, loaded or not, or the counts would form the group again.
        const counts = new Map(countsByAgent);
        const groupCounts = new Map(workspaceCountsByAgent);
        for (const [agentId, groups] of workspaceCountsByAgent) {
          const share = groups[groupKey];
          if (share === undefined || !(share.active > 0)) continue;
          const active = stay.filter((s) => s.agentId === agentId).length;
          const gone = Math.max(0, share.active - active);
          const next = { active, archived: share.archived + gone };
          groupCounts.set(agentId, { ...groups, [groupKey]: next });
          const total = counts.get(agentId);
          if (total)
            counts.set(agentId, {
              active: Math.max(0, total.active - gone),
              archived: total.archived + gone,
            });
        }
        set({
          sessions: sessions.map((s) =>
            inGroup.includes(s) && !stay.includes(s) ? { ...s, archived: true } : s,
          ),
          countsByAgent: counts,
          workspaceCountsByAgent: groupCounts,
        });
        void get().reload();
      },
      replace: (given) => {
        const session = withNews(given);
        const old = heldRow(session.sessionId);
        if (old === undefined) return insert(session);
        // Only what changed: the rest may be older than the answer to another change.
        const changed = Object.entries(session).filter(
          ([name, value]) =>
            !RUN_FIELDS.has(name) &&
            JSON.stringify(value) !== JSON.stringify(old[name as keyof SessionInfo]),
        );
        hear(session.sessionId, Object.fromEntries(changed));
        const hasMoved = sessionCategory(old) !== sessionCategory(session);
        if (hasMoved) moveCount(old, session);
        change(session.sessionId, () => session);
        if (hasMoved && reloading > 0) void get().reload();
      },
      noteListingChange: (change) => {
        putAway.delete(change.sessionId);
        if (change.kind === "archived") newest(putAway, change.sessionId, IDS_MAX);
        listing.set(change.sessionId, change);
        flushListing.later();
      },

      setStatus: (sessionId, status, row) => {
        const isLive = status === "running" || status === "compacting";
        // A running Session has started a Task, and `hasTrace` never goes back: without it a first
        // run would settle into a row with no mark.
        const hasRun = isLive || row?.hasTrace === true;
        hear(sessionId, {
          status,
          ...(row !== undefined && { lastActiveAt: row.lastActiveAt }),
          ...(hasRun && { hasTrace: true }),
        });
        let rest: Partial<SessionsStoreState> | undefined;
        if (get().liveStatuses.get(sessionId) !== status) {
          const liveStatuses = new Map(get().liveStatuses);
          newest(liveStatuses, sessionId, IDS_MAX, status);
          rest = { liveStatuses };
        }
        change(
          sessionId,
          (old) => {
            const lastActiveAt = row?.lastActiveAt ?? old.lastActiveAt;
            const hasTrace = old.hasTrace || hasRun;
            if (
              old.status === status &&
              old.lastActiveAt === lastActiveAt &&
              old.hasTrace === hasTrace
            )
              return old;
            // First, and with no draw of its own: the draw for the row reads both.
            if (!isLive) noteRunEnded(sessionId, lastActiveAt);
            return { ...old, status, lastActiveAt, hasTrace };
          },
          rest,
        );
      },
      setTitle: (sessionId, title) => {
        hear(sessionId, { title });
        change(sessionId, (row) => (row.title === title ? row : { ...row, title }));
      },
      setBackgroundTasks: (sessionId, backgroundTasks) => {
        hear(sessionId, { backgroundTasks });
        change(sessionId, (row) => {
          const { backgroundTasks: old, ...rest } = row;
          if (
            old?.processes === backgroundTasks?.processes &&
            old?.subagents === backgroundTasks?.subagents
          )
            return row;
          // None is an absent field, as a fetch brings it.
          return backgroundTasks === undefined ? rest : { ...rest, backgroundTasks };
        });
      },
      setPendingApprovals: (sessionId, pendingApprovalCount) => {
        hear(sessionId, { pendingApprovalCount });
        change(sessionId, (row) =>
          row.pendingApprovalCount === pendingApprovalCount
            ? row
            : { ...row, pendingApprovalCount },
        );
      },
      setUnsaved: (sessionId, unsaved) => {
        hear(sessionId, { unsaved });
        change(sessionId, (row) => {
          const { unsaved: old, ...rest } = row;
          if (old?.reason === unsaved?.reason && old?.since === unsaved?.since) return row;
          return unsaved === undefined ? rest : { ...rest, unsaved };
        });
      },
    };
  });
}

export type SessionsStore = ReturnType<typeof createSessionsStore>;
