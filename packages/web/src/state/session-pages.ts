/**
 * How the conversation list is read. Every server pages its own rows, in the sidebar's order (last
 * activity first), one stream for each Agent and one more for each Workspace group opened; a page
 * goes on below the last row read (`before`), since rows move up while the list is read and an
 * offset would skip some. `listFrom` makes one list of what all servers answered.
 */
import type {
  SessionBatchPageRequest,
  SessionBatchResult,
  SessionCategoryCounts,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import * as api from "../api/endpoints";
import { keepRows } from "../lib/keep-rows";
import { cachedMachineSessions, rememberMachineSessions } from "../lib/machine-cache";
import {
  activityKeyOf,
  activityWatermark,
  isOrgSession,
  isOwnArchived,
  sessionCategory,
  splitPage,
  workspaceGroupKey,
  workspaceGroupMachine,
  workspaceGroupQuery,
  type ActivityKey,
  type StreamPosition,
} from "../lib/session-grouping";
import { machineForSession, rememberSessionMachine } from "../lib/session-machines";
import { mergeCounts, mostRecentFirst } from "../lib/session-merge";
import type { ListedRows, SessionsStoreState } from "./sessions-types";

/** Which server: a machine's id, or null for this one. */
export type Source = string | null;

/** One list's streams: the Agents that hold its rows, on one Workspace group or whole. */
export interface StreamAsk {
  agentIds: readonly string[];
  workspaceGroup?: string;
}

/** A stream: an Agent's rows on one server, of one Workspace group (its query form) or all (""). */
export interface Stream {
  agentId: string;
  scope: string;
  source: Source;
}

/** "\0" is in none of the three; a scope is a group's query form, never its key, which has one. */
export const pageKey = (agentId: string, scope = "", source: Source = null) =>
  `${agentId}\0${scope}\0${source ?? ""}`;

export function streamOf(key: string): Stream {
  const [agentId, scope, source] = key.split("\0") as [string, string, string];
  return { agentId, scope, source: source === "" ? null : source };
}

export const scopeOf = (workspaceGroup?: string) =>
  workspaceGroup === undefined || workspaceGroup === "" ? "" : workspaceGroupQuery(workspaceGroup);

/** The servers a list is on: a group is a folder on one machine, an Agent's whole list on all. */
export const sourcesFor = (machineIds: readonly string[], workspaceGroup?: string): Source[] =>
  workspaceGroup === undefined || workspaceGroup === ""
    ? [null, ...machineIds]
    : [workspaceGroupMachine(workspaceGroup)];

type Paged = { pageState: ReadonlyMap<string, StreamPosition>; machineIds: readonly string[] };

/**
 * How far down a list fed by these streams is complete; the sidebar cuts it there, so a later page
 * only adds rows below. A group nothing was read of yet stands on its Agent's whole stream, whose
 * rows of that folder are the first of the group's. Null: show every loaded row.
 */
export function watermarkFor(
  { pageState, machineIds }: Paged,
  agentIds: readonly string[],
  workspaceGroup?: string,
): ActivityKey | null {
  const scope = scopeOf(workspaceGroup);
  const positions = [...new Set(agentIds)].flatMap((agentId) =>
    sourcesFor(machineIds, workspaceGroup).map(
      (source) =>
        pageState.get(pageKey(agentId, scope, source)) ??
        pageState.get(pageKey(agentId, "", source)),
    ),
  );
  return activityWatermark(positions.filter((position) => position !== undefined));
}

/** Whether every server has answered with a first page of the stream. */
export const isLoaded = ({ pageState, machineIds }: Paged, agentId: string, group?: string) =>
  sourcesFor(machineIds, group).every((source) =>
    pageState.has(pageKey(agentId, scopeOf(group), source)),
  );

/**
 * Whether a server holds more of the stream. One that was not asked yet answers from the Agent's
 * total, which is the sum over all servers.
 */
export function hasMore(
  state: Paged & Pick<ListedRows, "countsByAgent">,
  agentId: string,
  group?: string,
): boolean {
  let unread = false;
  for (const source of sourcesFor(state.machineIds, group)) {
    const position =
      state.pageState.get(pageKey(agentId, scopeOf(group), source)) ??
      // The Agent's whole stream at its end holds the group's rows too.
      (state.pageState.get(pageKey(agentId, "", source))?.hasMore === false
        ? { hasMore: false }
        : undefined);
    if (position?.hasMore) return true;
    if (position === undefined) unread = true;
  }
  return unread && (state.countsByAgent.get(agentId)?.active ?? 0) > 0;
}

/** The most rows one request may ask for, less the extra one that says "there is more". */
export const REST_PAGE_SIZE = 999;
/** The most pages one request may carry (the server's own limit). */
const BATCH_MAX = 256;

/** Asks one server for many pages, in one request where they fit; the answers keep the order. */
export async function askPages(
  projectId: string,
  source: Source,
  pages: readonly {
    agentId: string;
    size: number;
    scope?: string;
    before?: ActivityKey | null;
    withCounts?: boolean;
    search?: string;
  }[],
  signal?: AbortSignal,
): Promise<SessionBatchResult[]> {
  const requests = pages.map(
    ({ agentId, size, scope, before, withCounts, search }): SessionBatchPageRequest => ({
      agentId,
      limit: size + 1,
      order: "activity",
      category: "active",
      excludeOrg: true,
      ...(before ? { before } : {}),
      ...(scope ? { workspaceGroup: scope } : {}),
      ...(withCounts ? { withCounts } : {}),
      ...(search === undefined ? {} : { search }),
    }),
  );
  const batches = Array.from({ length: Math.ceil(requests.length / BATCH_MAX) }, (_, i) =>
    requests.slice(i * BATCH_MAX, (i + 1) * BATCH_MAX),
  );
  const answers = await Promise.all(
    batches.map((batch) => api.batchSessions(projectId, batch, source, signal)),
  );
  return answers.flatMap((answer) => answer.results);
}

/** What one server said of one stream's first page. */
export interface PageAnswer extends Stream {
  /**
   * Whether it answered. "I don't host that Agent" is an answer, with no page: its rows come from
   * the machine that does. An error is none, and must not empty what is on screen.
   */
  answered: boolean;
  page?: ReturnType<typeof splitPage<SessionInfo>> & Extract<SessionBatchResult, { ok: true }>;
  /** What the request threw. */
  cause?: unknown;
}

/** One server's first pages. */
export async function askFirstPages(
  projectId: string,
  source: Source,
  wanted: readonly { agentId: string; scope: string; size: number }[],
): Promise<PageAnswer[]> {
  try {
    const results = await askPages(
      projectId,
      source,
      wanted.map((want) => ({ ...want, withCounts: want.scope === "" })),
    );
    return wanted.map(({ agentId, scope, size }, i) => {
      const result = results[i];
      const stream = { agentId, scope, source };
      if (result === undefined || !result.ok)
        return { ...stream, answered: result?.reason === "absent" };
      return {
        ...stream,
        answered: true,
        page: { ...result, ...splitPage(result.sessions, size) },
      };
    });
  } catch (cause) {
    return wanted.map(({ agentId, scope }) => ({
      agentId,
      scope,
      source,
      answered: false,
      cause,
    }));
  }
}

/** The Agents this server did not answer about: one damaged index is not the whole server. */
export const unansweredHere = (answers: readonly PageAnswer[]) =>
  new Set(answers.filter((a) => a.source === null && !a.answered).map((a) => a.agentId));

type Stamps = Readonly<Record<string, string>>;

/**
 * One list of what the servers answered. A machine without an answer (`silent`, and `pending` while
 * it is still asked) contributes what it last held; an Agent this server could not answer about
 * keeps all it had, or it would look like one without conversations.
 */
export function listFrom(
  answers: readonly PageAnswer[],
  held: SessionsStoreState,
  {
    projectId,
    silent,
    pending,
    fresh,
    keep,
  }: {
    projectId: string;
    silent: ReadonlySet<string>;
    pending: ReadonlySet<string>;
    /** A row with what was heard of it since it was asked for. */
    fresh: (row: SessionInfo) => SessionInfo;
    /** Whether a held row stays though no page has it. */
    keep: (row: SessionInfo) => boolean;
  },
): ListedRows {
  // Deleted stays deleted: an answer may have been read before the deletion.
  const seen = new Set(held.deletedSessionIds);
  const take = (row: SessionInfo, into: SessionInfo[]) => {
    if (seen.has(row.sessionId)) return false;
    seen.add(row.sessionId);
    into.push(row);
    return true;
  };
  const rows: SessionInfo[] = [];
  /** The person's archived conversations with a run going on, and the streams that name them. */
  const atWork: SessionInfo[] = [];
  const namesAtWork = new Set<string>();
  const byMachine = new Map<string, SessionInfo[]>();
  const pageState = new Map<string, StreamPosition>();
  const countsByAgent = new Map<string, SessionCategoryCounts>();
  const workspaceCountsByAgent = new Map<string, Record<string, SessionCategoryCounts>>();
  const workspaceLatestByAgent = new Map<string, Stamps>();
  const workspaceLatestActiveByAgent = new Map<string, Stamps>();
  // Summed over the servers: a count of one machine would contradict the rows beneath it.
  const sum = (a: SessionCategoryCounts | undefined, b: SessionCategoryCounts) =>
    mergeCounts([a, b])!;

  for (const { agentId, scope, source, page } of answers) {
    if (page === undefined) continue;
    const last = page.items.at(-1);
    pageState.set(pageKey(agentId, scope, source), {
      hasMore: page.hasMore,
      cursor: last === undefined ? null : activityKeyOf(last),
    });
    if (page.counts) countsByAgent.set(agentId, sum(countsByAgent.get(agentId), page.counts));
    // A path means a folder only together with the machine it was read on.
    if (page.workspaceCounts) {
      const groups = { ...workspaceCountsByAgent.get(agentId) };
      for (const [path, counts] of Object.entries(page.workspaceCounts)) {
        const group = workspaceGroupKey(path, source);
        groups[group] = sum(groups[group], counts);
      }
      workspaceCountsByAgent.set(agentId, groups);
    }
    for (const [into, stamps] of [
      [workspaceLatestByAgent, page.workspaceLatest],
      // An older server has the one stamp only.
      [workspaceLatestActiveByAgent, page.workspaceLatestActive ?? page.workspaceLatest],
    ] as const) {
      if (stamps === undefined) continue;
      const latest: Record<string, string> = { ...into.get(agentId) };
      for (const [path, stamp] of Object.entries(stamps)) {
        const group = workspaceGroupKey(path, source);
        if ((latest[group] ?? "") < stamp) latest[group] = stamp;
      }
      into.set(agentId, latest);
    }
    for (const read of page.items) {
      const row = fresh(read);
      if (!take(row, rows)) continue;
      if (source !== null) byMachine.set(source, [...(byMachine.get(source) ?? []), row]);
      rememberSessionMachine(row.sessionId, source);
    }
    if (page.archivedAtWork) namesAtWork.add(pageKey(agentId, "", source));
    for (const row of page.archivedAtWork ?? [])
      if (take(row, atWork)) rememberSessionMachine(row.sessionId, source);
  }

  // What a machine answered is what it holds, also nothing; one that was silent keeps its cache.
  for (const machineId of held.machineIds)
    if (!silent.has(machineId))
      rememberMachineSessions(projectId, machineId, byMachine.get(machineId) ?? []);

  const unanswered = unansweredHere(answers);
  const keepPages = (which: (stream: Stream) => boolean) => {
    for (const [key, position] of held.pageState)
      if (!pageState.has(key) && which(streamOf(key))) pageState.set(key, position);
  };
  if (pending.size > 0) {
    const isPending = (source: Source) => source !== null && pending.has(source);
    for (const row of held.sessions)
      if (isPending(machineForSession(row.sessionId))) take(row, rows);
    keepPages(({ source }) => isPending(source));
  }
  // Counts are not topped up from the cache: a count says what a server holds now.
  for (const machineId of new Set([...held.offlineMachineIds, ...silent]))
    for (const row of cachedMachineSessions(projectId, machineId))
      if (take(row, rows)) rememberSessionMachine(row.sessionId, machineId);
  if (unanswered.size > 0) {
    for (const row of held.sessions)
      if (unanswered.has(row.agentId) && machineForSession(row.sessionId) === null) take(row, rows);
    keepPages(({ agentId, source }) => source === null && unanswered.has(agentId));
    const keepOld = <T>(next: Map<string, T>, old: ReadonlyMap<string, T>) => {
      for (const agentId of unanswered) {
        const value = old.get(agentId);
        if (value) next.set(agentId, value);
      }
    };
    keepOld(countsByAgent, held.countsByAgent);
    keepOld(workspaceCountsByAgent, held.workspaceCountsByAgent);
    keepOld(workspaceLatestByAgent, held.workspaceLatestByAgent);
    keepOld(workspaceLatestActiveByAgent, held.workspaceLatestActiveByAgent);
  }
  for (const row of held.sessions) if (keep(row)) take(row, rows);
  rows.sort(mostRecentFirst);

  // No page returns a row of no sidebar list, which is held for the page that shows it. An archived
  // one that its server no longer names at work has settled, unless it was heard to run since.
  const settled = (row: SessionInfo) =>
    isOwnArchived(row) &&
    (row.status !== "idle" || row.pendingApprovalCount > 0) &&
    namesAtWork.has(pageKey(row.agentId, "", machineForSession(row.sessionId))) &&
    (held.liveStatuses.get(row.sessionId) ?? "idle") === "idle";
  const others = held.sessions
    .filter(
      (row) => !seen.has(row.sessionId) && (isOrgSession(row) || sessionCategory(row) !== "active"),
    )
    .map((row) =>
      settled(row) ? { ...row, status: "idle" as const, pendingApprovalCount: 0 } : row,
    );
  return {
    sessions: keepRows(held.sessions, [...rows, ...atWork, ...others], (row) => row.sessionId),
    pageState,
    countsByAgent,
    workspaceCountsByAgent,
    workspaceLatestByAgent,
    workspaceLatestActiveByAgent,
  };
}
