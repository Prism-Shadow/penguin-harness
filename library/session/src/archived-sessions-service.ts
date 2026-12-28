/**
 * The two pages of conversations that are not in the sidebar (`/api/me/archived-sessions*`):
 * Settings › Archived chats, the ones the user archived, and Settings › Background chats, the
 * ones a program opened (`api` / `schedule` / `cli` / `workbench`) that the user has not taken
 * into the sidebar — every one of every Project the user can open, grouped by Workspace under its
 * Project, and the batches that act on them: into the sidebar (`unarchive`), archive, delete.
 * A query's `list` says which page asks; the archive is the default.
 *
 * Which list a Session is in is the listing rule's answer (listCategory). Classification is the
 * Session list's own (SessionService.archivedRows walks what listSessions serves with that
 * `category`), so the pages and the sidebar can never disagree about a row; an organization's rows are left out exactly as the sidebar leaves them
 * out (`excludeOrg`), and a `subagent` or `company` Session is in no list at all.
 *
 * The listing is computed on demand from the index rows the server already holds in SQLite and
 * the source registry; nothing is cached here, and a batch re-reads what it acts on. Filtering,
 * grouping and paging work on the classified rows, and only the rows a page returns become a
 * SessionInfo — a page of ten costs ten of those, however many Sessions are archived.
 *
 * An admin's page also lists the machines the user's Projects use: each connected one is asked
 * the same question through its own API (carrying this server's adoption time, so the Sessions
 * it held before this server adopted it come back as CLI tasks), and its groups join this
 * server's, marked with the machine. A group's page and a batch on it go to the machine it is on.
 * A machine that should have been asked and could not be is named in the answer, never dropped
 * in silence.
 *
 * Moved from the server's services (services+http+cli restack S14) with the archive DTOs; the
 * server keeps the routes and re-exports the shapes.
 */
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { SessionCategory, TraceIndexStore } from "@prismshadow/penguin-library-trace";
import { isPageSource } from "@prismshadow/amsp";
import type { SessionSource } from "@prismshadow/amsp";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import { skippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";
import type { SessionIndex, SessionInfo, SessionStatus } from "./session.js";
import type { ProjectSummary } from "./ports.js";
import type { SessionRow } from "./repos/sessions.js";
import type { ListingView } from "./listing.js";
import { compareActivityDesc } from "./session-service.js";
import type { ActivityCursor, ArchivedRow } from "./session-service.js";
import {
  TEMP_WORKSPACE_GROUP,
  isTempWorkspace,
  matchesWorkspaceGroup,
} from "@prismshadow/penguin-library-workspace/workspace-group";

/**
 * The pages' source filter: `user` is a person's conversation (source `user`, or a row whose
 * Trace has not been read yet), which only the archive holds; the others are what a program
 * opened. `subagent` and `company` Sessions are in no list, so never here.
 */
export type ArchivedSessionSource = "user" | "api" | "schedule" | "cli" | "workbench";

/** Which conversations a query is about: those the user archived, or the background ones. */
export type ArchivedSessionList = "archived" | "background";

/** Query of GET /api/me/archived-sessions/groups, and the part every archive query shares. */
export interface ArchivedSessionsQuery {
  /** Case-insensitive substring of the title (the DB title, else the Trace's first-prompt title); at most 200 characters. */
  q?: string;
  source?: ArchivedSessionSource;
  /** Absent: `archived`. */
  list?: ArchivedSessionList;
  /** One Project the user can open (404 `project_not_found` otherwise); absent = every Project they own or are a member of. */
  projectId?: string;
}

/** Query of GET /api/me/archived-sessions: one group's page, newest activity first. */
export interface ArchivedSessionsRowsQuery extends ArchivedSessionsQuery {
  projectId: string;
  /** The group's `workspace` (a path, or `temp`). */
  workspace: string;
  /** 1–100. */
  limit: number;
  /** `<lastActiveAt>,<sessionId>` of the last row held, as the Session list's cursor. */
  before?: string;
  /** The group's machine (`ArchivedSessionGroup.machineId`): the page is read from it. */
  machineId?: string;
}

/**
 * Which servers' groups GET /api/me/archived-sessions/groups answers with: `here` this server's
 * alone, never waiting on a machine; `machines` the machines' alone. Absent: both, in one answer.
 * The Web App asks the two apart, so a machine that answers nothing never holds this server's.
 */
export type ArchivedSessionGroupServers = "here" | "machines";

/** One group of the archive page: one Workspace of one Project, on this server or on one machine. */
export interface ArchivedSessionGroup {
  projectId: string;
  projectName: string;
  /** The Workspace path, as the sidebar groups it; `temp` for the merged temporary Workspaces. */
  workspace: string;
  /** Sessions of the asked list in the group matching the query. */
  count: number;
  /** The newest `lastActiveAt` in the group — the order the groups come in, newest first. */
  latest: string;
  /** The machine the group's Sessions live on (its own id); absent on this server's groups. */
  machineId?: string;
  /** That machine's ssh alias, for the group's header. */
  machineAlias?: string;
  /** That machine's own time when it counted the group: a batch on the whole group passes it as `until`. */
  asOf?: string;
}

/** GET /api/me/archived-sessions/groups. */
export interface ArchivedSessionGroupsResponse {
  /** The list the groups are of; a server that predates background conversations sends none. */
  list?: ArchivedSessionList;
  groups: ArchivedSessionGroup[];
  /** Sum of the groups' counts. */
  total: number;
  /**
   * The server's time when these counts were taken (ISO). A group's batch passes it as its
   * filter's `until`, so it acts on the Sessions the count saw and on none that came after.
   */
  asOf: string;
  /** Machines the user's Projects use whose archive could not be read (not connected, or no answer). */
  unreachable?: Array<{ machineId: string; alias: string }>;
}

/** GET /api/me/archived-sessions. */
export interface ArchivedSessionsResponse {
  /** `title` falls back to the Trace's first-prompt title when the row has none. */
  sessions: SessionInfo[];
  hasMore: boolean;
}

/**
 * What an archive-page batch acts on: explicit ids (1–500), or every archived row a filter
 * matches — on this server, or with `machineId` on that machine (the filter then names its Project).
 */
export type ArchivedSessionsBatch = (
  { sessionIds: string[] } | { filter: ArchivedSessionsBatchFilter }
) & { machineId?: string };

/**
 * POST /api/me/archived-sessions/archive: with `stop`, what the Sessions are doing is stopped
 * first; without it, 409 `session_running` (`details.running` the number) when any is at work,
 * and none is archived.
 */
export type ArchiveSessionsRequest = ArchivedSessionsBatch & { stop?: boolean };

/** A batch's filter: the archive query, one group's Workspace, and the snapshot it was counted at. */
export interface ArchivedSessionsBatchFilter extends ArchivedSessionsQuery {
  workspace?: string;
  /**
   * The groups response's `asOf` the user acted on (ISO): only Sessions archived by then and
   * not active since are acted on, so one archived or run after the count is left alone.
   */
  until?: string;
  /** Sessions left out although the filter matches them — rows unticked after Select all (1–500). */
  exclude?: string[];
}

/** POST /api/me/archived-sessions/unarchive, /archive and /delete. */
export interface ArchivedSessionsBatchResponse {
  /**
   * Sessions acted on. Unarchive and archive count only the ones they moved. Delete counts every
   * named one; a filter's delete leaves a running Session alone (it is not aborted) and does not
   * count it.
   */
  done: number;
  /** Ids that name nothing the user can open (the ids form only; a filter never reports any). */
  missing: string[];
  /**
   * A delete only, and only when it left files on disk: the entries of the deleted Sessions'
   * scratchpads and Traces the OS would not let the server remove (see SessionDeleteResponse).
   * The Sessions themselves are deleted and counted in `done`.
   */
  skipped?: SkippedPath[];
  /** How many entries stayed in all, when `skipped` is present (its list is cut at 50). */
  skippedTotal?: number;
}

/** What the archive page reaches. */
export interface ArchivedSessionsDeps {
  /** The Projects the user owns or is a member of, with their display names. */
  listProjects(userId: string): Promise<ProjectSummary[]>;
  /** Whether the user may open the Project (owner or member). */
  canAccess(userId: string, projectId: string): boolean;
  sessions: Pick<SessionIndex, "listByProject" | "findById">;
  /** Moves Sessions between the lists, and tells the Project's users (the SessionManager's). */
  archive(sessionIds: readonly string[], opts: { stop?: boolean }): Promise<void>;
  unarchive(sessionIds: readonly string[]): Promise<void>;
  sessionService: {
    /** One Agent's rows of one list, classified as the Session list classifies them for `view`. */
    archivedRows(
      projectId: string,
      agentId: string,
      view: ListingView,
      list: ArchivedSessionList,
    ): Promise<ArchivedRow[]>;
    /** One row as the Session list serves it: made only for the rows a page returns. */
    toInfo(row: SessionRow, hasTrace: boolean, view: ListingView): Promise<SessionInfo>;
    listingOf(row: SessionRow, view: ListingView): Promise<SessionCategory | null>;
  };
  /** The Trace index's per-Session facts: the first-prompt title of a row that has none. */
  traceStore: Pick<TraceIndexStore, "listSessionsByAgent">;
  /**
   * Deletes one Session the way DELETE /api/sessions/:id does (children and events included);
   * resolves with the entries the OS refused to remove.
   */
  deleteSession(row: SessionRow): Promise<SkippedPath[]>;
  /** A Session's run status: a filter's delete leaves a running one alone. */
  statusOf(sessionId: string): SessionStatus;
  /** The clock the groups' `asOf` is read from (tests pin it). */
  clock?: Clock;
  /**
   * The machines a Project uses, as an admin's page asks them. Absent: this server lists its own
   * Sessions only.
   */
  machines?: (projectId: string) => Promise<ArchiveMachine[]>;
}

/** Who asks: the user, whether machines are theirs to read, and who reads the listing rule. */
export interface ArchiveCaller {
  userId: string;
  /** Machines are an admin's: only an admin's page lists theirs, or acts on them. */
  isAdmin: boolean;
  /** A server that adopted this one asks with its adoption time (session-sources.ts sourceSeenBy). */
  view: ListingView;
}

/** One machine a Project uses, for the archive page. */
export interface ArchiveMachine {
  /** The machine's own id. */
  machineId: string;
  /** Its ssh alias, which the page writes after a group's Workspace. */
  alias: string;
  /** A call to its own API, carrying this server's adoption time; null while it is not connected. */
  request:
    | ((
        method: "GET" | "POST",
        path: string,
        body?: unknown,
      ) => Promise<{ status: number; text: string }>)
    | null;
}

/** A machine's answer, as the archive routes pass it on: its body, or its own refusal. */
function machineAnswer<T>(alias: string, answer: { status: number; text: string }): T {
  let body: unknown = null;
  try {
    body = JSON.parse(answer.text);
  } catch {
    // Not JSON: no answer of its server's, said below.
  }
  if (answer.status >= 200 && answer.status < 300 && body !== null) return body as T;
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  if (typeof error?.code === "string" && typeof error.message === "string") {
    throw new HttpError(answer.status, error.code, error.message);
  }
  throw new HttpError(
    502,
    "machine_unanswered",
    `${alias} answered ${answer.status} without saying why.`,
  );
}

/** A query's filters as a query string's parameters: what this server forwards to a machine. */
function queryParams(query: ArchivedSessionsQuery, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  if (query.q !== undefined) params.set("q", query.q);
  if (query.source !== undefined) params.set("source", query.source);
  if (query.list !== undefined) params.set("list", query.list);
  if (query.projectId !== undefined) params.set("projectId", query.projectId);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}

/** An archived Session as the page lists it: its row as classified, its title, and its group. */
interface ArchivedEntry extends ArchivedRow {
  /** The row's own title, else its Trace's first-prompt title; null when it has neither. */
  title: string | null;
  projectName: string;
  /** The group's Workspace: the path, or TEMP_WORKSPACE_GROUP for the merged temporary ones. */
  workspace: string;
}

/** The group a Workspace path falls in: itself, or the merged temporary group. */
function groupOf(workspace: string): string {
  return isTempWorkspace(workspace) ? TEMP_WORKSPACE_GROUP : workspace.trim();
}

/**
 * The archive page's source of a Session: `user` for a conversation archived by hand — a
 * person's, or one whose Trace has not been read yet, which lists as a person's — and the
 * program's source otherwise.
 */
function archivedSourceOf(source: SessionSource | undefined): ArchivedSessionSource {
  if (source === "api" || source === "schedule" || source === "cli") return source;
  if (source === "workbench" || (source !== undefined && isPageSource(source))) return "workbench";
  return "user";
}

/**
 * Whether a group's count taken at `until` saw this row, and nothing has happened to it since: in
 * the list by then — archived at `archivedAt`, or in the background since it was created — and not
 * active after it. A Session archived, created or run after the snapshot is left alone.
 */
function countedBy(row: SessionRow, until: string): boolean {
  const at = Date.parse(until);
  return Date.parse(row.archivedAt ?? row.createdAt) <= at && Date.parse(row.lastActiveAt) <= at;
}

export class ArchivedSessionsService {
  constructor(private readonly deps: ArchivedSessionsDeps) {}

  private now(): string {
    return (this.deps.clock ?? systemClock).now().toISOString();
  }

  /**
   * The groups holding archived Sessions that match, newest activity first, with their counts —
   * this server's, and for an admin those of every machine the Projects in scope use. `servers`
   * narrows the answer to this server's groups (no machine is asked) or to the machines'.
   */
  async groups(
    caller: ArchiveCaller,
    query: ArchivedSessionsQuery,
    servers?: ArchivedSessionGroupServers,
  ): Promise<ArchivedSessionGroupsResponse> {
    // Read before the rows: every row the counts include was archived by this time.
    const asOf = this.now();
    const entries = servers === "machines" ? [] : await this.matching(caller, query);
    const byKey = new Map<string, ArchivedSessionGroup>();
    for (const { row, projectName, workspace } of entries) {
      const key = `${row.projectId}\0${workspace}`;
      const group = byKey.get(key);
      if (group === undefined) {
        byKey.set(key, {
          projectId: row.projectId,
          projectName,
          workspace,
          count: 1,
          latest: row.lastActiveAt,
        });
        continue;
      }
      group.count += 1;
      if (row.lastActiveAt > group.latest) group.latest = row.lastActiveAt;
    }
    const remote =
      servers === "here"
        ? { groups: [], unreachable: [] }
        : await this.machineGroups(caller, query);
    const groups = [...byKey.values(), ...remote.groups].sort((a, b) => {
      if (a.latest !== b.latest) return a.latest > b.latest ? -1 : 1;
      if (a.projectId !== b.projectId) return a.projectId < b.projectId ? -1 : 1;
      const am = a.machineId ?? "";
      const bm = b.machineId ?? "";
      if (am !== bm) return am < bm ? -1 : 1;
      return a.workspace < b.workspace ? -1 : a.workspace > b.workspace ? 1 : 0;
    });
    const total = entries.length + remote.groups.reduce((sum, group) => sum + group.count, 0);
    return {
      list: query.list ?? "archived",
      groups,
      total,
      asOf,
      ...(remote.unreachable.length > 0 ? { unreachable: remote.unreachable } : {}),
    };
  }

  /**
   * The machines' groups: each machine every Project in scope uses, asked the same question about
   * that Project, its groups marked with the machine and the time it counted them. Only an
   * admin's page asks. A machine not connected, or one that does not answer, is named once.
   */
  private async machineGroups(
    caller: ArchiveCaller,
    query: ArchivedSessionsQuery,
  ): Promise<{
    groups: ArchivedSessionGroup[];
    unreachable: Array<{ machineId: string; alias: string }>;
  }> {
    const machinesOf = this.deps.machines;
    if (!caller.isAdmin || machinesOf === undefined) return { groups: [], unreachable: [] };
    const groups: ArchivedSessionGroup[] = [];
    const unreachable = new Map<string, string>();
    for (const project of await this.projectsFor(caller.userId, query.projectId)) {
      for (const machine of await machinesOf(project.projectId)) {
        if (machine.request === null) {
          unreachable.set(machine.machineId, machine.alias);
          continue;
        }
        let answer: { status: number; text: string };
        try {
          answer = await machine.request(
            "GET",
            `/api/me/archived-sessions/groups?${queryParams({ ...query, projectId: project.projectId })}`,
          );
        } catch {
          unreachable.set(machine.machineId, machine.alias);
          continue;
        }
        // The Project not there yet is a machine with nothing archived in it.
        if (answer.status === 404) continue;
        let theirs: ArchivedSessionGroupsResponse;
        try {
          theirs = machineAnswer<ArchivedSessionGroupsResponse>(machine.alias, answer);
        } catch {
          unreachable.set(machine.machineId, machine.alias);
          continue;
        }
        // compat(1.0): an older version knows one list. Its groups are the archive's, the
        // background conversations among them, and answer nothing about this one.
        if (query.list === "background" && theirs.list !== "background") continue;
        for (const group of theirs.groups) {
          if (group.projectId !== project.projectId) continue;
          groups.push({
            projectId: group.projectId,
            projectName: project.name ?? project.projectId,
            workspace: group.workspace,
            count: group.count,
            latest: group.latest,
            machineId: machine.machineId,
            machineAlias: machine.alias,
            asOf: theirs.asOf,
          });
        }
      }
    }
    return {
      groups,
      unreachable: [...unreachable].map(([machineId, alias]) => ({ machineId, alias })),
    };
  }

  /**
   * The machine a request names, for an admin, among the machines the Project uses (or, with no
   * Project, any Project in the user's reach), connected: its call. 404 `unknown_machine` when
   * it is none of those, 503 `not_connected` when it is not connected.
   */
  private async machineFor(
    caller: ArchiveCaller,
    machineId: string,
    projectId: string | undefined,
  ): Promise<{ alias: string; request: NonNullable<ArchiveMachine["request"]> }> {
    const unknown = () =>
      new HttpError(404, "unknown_machine", "No such machine in the Projects you can open.");
    const machinesOf = this.deps.machines;
    if (!caller.isAdmin || machinesOf === undefined) throw unknown();
    for (const project of await this.projectsFor(caller.userId, projectId)) {
      const machine = (await machinesOf(project.projectId)).find((m) => m.machineId === machineId);
      if (machine === undefined) continue;
      if (machine.request === null) {
        throw new HttpError(503, "not_connected", `${machine.alias} is not connected.`);
      }
      return { alias: machine.alias, request: machine.request };
    }
    throw unknown();
  }

  /**
   * One group's page, newest activity first (the Session list's activity order and cursor):
   * the rows strictly below `before`, at most `limit` of them — the only ones made into a
   * SessionInfo, with the Trace's first-prompt title on a row that has none of its own.
   */
  async rows(
    caller: ArchiveCaller,
    query: ArchivedSessionsQuery & {
      projectId: string;
      workspace: string;
      limit: number;
      before?: ActivityCursor;
      machineId?: string;
    },
  ): Promise<ArchivedSessionsResponse> {
    const { before, limit } = query;
    if (query.machineId !== undefined) {
      const machine = await this.machineFor(caller, query.machineId, query.projectId);
      const extra: Record<string, string> = { workspace: query.workspace, limit: String(limit) };
      if (before !== undefined) extra.before = `${before.lastActiveAt},${before.sessionId}`;
      return machineAnswer<ArchivedSessionsResponse>(
        machine.alias,
        await machine.request("GET", `/api/me/archived-sessions?${queryParams(query, extra)}`),
      );
    }
    const sorted = (await this.matching(caller, query)).sort((a, b) =>
      compareActivityDesc(a.row, b.row),
    );
    const below =
      before === undefined ? sorted : sorted.filter((e) => compareActivityDesc(e.row, before) > 0);
    const sessions = await Promise.all(
      below.slice(0, limit).map(async (entry) => {
        const session = await this.deps.sessionService.toInfo(
          entry.row,
          entry.hasTrace,
          caller.view,
        );
        return session.title === undefined && entry.title !== null
          ? { ...session, title: entry.title }
          : session;
      }),
    );
    return { sessions, hasMore: below.length > limit };
  }

  /**
   * Takes what the target names into the sidebar: each one that is archived or in the background
   * gets the keep mark (and loses its archive mark), so it is listed among the user's
   * conversations from now on, through every later run. A named Session already there is left
   * alone and not counted.
   */
  async unarchive(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<ArchivedSessionsBatchResponse> {
    if (target.machineId !== undefined) return this.onMachine(caller, target, "unarchive");
    const { rows, missing } = await this.resolve(caller, target);
    const ids = await this.listedAs(caller, rows, ["archived", "background"]);
    await this.deps.unarchive(ids);
    return { done: ids.length, missing };
  }

  /**
   * Archives what the target names, as PATCH `archived: true` does one: what it does is stopped
   * when `stop` says so, and it never runs again until it is unarchived. A named Session already
   * archived is left alone and not counted.
   */
  async archive(
    caller: ArchiveCaller,
    target: ArchiveSessionsRequest,
  ): Promise<ArchivedSessionsBatchResponse> {
    if (target.machineId !== undefined) {
      return this.onMachine(caller, target, "archive", target.stop ? { stop: true } : {});
    }
    const { rows, missing } = await this.resolve(caller, target);
    const ids = await this.listedAs(caller, rows, ["active", "background"]);
    await this.deps.archive(ids, { stop: target.stop === true });
    return { done: ids.length, missing };
  }

  /** The ids of the rows that are in one of these lists. */
  private async listedAs(
    caller: ArchiveCaller,
    rows: readonly SessionRow[],
    lists: readonly SessionCategory[],
  ): Promise<string[]> {
    const ids: string[] = [];
    for (const row of rows) {
      const list = await this.deps.sessionService.listingOf(row, caller.view);
      if (list !== null && lists.includes(list)) ids.push(row.sessionId);
    }
    return ids;
  }

  /**
   * Deletes what the target names, one Session after another down the single-Session path, so
   * its subagent children go with it. A Session named by id that is running is aborted first;
   * a filter — a whole group — leaves a running one alone, since nobody named it, and does not
   * count it. A named Session already deleted as another's child counts as done.
   */
  async delete(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<ArchivedSessionsBatchResponse> {
    if (target.machineId !== undefined) return this.onMachine(caller, target, "delete");
    const { rows, missing } = await this.resolve(caller, target);
    const named = "sessionIds" in target;
    let done = 0;
    const skipped: SkippedPath[] = [];
    for (const row of rows) {
      const current = this.deps.sessions.findById(row.sessionId);
      if (current !== null) {
        if (!named && this.deps.statusOf(current.sessionId) !== "idle") continue;
        skipped.push(...(await this.deps.deleteSession(current)));
      }
      done += 1;
    }
    return skipped.length > 0 ? { done, missing, ...skippedPaths(skipped) } : { done, missing };
  }

  /**
   * A batch on a machine: handed to that machine's own batch, which acts on its Sessions as it
   * would for its own page. A filter names the Project it is about (the group's), so the machine
   * is checked against that Project; ids are checked against every Project in the user's reach.
   */
  private async onMachine(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
    action: "unarchive" | "archive" | "delete",
    extra: { stop?: boolean } = {},
  ): Promise<ArchivedSessionsBatchResponse> {
    const projectId = "filter" in target ? target.filter.projectId : undefined;
    if ("filter" in target && projectId === undefined) {
      throw badRequest("A batch on a machine names its Project.");
    }
    const machine = await this.machineFor(caller, target.machineId!, projectId);
    const body = {
      ...("sessionIds" in target ? { sessionIds: target.sessionIds } : { filter: target.filter }),
      ...extra,
    };
    return machineAnswer<ArchivedSessionsBatchResponse>(
      machine.alias,
      await machine.request("POST", `/api/me/archived-sessions/${action}`, body),
    );
  }

  /**
   * The rows a batch acts on. The ids form looks each one up and keeps the ones the user can
   * open, reporting the rest as missing (an id never says whether a Session the user cannot
   * open exists). The filter form expands to the rows of its list it matches, as the listing
   * shows them — as its `until` count saw them, without the ones it `exclude`s.
   */
  private async resolve(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<{ rows: SessionRow[]; missing: string[] }> {
    const rows: SessionRow[] = [];
    const missing: string[] = [];
    if ("sessionIds" in target) {
      for (const sessionId of new Set(target.sessionIds)) {
        const row = this.deps.sessions.findById(sessionId);
        if (row === null || !this.deps.canAccess(caller.userId, row.projectId)) {
          missing.push(sessionId);
        } else rows.push(row);
      }
      return { rows, missing };
    }
    const { until } = target.filter;
    // Rows unticked after the group was chosen whole stay where they are.
    const excluded = new Set(target.filter.exclude);
    for (const { row: listed } of await this.matching(caller, target.filter)) {
      if (excluded.has(listed.sessionId)) continue;
      const row = this.deps.sessions.findById(listed.sessionId);
      if (row !== null && (until === undefined || countedBy(row, until))) rows.push(row);
    }
    return { rows, missing };
  }

  /** Every Session of the query's list that it matches, across the Projects it covers. */
  private async matching(
    caller: ArchiveCaller,
    query: ArchivedSessionsBatchFilter,
  ): Promise<ArchivedEntry[]> {
    const q = query.q?.trim().toLowerCase() ?? "";
    const out: ArchivedEntry[] = [];
    for (const project of await this.projectsFor(caller.userId, query.projectId)) {
      const projectName = project.name ?? project.projectId;
      const entries = await this.entriesOf(
        project.projectId,
        projectName,
        caller.view,
        query.list ?? "archived",
      );
      for (const entry of entries) {
        if (query.source !== undefined && archivedSourceOf(entry.source) !== query.source) {
          continue;
        }
        if (q !== "" && !(entry.title ?? "").toLowerCase().includes(q)) continue;
        if (
          query.workspace !== undefined &&
          !matchesWorkspaceGroup(entry.row.workspace, query.workspace)
        ) {
          continue;
        }
        out.push(entry);
      }
    }
    return out;
  }

  /** The Projects a query covers: one the user can open (404 otherwise), or all of theirs. */
  private async projectsFor(
    userId: string,
    projectId: string | undefined,
  ): Promise<ProjectSummary[]> {
    const projects = await this.deps.listProjects(userId);
    if (projectId === undefined) return projects;
    const project = projects.find((p) => p.projectId === projectId);
    if (project === undefined) {
      throw new HttpError(
        404,
        "project_not_found",
        "Project does not exist or you do not have access.",
      );
    }
    return [project];
  }

  /**
   * One Project's Sessions of one list, the user's own conversations only, each titled by its row
   * or, when the row has no title, by its Trace's first prompt (the Agent Traces listing's
   * fallback), so a search can find an untitled conversation by what it asked.
   */
  private async entriesOf(
    projectId: string,
    projectName: string,
    view: ListingView,
    list: ArchivedSessionList,
  ): Promise<ArchivedEntry[]> {
    const agentIds = new Set(this.deps.sessions.listByProject(projectId).map((r) => r.agentId));
    const out: ArchivedEntry[] = [];
    for (const agentId of agentIds) {
      const rows = await this.deps.sessionService.archivedRows(projectId, agentId, view, list);
      if (rows.length === 0) continue;
      const titles = rows.some((a) => a.row.title === null)
        ? new Map(
            this.deps.traceStore
              .listSessionsByAgent(projectId, agentId)
              .map((facts) => [facts.sessionId, facts.title]),
          )
        : null;
      for (const entry of rows) {
        out.push({
          ...entry,
          title: entry.row.title ?? titles?.get(entry.row.sessionId) ?? null,
          projectName,
          workspace: groupOf(entry.row.workspace),
        });
      }
    }
    return out;
  }
}
