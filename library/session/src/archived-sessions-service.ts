/**
 * The archive page (Settings › Archived chats, `/api/me/archived-sessions*`): every archived
 * Session of every Project the user can open, grouped by Workspace under its Project, and the
 * two batches that act on them — unarchive, and delete.
 *
 * "Archived" is the listing rule's answer (the listing rule's listCategory): a Session
 * the user archived, or one a program opened (`api` / `schedule` / `cli`) that the user has not
 * kept. Classification is the Session list's own (SessionService.archivedRows walks what
 * listSessions serves with `category: "archived"`), so the page and the sidebar can never
 * disagree about a row; an organization's rows are left out exactly as the sidebar leaves them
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
import type { SessionCategory, TraceIndexStore } from "@prismshadow/penguin-library-trace";
import { isPageSource } from "@prismshadow/amsp";
import type { SessionSource } from "@prismshadow/amsp";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import { skippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";
import type { SessionIndex, SessionInfo } from "./session.js";
import type { ProjectSummary, SessionServiceEvent } from "./ports.js";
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
 * The archive page's source filter: `user` is a conversation archived by hand (source
 * `user`, or a row whose Trace has not been read yet); the other three are what a program
 * opened. `subagent` and `company` Sessions are never archived, so never listed.
 */
export type ArchivedSessionSource = "user" | "api" | "schedule" | "cli" | "workbench";

/** Query of GET /api/me/archived-sessions/groups, and the part every archive query shares. */
export interface ArchivedSessionsQuery {
  /** Case-insensitive substring of the title (the DB title, else the Trace's first-prompt title); at most 200 characters. */
  q?: string;
  source?: ArchivedSessionSource;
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
  /** Archived Sessions in the group matching the query. */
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
 *
 * With `until` (ISO: when the list the ids were chosen from was read), a delete by ids leaves alone
 * the Sessions used, archived or unarchived since, or in use now, and names them in `kept`; one it
 * could not delete is named in `failed`, and the rest go all the same.
 *
 * `evenInUse` beside `until` is for Sessions named as ones that run: a delete stops them, and only
 * one archived or unarchived since is kept.
 */
export type ArchivedSessionsBatch = (
  | { sessionIds: string[]; until?: string; evenInUse?: true }
  | { filter: ArchivedSessionsBatchFilter }
) & { machineId?: string };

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
  /** A delete stops after this many (1–500) and says in `more` whether some are left. */
  limit?: number;
}

/** POST /api/me/archived-sessions/unarchive and /delete. */
export interface ArchivedSessionsBatchResponse {
  /**
   * Sessions acted on. Unarchive counts only the ones that were archived. Delete counts every
   * named one it did not keep; a filter's delete leaves a Session in use alone (it is not aborted) and does not
   * count it.
   */
  done: number;
  /** Ids that name nothing the user can open (the ids form only; a filter never reports any). */
  missing: string[];
  /** A filter's delete with a `limit`, when it stopped there: more is left to delete. */
  more?: true;
  /**
   * A delete with `until` only, when there are any: the Sessions left alone because they were used,
   * archived or unarchived since, or are in use. A filter names those its count saw.
   */
  kept?: string[];
  /** The same delete, when there are any: the Sessions whose deletion failed, still there. */
  failed?: string[];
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
  sessions: Pick<SessionIndex, "listByProject" | "findById" | "setListing">;
  sessionService: {
    /** One Agent's archived rows, classified as the Session list classifies them for `view`. */
    archivedRows(projectId: string, agentId: string, view: ListingView): Promise<ArchivedRow[]>;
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
  /** Hears why one Session of a batch could not be deleted, where the batch goes on without it. */
  deleteFailed(row: SessionRow, err: unknown): void;
  /**
   * Whether a Session is in use now (SessionActivity.sessionInUse): a delete with `until`, or by a
   * filter, leaves it alone.
   */
  sessionInUse(sessionId: string): boolean;
  /** The subagents deleting this Session takes with it, at every depth. */
  subagentsBelow(row: SessionRow): Promise<string[]>;
  /** Whether a Session is being deleted already: a delete that names it waits for that one. */
  deletionUnderWay(sessionId: string): boolean;
  notifyProjectUsers(projectId: string, event: SessionServiceEvent): void;
  /** The clock the keep mark and the groups' `asOf` are read from (tests pin it). */
  now?: () => string;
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
        timeoutMs?: number,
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
  if (query.projectId !== undefined) params.set("projectId", query.projectId);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}

/**
 * How long a machine may take over a batch: it goes through its Sessions one by one, as many as a
 * group holds, and giving up would report a failure while it goes on. As long as the page waits.
 */
const MACHINE_BATCH_ANSWER_MS = 30 * 60_000;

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
 * Whether a group's count taken at `until` saw this archived row: archived by then — by hand at
 * `archivedAt`, or by the rule since it was created. One archived or created after it is left alone.
 */
const seenBy = (row: SessionRow, until: string): boolean =>
  Date.parse(row.archivedAt ?? row.createdAt) <= Date.parse(until);

/** Whether nothing has happened to a row since a count that saw it: neither active nor unarchived. */
const unchangedSince = (row: SessionRow, until: string): boolean =>
  [row.keptAt ?? row.createdAt, row.lastActiveAt].every(
    (time) => Date.parse(time) <= Date.parse(until),
  );

export class ArchivedSessionsService {
  constructor(private readonly deps: ArchivedSessionsDeps) {}

  private now(): string {
    return this.deps.now?.() ?? new Date().toISOString();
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
   * Unarchives what the target names: each one that is archived gets the keep mark (and loses
   * its archive mark), so it is listed among the user's conversations from now on, through
   * every later run. A named Session that is not archived is left alone and not counted.
   */
  async unarchive(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<ArchivedSessionsBatchResponse> {
    if (target.machineId !== undefined) return this.onMachine(caller, target, "unarchive");
    const { rows, missing } = await this.resolve(caller, target);
    const archived: SessionRow[] = [];
    for (const row of rows) {
      if ((await this.deps.sessionService.listingOf(row, caller.view)) === "archived") {
        archived.push(row);
      }
    }
    if (archived.length > 0) {
      const at = this.now();
      this.deps.sessions.setListing(
        archived.map((row) => row.sessionId),
        "kept",
        at,
      );
    }
    for (const row of archived) {
      this.deps.notifyProjectUsers(row.projectId, {
        type: "session_archived",
        sessionId: row.sessionId,
        projectId: row.projectId,
        agentId: row.agentId,
        archived: false,
      });
    }
    return { done: archived.length, missing };
  }

  /**
   * Deletes what the target names, one Session after another down the single-Session path, so
   * its subagent children go with it. A Session named by id that is running is aborted first,
   * unless `until` came with the ids: one in use, or used, archived or unarchived after it, is then
   * kept and named. That is judged in the same step in which its deletion begins, so no Task can
   * start in between; a filter — a whole group — leaves one in use alone, or one its count would no
   * longer see, since nobody named it, and does not count it. A named Session already deleted as
   * another's child counts as done, and so does one another batch is deleting, once that deletion
   * has ended.
   *
   * A deletion that fails ends the batch with its error. With `until` the batch goes on instead and
   * names the Session, so the answer accounts for every id: nobody has to guess how far it came.
   */
  async delete(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<ArchivedSessionsBatchResponse> {
    if (target.machineId !== undefined) return this.onMachine(caller, target, "delete");
    const { rows, missing, changed } = await this.resolve(caller, target);
    const named = "sessionIds" in target;
    const until = named && target.until !== undefined ? Date.parse(target.until) : null;
    const limit = named ? Infinity : (target.filter.limit ?? Infinity);
    let more: true | undefined;
    const evenInUse = named && target.evenInUse === true;
    const counted = named ? undefined : target.filter.until;
    const kept = until !== null || counted !== undefined ? changed : [];
    const failed: string[] = [];
    let done = 0;
    const skipped: SkippedPath[] = [];
    for (const row of rows) {
      // Only what went counts: what stays is named again by the next request.
      if (done >= limit) {
        more = true;
        break;
      }
      let current = this.deps.sessions.findById(row.sessionId);
      if (current !== null) {
        const { sessionId } = current;
        // One used since stays, and so does one whose subagent was: they go together.
        const stays = (family: readonly string[]): boolean =>
          // One another batch is deleting was judged there: this one waits for it with deleteSession.
          !this.deps.deletionUnderWay(sessionId) &&
          family.some((id) =>
            named
              ? until !== null && this.changedSince(id, until, evenInUse)
              : this.changedSince(id, counted === undefined ? Infinity : Date.parse(counted)),
          );
        try {
          let stayed = stays([sessionId]);
          if (!stayed && (!named || until !== null)) {
            const family = [sessionId, ...(await this.deps.subagentsBelow(current))];
            // Read again: what follows is one step with the start of the deletion.
            current = this.deps.sessions.findById(sessionId);
            stayed = current !== null && stays(family);
          }
          if (stayed) {
            if (named || counted !== undefined) kept.push(sessionId);
            continue;
          }
          if (current !== null) skipped.push(...(await this.deps.deleteSession(current)));
        } catch (err) {
          if (until === null) throw err;
          this.deps.deleteFailed(row, err);
          // One whose row is gone was deleted, whatever failed after.
          if (this.deps.sessions.findById(sessionId) !== null) {
            failed.push(sessionId);
            continue;
          }
        }
      }
      done += 1;
    }
    return {
      done,
      missing,
      ...(more !== undefined ? { more } : {}),
      ...(kept.length > 0 ? { kept } : {}),
      ...(failed.length > 0 ? { failed } : {}),
      ...(skipped.length > 0 ? skippedPaths(skipped) : {}),
    };
  }

  /**
   * Whether a Session is in use now, or was active, archived or unarchived after `at` (ms). With
   * `evenInUse` only the last two count.
   */
  private changedSince(sessionId: string, at: number, evenInUse = false): boolean {
    if (!evenInUse && this.deps.sessionInUse(sessionId)) return true;
    const row = this.deps.sessions.findById(sessionId);
    return [evenInUse ? null : row?.lastActiveAt, row?.archivedAt, row?.keptAt].some(
      (time) => time != null && Date.parse(time) > at,
    );
  }

  /**
   * A batch on a machine: handed to that machine's own batch, which acts on its Sessions as it
   * would for its own page. A filter names the Project it is about (the group's), so the machine
   * is checked against that Project; ids are checked against every Project in the user's reach.
   */
  private async onMachine(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
    action: "unarchive" | "delete",
  ): Promise<ArchivedSessionsBatchResponse> {
    const projectId = "filter" in target ? target.filter.projectId : undefined;
    if ("filter" in target && projectId === undefined) {
      throw badRequest("A batch on a machine names its Project.");
    }
    const machine = await this.machineFor(caller, target.machineId!, projectId);
    const body =
      "sessionIds" in target
        ? {
            sessionIds: target.sessionIds,
            ...(target.until !== undefined ? { until: target.until } : {}),
            ...(target.evenInUse === true ? { evenInUse: true } : {}),
          }
        : { filter: target.filter };
    return machineAnswer<ArchivedSessionsBatchResponse>(
      machine.alias,
      await machine.request(
        "POST",
        `/api/me/archived-sessions/${action}`,
        body,
        MACHINE_BATCH_ANSWER_MS,
      ),
    );
  }

  /**
   * The rows a batch acts on. The ids form looks each one up and keeps the ones the user can
   * open, reporting the rest as missing (an id never says whether a Session the user cannot
   * open exists). The filter form expands to the archived rows it matches, as the listing
   * shows them — as its `until` count saw them, without the ones it `exclude`s; `changed` names
   * those the count saw that something has happened to since.
   */
  private async resolve(
    caller: ArchiveCaller,
    target: ArchivedSessionsBatch,
  ): Promise<{ rows: SessionRow[]; missing: string[]; changed: string[] }> {
    const rows: SessionRow[] = [];
    const missing: string[] = [];
    const changed: string[] = [];
    if ("sessionIds" in target) {
      for (const sessionId of new Set(target.sessionIds)) {
        const row = this.deps.sessions.findById(sessionId);
        if (row === null || !this.deps.canAccess(caller.userId, row.projectId)) {
          missing.push(sessionId);
        } else rows.push(row);
      }
      return { rows, missing, changed };
    }
    const { until } = target.filter;
    // Rows unticked after the group was chosen whole stay where they are.
    const excluded = new Set(target.filter.exclude);
    for (const { row: listed } of await this.matching(caller, target.filter)) {
      if (excluded.has(listed.sessionId)) continue;
      const row = this.deps.sessions.findById(listed.sessionId);
      if (row === null || (until !== undefined && !seenBy(row, until))) continue;
      if (until === undefined || unchangedSince(row, until)) rows.push(row);
      else changed.push(row.sessionId);
    }
    return { rows, missing, changed };
  }

  /** Every archived Session the query matches, across the Projects it covers. */
  private async matching(
    caller: ArchiveCaller,
    query: ArchivedSessionsBatchFilter,
  ): Promise<ArchivedEntry[]> {
    const q = query.q?.trim().toLowerCase() ?? "";
    const out: ArchivedEntry[] = [];
    for (const project of await this.projectsFor(caller.userId, query.projectId)) {
      const projectName = project.name ?? project.projectId;
      for (const entry of await this.archivedOf(project.projectId, projectName, caller.view)) {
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
   * One Project's archived Sessions, the user's own conversations only, each titled by its row
   * or, when the row has no title, by its Trace's first prompt (the Agent Traces listing's
   * fallback), so a search can find an untitled conversation by what it asked.
   */
  private async archivedOf(
    projectId: string,
    projectName: string,
    view: ListingView,
  ): Promise<ArchivedEntry[]> {
    const agentIds = new Set(this.deps.sessions.listByProject(projectId).map((r) => r.agentId));
    const out: ArchivedEntry[] = [];
    for (const agentId of agentIds) {
      const archived = await this.deps.sessionService.archivedRows(projectId, agentId, view);
      if (archived.length === 0) continue;
      const titles = archived.some((a) => a.row.title === null)
        ? new Map(
            this.deps.traceStore
              .listSessionsByAgent(projectId, agentId)
              .map((facts) => [facts.sessionId, facts.title]),
          )
        : null;
      for (const entry of archived) {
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
