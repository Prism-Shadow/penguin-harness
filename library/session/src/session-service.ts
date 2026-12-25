/**
 * Session index service. Moved from the server's services (services+http+cli restack S14) — it
 * speaks library vocabulary and the structural ports (SessionRuntimes, SessionDefaultModel); the
 * server keeps the assembly.
 *
 * Lists are served from the DB index alone — no Trace directory scanning in steady state
 * (#139), and no client-side filtering: every row is listed whichever client created it.
 * Sessions that exist only as Trace files (left behind by a pre-server CLI) are adopted
 * into the index once per boot by the startup sweep (`adoptUnmanagedTraceSessions`):
 * the trace index's registration-time facts supply (provider, model_id) / workspace,
 * and the row is stamped `client: "cli"` (approval_mode defaults, createdAt taken from
 * the timestamp embedded in session_id).
 * Create: via core's `agent.createSession` (the model reference is always a complete
 * (provider, modelId) pair — both or neither; omitting both falls back to the
 * Project's default reference, 400 if there is none); the new Session is
 * added to session-manager's active table (state idle).
 */
import type { SessionCategory, SessionCategoryCounts } from "./contract.js";
import type { TraceIndex, TraceIndexStore } from "@prismshadow/penguin-library-trace";
import type { SessionSource } from "@prismshadow/amsp";
import fs from "node:fs/promises";
import {
  agentsDir,
  isSessionMeta,
  listProjectDirs,
  isSystemAgent,
  normalizeSessionSource,
} from "@prismshadow/penguin-core";
import type {
  AgentAssembly,
  ControlEnvContext,
  ProxyEnvPolicy,
  SpawnConfiner,
  ThinkingLevelName,
  createAgent,
} from "@prismshadow/penguin-core";
import type { SandboxDimension, SandboxSettings } from "@prismshadow/penguin-core/plugin";
import {
  HttpError,
  isMissingCredential,
  modelCredentialMissing,
} from "@prismshadow/penguin-library-http/errors";
import { badRequest } from "@prismshadow/penguin-library-http/validate";
import type {
  ApprovalMode,
  MessagingChannel,
  SessionIndex,
  SessionInfo,
  SessionOrigins,
  SessionSandbox,
  SessionSandboxPreset,
  UnavailableSandboxBackend,
} from "./session.js";
import type { SessionStatus } from "./session.js";
import type { SessionRuntimes, SessionDefaultModel, SessionServiceEvent } from "./ports.js";
import type { SessionRow } from "./repos/sessions.js";
import type { TraceSessionRow } from "@prismshadow/penguin-library-trace/repos/trace-index";
import {
  listCategory,
  listingMarksOf,
  readRecordedSource,
  sourceSeenBy,
  unrunSource,
  type ListingView,
} from "./listing.js";
import { traceFilePath } from "./trace-file-path.js";
import { sessionIdCreatedAt } from "./session-id.js";

export { sessionIdCreatedAt };
import { matchesWorkspaceGroup } from "@prismshadow/penguin-library-workspace/workspace-group";
import { aboveSandboxCeiling } from "./sandbox-ceiling.js";
import { refuseSystemAgentSessions } from "./system-agent.js";
import type { Telemetry } from "@prismshadow/penguin-library-observability/telemetry";
import { spanIn, timeIn } from "@prismshadow/penguin-library-observability/telemetry";

/** A stored policy's network level as the composer names it. */
function networkOf(policy: SandboxSettings): SessionSandbox["network"] {
  return policy.network ?? "open";
}

/**
 * A stored policy as the composer sees it, with which of its levels this server can enforce:
 * `dimensions` is what the mounted sandbox backends implement between them — none on a
 * deployment that has not installed one. `unavailable` is each backend that is enabled but
 * failed to load or failed its check, with why; one for another platform is not among them.
 * `presets` is the Sandbox card's table the composer names levels by, when there is one; the
 * policy is `advanced` when it holds what no preset shows (masked paths, a read-only temp).
 * `switchOn` is the card's switch, when the server reports it. Given the server's settings
 * (`ceiling`), each preset wider than them is marked `aboveCeiling`, by the comparison
 * `applySandboxPick` refuses a non-admin's pick with.
 */

/**
 * The refusal of a Session created with no model in a Project that has no default model: a new
 * Project starts with none until its owner chooses one. Worded for every caller — the Web App,
 * the CLI, the Agent API — so it names both ways out.
 */
export const NO_DEFAULT_MODEL_MESSAGE =
  "This Project has no default model. Name the model for this Session (provider and model id), or set the Project's default model first: Default model settings on the Models page, or `penguin config model default --provider <group> --model-id <id>`.";

export function sessionSandboxOf(
  policy: SandboxSettings,
  dimensions: readonly SandboxDimension[] = [],
  unavailable: readonly UnavailableSandboxBackend[] = [],
  presets?: readonly SessionSandboxPreset[],
  switchOn?: boolean,
  ceiling?: SandboxSettings,
): SessionSandbox {
  const masksPaths = (policy.maskPaths ?? []).length > 0;
  const advanced = masksPaths || policy.writableTemp === false;
  const above = (p: SessionSandboxPreset) =>
    ceiling !== undefined &&
    aboveSandboxCeiling(p, { mode: ceiling.mode, network: networkOf(ceiling) }) !== null;
  return {
    mode: policy.mode,
    network: networkOf(policy),
    confinementSupported: dimensions.includes("fs-write"),
    noNetworkSupported: dimensions.includes("network"),
    localNetworkSupported: dimensions.includes("network-local"),
    maskPathsSupported: dimensions.includes("mask-paths"),
    ...(masksPaths ? { masksPaths: true } : {}),
    unavailableBackends: unavailable.map(({ name, reason }) => ({ name, reason })),
    ...(presets !== undefined
      ? { presets: presets.map((p) => ({ ...p, ...(above(p) ? { aboveCeiling: true } : {}) })) }
      : {}),
    ...(advanced ? { advanced: true } : {}),
    ...(switchOn !== undefined ? { switchOn } : {}),
  };
}

/**
 * `base` with the composer's picks laid over it — the mask paths and the temp directory stay
 * what the snapshot holds. A non-admin may tighten but never loosen past the server's settings
 * (`defaults`): the admin's sandbox is the ceiling for everyone else, per Session or not.
 */
export function applySandboxPick(
  base: SandboxSettings,
  pick: Partial<SessionSandbox>,
  defaults: SandboxSettings,
  isAdmin: boolean,
  localNetworkSupported = false,
): SandboxSettings {
  const mode = pick.mode ?? base.mode;
  const network = pick.network ?? networkOf(base);
  // Picking a level no backend here can enforce would make every command fail closed; say so
  // now instead. A policy that already holds it (a backend went away) fails at the command.
  if (pick.network === "local" && !localNetworkSupported) {
    throw new HttpError(
      400,
      "sandbox_unsupported",
      "No sandbox backend on this server can limit the network to localhost.",
    );
  }
  if (!isAdmin) {
    const above = aboveSandboxCeiling(
      { mode, network },
      { mode: defaults.mode, network: networkOf(defaults) },
    );
    if (above === "mode") {
      throw new HttpError(
        403,
        "sandbox_forbidden",
        `Only an administrator can give a Session more filesystem access than the server's sandbox settings (${defaults.mode}).`,
      );
    }
    if (above === "network") {
      throw new HttpError(
        403,
        "sandbox_forbidden",
        `Only an administrator can give a Session more network access than the server's sandbox settings (${networkOf(defaults)}).`,
      );
    }
  }
  const { network: _dropped, ...rest } = base;
  return { ...rest, mode, ...(network === "open" ? {} : { network }) };
}

/**
 * How far past `session-` a prefix filter may reach: a completion asks by the keystrokes its
 * user typed, not by whole ids, so the bound is a guard against absurd requests rather than a
 * shape rule — every real query is far shorter.
 */
export const SESSION_ID_PREFIX_EXTRA_MAX = 64;

/** One row of the dashboard's Project overview (qa: GET /api/projects/:id/sessions/overview). */
export interface SessionActivityInfo {
  sessionId: string;
  /** The Agent the Session belongs to (SessionInfo.agentId): opening it makes that Agent current. */
  agentId: string;
  /** The Workspace path as the Session carries it (SessionInfo.workspace). */
  workspace: string;
  status: SessionStatus;
  /** Whether a Task has been started (SessionInfo.hasTrace): a Session that never ran has nothing to review. */
  hasTrace: boolean;
  /** SessionInfo.lastActiveAt — what the read/unread marker is compared against. */
  lastActiveAt: string;
  /** SessionInfo.title; absent while none has been generated. */
  title?: string;
  /**
   * SessionInfo.source: how the Session came to be. The dashboard leaves a subagent Session
   * out of its counts — it belongs to the conversation that spawned it, which is the row the
   * sidebar shows and the one a person opens.
   */
  source?: SessionSource;
}

/** Stands in for the organization map when company mode is not wired in (tests, older assemblies). */
const EMPTY_ORG_IDS: ReadonlyMap<string, string> = new Map();

/**
 * Whether an organization owns a row — the one rule behind the list's `excludeOrg` and the
 * dashboard's overview. The durable `client` stamp answers first: it survives the
 * organization and is inherited by sub-sessions, which no cache names. `orgIds` (the
 * Project's organization map) catches a row the reconcile pass has not stamped yet.
 */
function isOrgOwned(row: SessionRow, orgIds: ReadonlyMap<string, string>): boolean {
  return row.client === "org" || orgIds.has(row.sessionId);
}

/**
 * The order a Session list is served in: `created` (the default) is newest creation first;
 * `activity` is most recent `lastActiveAt` first — the order the sidebar displays, and the only
 * one an {@link ActivityCursor} pages.
 */
export type SessionListOrder = "created" | "activity";

/** A row's place in the activity order; as a `before` cursor, the last row the client holds. */
export interface ActivityCursor {
  lastActiveAt: string;
  sessionId: string;
}

/** One row the listing rule files in a category (SessionService.archivedRows, activeRows). */
export interface ArchivedRow {
  row: SessionRow;
  /** The source the row was classified by; absent while its Trace head is unread. */
  source?: SessionSource;
  /** Whether a Trace record exists: what toInfo takes for this row. */
  hasTrace: boolean;
}

/**
 * The activity order: `lastActiveAt` descending, ties broken by `sessionId` descending; negative
 * when `a` is the more recent. Plain `<` / `>` on both fields, never `localeCompare`: the client
 * derives the cursor from a row and the server slices on it, so both sides must agree on one
 * total order, and ICU collation (case, punctuation) is not one they can share. Stamps are ISO
 * 8601 and ids ASCII, so this is code-point order.
 */
export function compareActivityDesc(a: ActivityCursor, b: ActivityCursor): number {
  if (a.lastActiveAt !== b.lastActiveAt) return a.lastActiveAt > b.lastActiveAt ? -1 : 1;
  if (a.sessionId !== b.sessionId) return a.sessionId > b.sessionId ? -1 : 1;
  return 0;
}

/** The `created` order, unchanged since before the activity order existed. */
function compareCreatedDesc(a: SessionRow, b: SessionRow): number {
  return b.createdAt.localeCompare(a.createdAt) || b.sessionId.localeCompare(a.sessionId);
}

/**
 * A slice of a Session list: `offset` rows skipped (the `created` contract, also accepted under
 * `activity`), or every row strictly below `before` in the activity order.
 */
export type SessionListPaging =
  { offset: number; limit: number } | { before: ActivityCursor; limit: number };

export interface SessionServiceDeps {
  root: string;
  /** Telemetry's session-list segments (PRFC-0008); absent or off, nothing is timed. */
  telemetry?: Telemetry;
  sessions: SessionIndex;
  /**
   * The host's Agent factory, injected by the assembly: the host's core instance owns the
   * plugin library a hot-pushed platform configures — a library-bundled core would initialize
   * a default Agent without one from its own unconfigured defaults.
   */
  createAgent: typeof createAgent;
  manager: SessionRuntimes;
  projectConfig: SessionDefaultModel;
  /** In-process origin registry derived from session_meta (the DB stores no source column). */
  sources: SessionOrigins;
  /** Trace-file index: discovery / adoption / stats serve from it (mtime-gated reconciler; no per-request walks). */
  traceIndex: TraceIndex;
  /** The index rows themselves (files and sessions), for the reads the service does directly. */
  traceStore: TraceIndexStore;
  /**
   * Admin proxy-settings threading (same getter the session loader passes, see
   * createCoreSessionLoader): the runtime created here is adopted by the manager and
   * runs the Session's first Task, so it needs the command-subprocess proxy policy too.
   */
  proxyEnv?: () => ProxyEnvPolicy | null;
  /**
   * Harness-control env threading (same policy the session loader passes): the server's
   * API URL/token plus the Session coordinates, injected into command subprocesses so
   * agents can drive the harness back through the CLI/API.
   */
  controlEnv?: (ctx: ControlEnvContext) => Record<string, string>;
  /**
   * PATH threading (same getter the session loader passes): the shim directory holding
   * this harness's own `penguin`, put in front of every command an Agent runs.
   */
  pathPrepend?: () => string[];
  /**
   * Tells every user of a Project that a Session now exists. The list only ever learns
   * about rows it did not create itself from this: a Session started by the CLI, by
   * another tab, by a schedule, or by an agent spawning a child sat invisible until the
   * next full reload without it. Optional so the service keeps unit-testing without a
   * channel registry; absent means nobody is told.
   */
  notifyProjectUsers?: (projectId: string, event: SessionServiceEvent) => void;
  /**
   * The channel of the Session's ENABLED messaging binding, or null when none is enabled
   * (SessionInfo.messagingChannel, the sidebar row's per-channel indicator — saved-but-
   * disabled configs stay off the row). A lookup lambda rather than the repo, so the
   * service stays decoupled from the bindings table; absent (older assemblies/tests)
   * means the field is never set.
   */
  messagingChannel?: (sessionId: string) => MessagingChannel | null;
  /**
   * Company mode: the organization owning a Session (a desk session, or a session
   * contributing to a ticket), for `SessionInfo.orgId` — development mode's list hides
   * those rows, the company sidebar groups them. Two shapes because the two flows cost
   * differently: the single-Session GET asks about one id, a list asks once for the whole
   * Project and looks its rows up in the returned map, so a long list never costs a query
   * per row. Lambdas rather than the repo, so the service stays decoupled from the
   * company-mode caches; absent (older assemblies/tests) means the field is never set.
   */
  orgIdOfSession?: (sessionId: string) => string | undefined;
  orgIdsOfProject?: (projectId: string) => ReadonlyMap<string, string>;
  /** Spawn-confinement getter (the sandbox module's), forwarded into core beside proxyEnv. */
  confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null;
  /** The server's Sandbox settings: what a new Session's policy is snapshotted from. */
  sandboxDefaults?: () => SandboxSettings;
  /** Host-owned model-request hooks, forwarded to core for every Session LLM. */
  assembly?: AgentAssembly;
  /** The dimensions the mounted sandbox backends implement between them (none when absent). */
  sandboxDimensions?: () => readonly SandboxDimension[];
  /** The enabled sandbox backends that failed to load or failed their check, with why. */
  sandboxUnavailable?: () => readonly UnavailableSandboxBackend[];
  /** The names of the sandbox backends in use, in routing preference (none when absent). */
  sandboxBackends?: () => readonly string[];
  /** The Sandbox card's presets table, in table order (absent: the view carries none). */
  sandboxPresets?: () => readonly SessionSandboxPreset[];
  /** The Sandbox card's switch: whether new Sessions start confined (absent: not reported). */
  sandboxSwitchOn?: () => boolean;
  /** The approval mode a new Session starts with when its request names none (the default preset's). */
  sandboxDefaultApproval?: () => ApprovalMode | undefined;
}

export class SessionService {
  constructor(private readonly deps: SessionServiceDeps) {}

  /** The policy a new Session starts with: the server's Sandbox settings. */
  defaultSandbox(): SandboxSettings {
    return this.deps.sandboxDefaults?.() ?? { mode: "danger-full-access" };
  }

  /** Whether this server can enforce the `local` network level right now. */
  localNetworkSupported(): boolean {
    return this.sandboxDimensions().includes("network-local");
  }

  private sandboxDimensions(): readonly SandboxDimension[] {
    return this.deps.sandboxDimensions?.() ?? [];
  }

  /** A policy as the composer sees it, with which of its levels this server can enforce. */
  sandboxView(policy: SandboxSettings): SessionSandbox {
    const backends = this.deps.sandboxBackends?.() ?? [];
    return {
      ...sessionSandboxOf(
        policy,
        this.sandboxDimensions(),
        this.deps.sandboxUnavailable?.() ?? [],
        this.deps.sandboxPresets?.(),
        this.deps.sandboxSwitchOn?.(),
        this.defaultSandbox(),
      ),
      ...(backends.length > 0 ? { backendsInUse: [...backends] } : {}),
    };
  }

  /**
   * What a new Session starts from, as the composer's draft reads it (the chat defaults): the
   * settings' policy, plus the approval mode the default preset gives a request naming none.
   */
  defaultsView(): SessionSandbox {
    const approval = this.deps.sandboxDefaultApproval?.();
    return {
      ...this.sandboxView(this.defaultSandbox()),
      ...(approval !== undefined ? { defaultApprovalMode: approval } : {}),
    };
  }

  /**
   * The approval mode a Session created without one starts with. An organization's Session
   * keeps `allow-all`: its runtime names the mode it wants, and nobody is there to answer an
   * ask a preset might bring. The other unattended creators — a scheduled run, a workbench —
   * pass `allow-all` themselves (scheduler.ts, workbenches/service.ts).
   */
  private startApproval(requested: ApprovalMode | undefined, client?: string): ApprovalMode {
    if (requested !== undefined) return requested;
    if (client === "org") return "allow-all";
    return this.deps.sandboxDefaultApproval?.() ?? "allow-all";
  }

  /** A Session's policy: its snapshot, or — for a row from before snapshots — the settings. */
  sandboxOf(row: SessionRow): SandboxSettings {
    return row.sandbox ?? this.defaultSandbox();
  }

  /**
   * The policy a pick would give one Session, checked — the non-admin ceiling and what this
   * server can enforce — and not written: a PATCH checks every field before it writes any.
   */
  pickSandbox(row: SessionRow, pick: Partial<SessionSandbox>, isAdmin: boolean): SandboxSettings {
    return applySandboxPick(
      this.sandboxOf(row),
      pick,
      this.defaultSandbox(),
      isAdmin,
      this.localNetworkSupported(),
    );
  }

  /** Stores one Session's policy (`pickSandbox`'s): its next command runs under it. */
  updateSandbox(sessionId: string, policy: SandboxSettings): void {
    this.deps.sessions.updateSandbox(sessionId, policy);
  }

  /**
   * The dashboard's read: every non-archived Session of the Project over every Agent, as the
   * facts it counts from and the lines it lists. Off the index and the manager and nothing
   * else — no Trace discovery: `hasTrace` is the row's own flag, and the counts are about
   * this moment. Read versus unread is the client's (a per-browser marker), which is
   * why this hands over facts rather than totals.
   *
   * An organization's rows are left out by the same rule as the sidebar's list (which always
   * asks with `excludeOrg`): the page counts the sidebar's dots, so a Session it names must
   * be one the sidebar draws.
   */
  async sessionsOverview(projectId: string): Promise<SessionActivityInfo[]> {
    const orgIds = this.deps.orgIdsOfProject?.(projectId) ?? EMPTY_ORG_IDS;
    const rows = this.deps.sessions
      .listByProject(projectId)
      .filter((row) => (row.archivedAt ?? null) === null && !isOrgOwned(row, orgIds));
    return Promise.all(
      rows.map(async (row) => {
        const hasTrace = row.hasTrace === true;
        // The origin comes from the same registry the list classifies with (sourceOf: the
        // in-process entry, else the index's registration-time facts — no file is read).
        const source = await this.sourceOf(row, hasTrace);
        return {
          sessionId: row.sessionId,
          agentId: row.agentId,
          workspace: row.workspace,
          status: this.deps.manager.statusOf(row.sessionId),
          hasTrace,
          lastActiveAt: row.lastActiveAt,
          ...(row.title !== null ? { title: row.title } : {}),
          ...(source !== undefined ? { source } : {}),
        };
      }),
    );
  }

  /**
   * DB row -> SessionInfo (run status and pending approval count come from session-manager).
   * Async because `source` is derived from session_meta: a registry miss (Session predating
   * this process) falls back to reading the Trace head once (see sourceOf). `traces` is the
   * list flow's one-walk discovery result; without it a miss locates the shard itself.
   * `archived` is the listing rule's answer (listCategory), not the bare mark: a background
   * Session the user never kept reads archived, and a subagent with a stray mark does not.
   *
   * `orgIds` is the list flow's one-query organization map (see listSessions); without it the
   * organization is a point lookup, which is what the single-Session paths want. `view` is who
   * is reading (sourceSeenBy): a server that adopted this one sees its earlier Sessions as CLI
   * tasks, in `source` and `archived` alike.
   */
  async toInfo(
    row: SessionRow,
    hasTrace: boolean,
    orgIds?: ReadonlyMap<string, string>,
    view?: ListingView,
  ): Promise<SessionInfo> {
    const source = await this.sourceOf(row, hasTrace, view);
    const messagingChannel = this.deps.messagingChannel?.(row.sessionId) ?? null;
    const orgId = orgIds ? orgIds.get(row.sessionId) : this.deps.orgIdOfSession?.(row.sessionId);
    const backgroundTasks = this.deps.manager.backgroundTasksOf(row.sessionId);
    const pendingModel = this.deps.manager.pendingModel(row.sessionId);
    return {
      sessionId: row.sessionId,
      projectId: row.projectId,
      agentId: row.agentId,
      provider: row.provider,
      modelId: row.modelId,
      ...(pendingModel ? { pendingModel } : {}),
      workspace: row.workspace,
      approvalMode: row.approvalMode,
      sandbox: this.sandboxView(this.sandboxOf(row)),
      ...(row.thinkingLevel ? { thinkingLevel: row.thinkingLevel } : {}),
      ...(row.title !== null ? { title: row.title } : {}),
      ...(source !== undefined ? { source } : {}),
      createdAt: row.createdAt,
      lastActiveAt: row.lastActiveAt,
      status: this.deps.manager.statusOf(row.sessionId),
      pendingApprovalCount: this.deps.manager.pendingApprovalCount(row.sessionId),
      pendingFollowUpCount: this.deps.manager.pendingFollowUpCount(row.sessionId),
      hasTrace,
      archived: listCategory(source, listingMarksOf(row)) === "archived",
      ...(messagingChannel !== null ? { messagingChannel } : {}),
      ...(orgId !== undefined ? { orgId } : {}),
      ...(row.client !== null && row.client !== undefined ? { client: row.client } : {}),
      ...(backgroundTasks !== undefined ? { backgroundTasks } : {}),
    };
  }

  /**
   * A Session's source, with session_meta as the single source of truth: the in-process
   * registry answers first (populated at creation / subagent registration / forks / adoption /
   * index registration); on a miss (a Session created before this process started) the
   * trace index's registration-time facts answer — the reconciler head-read the earliest
   * shard once when the file first appeared, so no file is touched here. A head that records
   * no source is read with the row's client (readRecordedSource). A Session with no Trace yet
   * is NOT cached — its meta appears with the first run — and reads as its row says
   * (unrunSource): the organization runtime's as `company`, the Agent API's as `api`, any other
   * as unknown. What the reader sees of it (sourceSeenBy) is applied last and never cached.
   */
  private async sourceOf(
    row: SessionRow,
    hasTrace: boolean,
    view?: ListingView,
  ): Promise<SessionSource | undefined> {
    return sourceSeenBy(await this.recordedSourceOf(row, hasTrace), row.createdAt, view);
  }

  /** The source as recorded (see sourceOf), whoever reads it. */
  private async recordedSourceOf(
    row: SessionRow,
    hasTrace: boolean,
  ): Promise<SessionSource | undefined> {
    const known = this.deps.sources.get(row.sessionId);
    if (known !== undefined) return readRecordedSource(known, row.client);
    if (!hasTrace) return unrunSource(row.client);
    const facts = this.deps.traceStore.getSession(row.sessionId);
    if (!facts?.metaRead) return undefined; // Unreadable/unregistered: stay unknown, retry on the next list.
    this.deps.sources.set(row.sessionId, facts.source);
    return readRecordedSource(facts.source, row.client);
  }

  /** Whether this Session already has a Trace record (a Task has been run): answered by the index (reconciled first). */
  async hasTrace(row: SessionRow): Promise<boolean> {
    return (await this.discoverTraces(row.projectId, row.agentId)).has(row.sessionId);
  }

  /**
   * The list category of a row (see listCategory): none for a `subagent` or `company` Session,
   * whatever its marks, which the list never serves; otherwise archived when the user archived
   * it or when a program opened it and the user has not kept it, else active.
   */
  private async categoryOf(
    row: SessionRow,
    hasTrace: boolean,
    view?: ListingView,
  ): Promise<SessionCategory | null> {
    return listCategory(await this.sourceOf(row, hasTrace, view), listingMarksOf(row));
  }

  /**
   * Where one row is listed, for a caller holding just the row (a PATCH, the archive page's
   * batches). A row the registry already classified costs nothing; any other is looked up
   * through the trace index once (hasTrace reconciles the Agent), so a subagent Session is
   * known for one even before any list has walked it.
   */
  async listingOf(row: SessionRow, view?: ListingView): Promise<SessionCategory | null> {
    const known = this.deps.sources.get(row.sessionId) !== undefined;
    return this.categoryOf(row, known ? row.hasTrace === true : await this.hasTrace(row), view);
  }

  /**
   * List, sorted by createdAt descending — or, with `order: "activity"`, by lastActiveAt
   * descending (ties by sessionId, see {@link compareActivityDesc}). Every row is served
   * **straight from the DB**, whichever client created it, with no Trace directory scanning —
   * the answer to many-session sidebar reloads re-walking the filesystem on every request (#139).
   * Sessions living only in the Trace directory were adopted into the index by the
   * boot-time sweep (`adoptUnmanagedTraceSessions`), so listing never discovers. One
   * lazy discovery walk still runs for a list call that contains rows this process has
   * not classified yet (no in-process source entry): it supplies the Trace locations for
   * the one-time head reads and backfills the `has_trace` cache; once every row is
   * classified, list calls touch only the DB.
   *
   * Optional `paging` returns just that slice (the sidebar pages with limit+1 to detect
   * "has more"); slicing happens before toInfo, so per-request source derivation (lazy
   * Trace-head reads) stays bounded by the page size.
   *
   * The `before` form pages the activity order by cursor: only rows strictly below it are
   * walked and served. An offset cannot page that order, because a row below the offset that
   * becomes active moves above it and the next page would skip a row; a cursor stays put — the
   * moved row is simply not served again (the client learns of it from `session_state`). The
   * offset form keeps serving the `created` order exactly as before.
   *
   * `category` filters to one list (the sidebar's `active`, the archive page's `archived`)
   * **before** paging, so offset/limit page within the category. Filtering needs each walked
   * row's category (a possible Trace-head read per row, cached in the sources registry);
   * without `withCounts` the walk stops as soon as the requested page is complete.
   * `withCounts` classifies every row, a cursor or not, and returns per-category totals over
   * the whole list — plus the same totals broken down by Workspace path, and each path's
   * newest Session's `createdAt`, once over every category (`workspaceLatest`, the Workspace
   * picker's "recently used") and once over the active ones (`workspaceLatestActive`) — so the
   * sidebar can list every Workspace that holds active Sessions (not only the ones its loaded
   * pages happen to touch) and place the groups by the recency of what they show, all without
   * loading them.
   *
   * `workspaceGroup` filters the same way, to one Workspace group (see workspace-group.ts),
   * so a sidebar grouped by Workspace pages each group down its OWN stream instead of
   * sharing one per-Agent cursor — without it, one group's "load more" consumes the page
   * its siblings were about to read, and their rows move on screen untouched. The two
   * filters compose; the returned counts stay whole-Agent either way.
   *
   * A `subagent` or `company` Session — a child its parent's Agent panel opens, company mode's
   * desk and ticket Sessions — belongs to no category (listCategory), whatever its marks: every
   * classified form of the list (`category`, `workspaceGroup` or `withCounts`) leaves it out of
   * the page, the totals, the Workspace breakdown and its stamps alike. The plain form, which
   * classifies nothing, still serves every row.
   *
   * `excludeOrg` drops the rows an organization owns (its desk and ticket sessions, and the
   * sub-sessions they spawned) from the stream BEFORE anything else looks at it — the page,
   * `counts`, `workspaceCounts`, both Workspace stamps and the limit+1 "has more" all describe the
   * same own-rows stream. It is what development mode's list asks for: that list draws the
   * user's own conversations, and a total or a stamp that still counted a desk or a ticket
   * session would make its Workspace appear as a group the list can never fill. The rule above
   * does not replace it: a person's conversation attached to a ticket is stamped `org` but
   * stays `user`, and a row the organization caches name before the reconcile pass stamps it
   * reads as `user`. Without the flag every row is served, whichever client created it, but
   * for that rule.
   *
   * `sessionIdPrefix` narrows the same stream to the rows whose id starts it, before the sort,
   * the classification and the paging — one walk over a filtered map instead of a page taken
   * from an unfiltered order. The command palette's session completion asks with the prefix
   * the user has typed, and an answer cut at a page boundary would leave a session one page
   * below permanently unnameable. Not a countable filter: counts describe the list a caller
   * pages, and a prefix query pages nothing.
   *
   * `view` is who reads the list (sourceSeenBy): every row is classified and served as that
   * reader sees it.
   *
   * A prefix query is also the one place Sessions that have a Trace but no index row surface:
   * a boot-time adoption owns registering those, and in between they are nameable by nothing —
   * the single GET answers 404 just the same. On the plain prefix query (no category, no
   * Workspace filter, no counts) the reconciled trace index's own head facts are served for
   * the ids no row holds, as pseudo rows carrying what the head read (title, Workspace, model,
   * timestamps, the listing rule read with no marks); an id an index row holds is never
   * duplicated, and the pseudo rows fill what remains of the asked page size, newest first.
   */
  async listSessions(
    projectId: string,
    agentId: string,
    opts: {
      paging?: SessionListPaging;
      search?: string;
      order?: SessionListOrder;
      category?: SessionCategory;
      workspaceGroup?: string;
      withCounts?: boolean;
      excludeOrg?: boolean;
      sessionIdPrefix?: string;
      view?: ListingView;
    } = {},
  ): Promise<{
    sessions: SessionInfo[];
    counts?: SessionCategoryCounts;
    workspaceCounts?: Record<string, SessionCategoryCounts>;
    workspaceLatest?: Record<string, string>;
    workspaceLatestActive?: Record<string, string>;
  }> {
    const {
      paging,
      order = "created",
      category,
      workspaceGroup,
      withCounts,
      excludeOrg,
      sessionIdPrefix,
      view,
    } = opts;
    // The prefix narrows inside the walk (see walkRows): before the hydration pass, so the
    // query pays only for the rows it can serve.
    const { rows, orgIds, traces } = await this.walkRows(
      projectId,
      agentId,
      excludeOrg === true,
      sessionIdPrefix,
    );

    const needle = opts.search?.trim().toLowerCase();
    const candidates = [...rows.values()];
    const matches = needle
      ? candidates.filter((row) =>
          [row.title, row.sessionId, row.workspace, row.agentId].some((value) =>
            value?.toLowerCase().includes(needle),
          ),
        )
      : candidates;
    const sorted = matches.sort(order === "activity" ? compareActivityDesc : compareCreatedDesc);
    // The rows a cursor leaves to serve are a suffix of the activity order: those from `start` on.
    const before = paging && "before" in paging ? paging.before : undefined;
    let start = 0;
    if (before) {
      const below = sorted.findIndex((row) => compareActivityDesc(row, before) > 0);
      start = below === -1 ? sorted.length : below;
    }
    const skip = paging && "offset" in paging ? paging.offset : 0;
    const rowHasTrace = (row: SessionRow): boolean =>
      traces ? traces.has(row.sessionId) : row.hasTrace === true;
    const toPage = (page: SessionRow[]) =>
      Promise.all(page.map((row) => this.toInfo(row, rowHasTrace(row), orgIds, view)));

    // No classification asked for: slice straight away (the pre-category behavior).
    if (category === undefined && workspaceGroup === undefined && !withCounts) {
      const from = start + skip;
      const page = await toPage(paging ? sorted.slice(from, from + paging.limit) : sorted);
      const extras =
        sessionIdPrefix !== undefined
          ? await this.traceOnlyInfos(projectId, agentId, {
              prefix: sessionIdPrefix.toLowerCase(),
              known: new Set(rows.keys()),
              ...(excludeOrg && orgIds.size > 0 ? { orgIds } : {}),
              leftToServe: paging
                ? Math.max(0, paging.limit - page.length)
                : SessionService.TRACE_ONLY_CAP,
            })
          : [];
      return { sessions: extras.length === 0 ? page : [...page, ...extras] };
    }

    const want = paging ? skip + paging.limit : Infinity;
    const counts: SessionCategoryCounts = { active: 0, archived: 0 };
    const workspaceCounts: Record<string, SessionCategoryCounts> = {};
    const workspaceLatest: Record<string, string> = {};
    const workspaceLatestActive: Record<string, string> = {};
    const matched: SessionRow[] = [];
    for (const [i, row] of sorted.entries()) {
      // Rows above a cursor are the client's already: never served, and classified only for
      // the totals, which are whole-list.
      const servable = i >= start;
      if (!servable && !withCounts) continue;
      if (!withCounts && matched.length >= want) break;
      const cat = await this.categoryOf(row, rowHasTrace(row), view);
      // A subagent or company Session is in no category: neither served nor counted, nor
      // stamped on its Workspace, so no total describes a row the list cannot serve.
      if (cat === null) continue;
      counts[cat] += 1;
      if (withCounts) {
        const ws = (workspaceCounts[row.workspace] ??= { active: 0, archived: 0 });
        ws[cat] += 1;
        // A path's newest Session by creation, whichever order the walk is in — and apart, its
        // newest active one: an archived Session must not move a sidebar group it is not in.
        const latest = workspaceLatest[row.workspace];
        if (latest === undefined || row.createdAt.localeCompare(latest) > 0) {
          workspaceLatest[row.workspace] = row.createdAt;
        }
        const latestActive = workspaceLatestActive[row.workspace];
        if (
          cat === "active" &&
          (latestActive === undefined || row.createdAt.localeCompare(latestActive) > 0)
        ) {
          workspaceLatestActive[row.workspace] = row.createdAt;
        }
      }
      const wanted =
        servable &&
        (category === undefined || cat === category) &&
        (workspaceGroup === undefined || matchesWorkspaceGroup(row.workspace, workspaceGroup));
      if (wanted && matched.length < want) matched.push(row);
    }
    const sessions = await toPage(paging ? matched.slice(skip, want) : matched);
    return withCounts
      ? { sessions, counts, workspaceCounts, workspaceLatest, workspaceLatestActive }
      : { sessions };
  }

  /**
   * The archive page's walk (services/archived-sessions-service.ts): every row of the Agent the
   * listing rule files as archived — the rows `listSessions` serves with `category: "archived"`
   * and `excludeOrg`, classified the same way — with the source each was classified by and
   * whether it has a Trace. It builds no SessionInfo: the page makes one (toInfo) only for the
   * rows a response carries, so a request costs a classification per archived row, not a full
   * row view per archived row. `view` is who reads it, as for listSessions.
   */
  async archivedRows(
    projectId: string,
    agentId: string,
    view?: ListingView,
  ): Promise<ArchivedRow[]> {
    return this.rowsInCategory(projectId, agentId, "archived", view);
  }

  /**
   * The sidebar's share of the Agent (services/workspace-archive.ts, the "delete workspace"
   * route): every row the listing rule files as active — the rows `listSessions` serves with
   * `category: "active"` and `excludeOrg`, classified the same way, loaded or not. `view` is
   * who reads it, as for listSessions.
   */
  async activeRows(projectId: string, agentId: string, view?: ListingView): Promise<SessionRow[]> {
    return (await this.rowsInCategory(projectId, agentId, "active", view)).map(({ row }) => row);
  }

  /** The walk archivedRows and activeRows share: the Agent's own rows in one category. */
  private async rowsInCategory(
    projectId: string,
    agentId: string,
    category: SessionCategory,
    view?: ListingView,
  ): Promise<ArchivedRow[]> {
    const { rows, traces } = await this.walkRows(projectId, agentId, true);
    const out: ArchivedRow[] = [];
    for (const row of rows.values()) {
      const hasTrace = traces ? traces.has(row.sessionId) : row.hasTrace === true;
      const source = await this.sourceOf(row, hasTrace, view);
      if (listCategory(source, listingMarksOf(row)) !== category) continue;
      out.push({ row, hasTrace, ...(source !== undefined ? { source } : {}) });
    }
    return out;
  }

  /**
   * What a plain prefix query may spend on Sessions the index holds no row for
   * (see {@link listSessions}): unbound at the asked page size when one was asked, this
   * default otherwise — and the id-prefix query never grows past what the completion asks.
   */
  private static readonly TRACE_ONLY_CAP = 20;

  /**
   * The prefix-matched Sessions that have a Trace but no index row, as pseudo
   * {@link SessionInfo}s (see {@link listSessions}): the trace index's head facts
   * (sessionMeta read at its last reconcile), newest activity first, capped at what the
   * page still has room for. Light on purpose: the reconcile is the same once-per-mtime
   * walk every other list path pays, and the facts are one indexed read.
   */
  private async traceOnlyInfos(
    projectId: string,
    agentId: string,
    args: {
      prefix: string;
      /** The ids the index rows already answer — an id here is never duplicated. */
      known: ReadonlySet<string>;
      /** An organization-stamped id leaves an own-rows stream (same rule as walkRows). */
      orgIds?: { has(id: string): boolean };
      leftToServe: number;
    },
  ): Promise<SessionInfo[]> {
    if (args.leftToServe === 0) return [];
    await this.deps.traceIndex.reconcileAgent(projectId, agentId);
    const facts = this.deps.traceStore
      .listSessionsByAgent(projectId, agentId)
      .filter(
        (f) =>
          f.sessionId.toLowerCase().startsWith(args.prefix) &&
          !args.known.has(f.sessionId) &&
          (args.orgIds === undefined || !args.orgIds.has(f.sessionId)),
      )
      .sort((a, b) => (b.firstTs ?? "").localeCompare(a.firstTs ?? ""))
      .slice(0, args.leftToServe);
    return facts.map((f) => this.traceOnlyInfo(f));
  }

  /** One trace-only Session as the prefix query serves it (see {@link traceOnlyInfos}). */
  private traceOnlyInfo(facts: TraceSessionRow): SessionInfo {
    // A head written before the source was required records none; no index row backs the
    // read-with-client fallback (readRecordedSource takes a row), so it stays unknown.
    const source = facts.source === null ? undefined : facts.source;
    const first = facts.firstTs ?? new Date(0).toISOString();
    return {
      sessionId: facts.sessionId,
      projectId: facts.projectId,
      agentId: facts.agentId,
      provider: facts.provider ?? "",
      modelId: facts.modelId ?? "",
      workspace: facts.workspace,
      approvalMode: "allow-all",
      sandbox: this.sandboxView(this.defaultSandbox()),
      ...(facts.title !== null ? { title: facts.title } : {}),
      ...(source !== undefined ? { source } : {}),
      createdAt: first,
      lastActiveAt: first,
      status: this.deps.manager.statusOf(facts.sessionId),
      pendingApprovalCount: 0,
      pendingFollowUpCount: 0,
      hasTrace: true,
      archived: listCategory(source, { archivedAt: null, keptAt: null }) === "archived",
    };
  }

  /**
   * The rows a list walk starts from: the Agent's index rows, an organization's left out when
   * `excludeOrg` asks (see listSessions), with the Project's organization map; and when any row
   * predates this process, the one reconciled Trace discovery (`traces`) that lets every row be
   * classified without per-row work and backfills the `has_trace` cache. Steady state —
   * every row classified — skips the discovery and leaves `traces` absent.
   */
  private async walkRows(
    projectId: string,
    agentId: string,
    excludeOrg: boolean,
    sessionIdPrefix?: string,
  ): Promise<{
    rows: Map<string, SessionRow>;
    orgIds: ReadonlyMap<string, string>;
    traces: ReadonlySet<string> | undefined;
  }> {
    const rows = timeIn(
      this.deps.telemetry,
      "sessions.list.sql",
      {},
      () =>
        new Map(this.deps.sessions.listByAgent(projectId, agentId).map((r) => [r.sessionId, r])),
      (r) => ({ attrs: { rows: r.size } }),
    );
    // One query for the whole Project's organization-owned sessions, looked up per row
    // below: the company caches are small, and a lookup per row would put a statement
    // behind every entry of a long sidebar list.
    const orgIds = this.deps.orgIdsOfProject?.(projectId) ?? EMPTY_ORG_IDS;
    if (excludeOrg) {
      // The durable `client` stamp answers first: it survives the organization and is
      // inherited by sub-sessions, which no cache names. The caches catch a row the
      // reconcile pass has not stamped yet.
      for (const [id, row] of rows) if (row.client === "org" || orgIds.has(id)) rows.delete(id);
    }
    // A prefix query narrows before the hydration pass: the pass exists to classify the rows
    // the list serves, and the palette's completion serves only the rows whose id starts the
    // prefix — the rest of the Agent's history must not be walked (and its discovery paid)
    // for one typed prefix.
    if (sessionIdPrefix !== undefined) {
      const lower = sessionIdPrefix.toLowerCase();
      for (const [id] of rows) if (!id.toLowerCase().startsWith(lower)) rows.delete(id);
    }

    let traces: ReadonlySet<string> | undefined;
    if ([...rows.values()].some((r) => this.deps.sources.get(r.sessionId) === undefined)) {
      // Hydration pass: some rows predate this process and are unclassified — one
      // reconciled index read supplies discovery so sourceOf's facts lookups and the
      // has_trace cache need no per-row work.
      traces = await spanIn(
        this.deps.telemetry,
        "sessions.list.reconcile",
        {},
        () => this.discoverTraces(projectId, agentId),
        (t) => ({ attrs: { traces: t.size } }),
      );
      for (const row of rows.values()) {
        if (!row.hasTrace && traces.has(row.sessionId)) {
          row.hasTrace = true;
          this.deps.sessions.markHasTrace(row.sessionId);
        }
      }
    }
    return { rows, orgIds, traces };
  }

  /**
   * Session stats (Agents list card): total count = size of the union of DB index
   * ∪ Trace directory discovery; activity = number of active Sessions per day over
   * the last `days` days (deduplicated count of Sessions created that day or with a
   * Trace record that day; index 0 = earliest, last index = today). Counts only —
   * does not backfill index rows.
   */
  async sessionStats(
    projectId: string,
    agentId: string,
    days: number,
  ): Promise<{ sessionCount: number; activity: number[] }> {
    const all = new Set<string>();
    const byDate = new Map<string, Set<string>>();
    const mark = (date: string, sessionId: string): void => {
      all.add(sessionId);
      const set = byDate.get(date) ?? new Set<string>();
      set.add(sessionId);
      byDate.set(date, set);
    };

    // Trace activity from the index (one mtime-gated reconcile, then a pure DB read —
    // this used to walk the Agent's ENTIRE trace history on every agents-list request):
    // the date is the shard's date directory (local yyyy-mm-dd, core's writing convention).
    await this.deps.traceIndex.reconcileAgent(projectId, agentId);
    for (const f of this.deps.traceStore.listFilesByAgent(projectId, agentId)) {
      mark(f.date, f.sessionId);
    }
    // DB index: the creation day also counts as active (a Session that hasn't run a Task yet produces no Trace).
    for (const row of this.deps.sessions.listByAgent(projectId, agentId)) {
      const created = new Date(row.createdAt);
      if (Number.isNaN(created.getTime())) all.add(row.sessionId);
      else mark(localDate(created), row.sessionId);
    }

    const activity: number[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      activity.push(byDate.get(localDate(d))?.size ?? 0);
    }
    return { sessionCount: all.size, activity };
  }

  /**
   * Create a Session: the model reference is a complete `(provider, modelId)` pair.
   * Half a reference is a client error, never something to resolve — the missing half
   * is never guessed, since a guessed provider would send an entry's credential to a
   * vendor nobody named. Omitting both falls back to the Project's default reference
   * (400 prompting to configure a model first if there is none). `workspace` is already
   * validated by the route guard. The new Session is added to the active table
   * (idle). The system Agent runs none (409 `system_agent_no_sessions`): every surface that
   * opens a Session — the Web App, the CLI, AMSP, schedules, organizations, workbenches — comes
   * through here.
   */
  async createSession(args: {
    projectId: string;
    agentId: string;
    /** Upstream id of the session's model; always paired with provider. Omit both for the Project's default reference. */
    modelId?: string;
    /** The provider group for `modelId`; always paired with modelId, never inferred. */
    provider?: string;
    workspace?: string;
    thinkingLevel?: ThinkingLevelName;
    approvalMode?: ApprovalMode;
    /** The composer's sandbox picks; omitted halves take the server's settings. */
    sandbox?: Partial<SessionSandbox>;
    /** Whether the creator is an administrator (may loosen past the settings). Default false. */
    isAdmin?: boolean;
    /**
     * What kind of conversation this is, recorded in the Session's session_meta: `schedule`
     * from the scheduler, `company` from the organization runtime, `cli` from `penguin run`
     * (the only source a request may name), `api` from an Agent API run; absent means `user`,
     * a person's conversation.
     */
    source?: SessionSource;
    /**
     * Creating-client hint stored on the index row (`POST .../sessions` body `client`):
     * "cli" from the CLI, defaulting to "web". "org" and "api" are not accepted over HTTP —
     * the organization runtime and the Agent API's run handler call this method directly and
     * are the only callers that pass them, so no request can claim either provenance for
     * itself ("api" is what lets the Agent API continue a Session).
     */
    client?: "web" | "cli" | "org" | "api" | "workbench";
  }): Promise<SessionInfo> {
    if ((args.modelId === undefined) !== (args.provider === undefined)) {
      throw badRequest(
        "modelId and provider must be given together as a (provider, modelId) pair: specify both, or neither to use the Project's default model.",
      );
    }
    const root = this.deps.root;
    await refuseSystemAgentSessions(
      { isSystemAgent: (projectId, agentId) => isSystemAgent(root, projectId, agentId) },
      args.projectId,
      args.agentId,
    );
    // Checked before anything is created: a refused pick must not leave a Session behind.
    const sandbox = this.snapshotSandbox(args);
    let modelId: string;
    let provider: string;
    if (args.modelId !== undefined && args.provider !== undefined) {
      modelId = args.modelId;
      provider = args.provider;
    } else {
      // The guard above leaves only "both omitted" here: fall back to the Project default.
      const def = await this.deps.projectConfig.getDefaultModelRef(args.projectId);
      if (def === undefined) {
        throw new HttpError(400, "no_default_model", NO_DEFAULT_MODEL_MESSAGE);
      }
      modelId = def.model_id;
      provider = def.provider;
    }
    // The runtime adopted below is built on the config as of this look, so a later edit is
    // told apart from it (see noticeModelConfigEdit).
    await this.deps.manager.noticeModelConfigEdit(args.projectId);
    const agent = await this.deps.createAgent({
      root: this.deps.root,
      projectId: args.projectId,
      agentId: args.agentId,
      ...(this.deps.proxyEnv ? { proxyEnv: this.deps.proxyEnv } : {}),
      ...(this.deps.controlEnv ? { controlEnv: this.deps.controlEnv } : {}),
      ...(this.deps.pathPrepend ? { pathPrepend: this.deps.pathPrepend } : {}),
      ...(this.deps.confineSpawn ? { confineSpawn: this.deps.confineSpawn } : {}),
      ...(this.deps.assembly ? { assembly: this.deps.assembly } : {}),
    });
    let session;
    try {
      session = await agent.createSession({
        modelId,
        provider,
        ...(args.workspace !== undefined ? { workspaceDir: args.workspace } : {}),
        ...(args.thinkingLevel !== undefined ? { thinkingLevel: args.thinkingLevel } : {}),
        // The source is recorded in core session_meta (Trace); the index row stores none.
        ...(args.source !== undefined ? { source: args.source } : {}),
      });
    } catch (err) {
      // A missing credential is its own category (the frontend shows localized text
      // by code); other core errors (the pair naming no configured entry, Workspace
      // not existing, etc.) are collapsed to 400 — the guard already blocks most cases.
      if (isMissingCredential(err)) throw modelCredentialMissing(modelId);
      throw new HttpError(
        400,
        "session_create_failed",
        err instanceof Error ? err.message : String(err),
      );
    }
    // The source is read from the just-created core Session's session_meta (the single
    // source of truth) rather than echoing args.source back: what the registry serves is
    // exactly what the Trace will record.
    const metaMsg = session.metaMessage;
    const source = normalizeSessionSource(
      isSessionMeta(metaMsg) ? metaMsg.payload.source : undefined,
    );
    this.deps.sources.set(session.sessionId, source);
    const createdAt = new Date().toISOString();
    const row: SessionRow = {
      sessionId: session.sessionId,
      projectId: args.projectId,
      agentId: args.agentId,
      provider: session.provider,
      modelId: session.modelId,
      workspace: session.workspaceDir,
      // The level core pinned at creation — the one asked for, else the config's, as it applies
      // on this model — stored so every surface shows what the Session sends.
      ...(session.thinkingLevel !== undefined ? { thinkingLevel: session.thinkingLevel } : {}),
      approvalMode: this.startApproval(args.approvalMode, args.client),
      sandbox,
      title: null,
      // The creator's hint: "cli" when the CLI created this Session through the API,
      // "org" when the organization runtime opened a desk or a ticket session, "api" when an
      // Agent API run did, otherwise "web" (schedule runs included). NULL means a legacy row,
      // treated as web.
      client: args.client ?? "web",
      // Creation is the first activity; the first driven run advances it (see SessionManager.drive).
      lastActiveAt: createdAt,
      createdAt,
    };
    this.deps.sessions.insert(row);
    this.deps.manager.adopt(row, session);
    // After the insert: a reader who reacts by fetching the list must find the row there.
    this.deps.notifyProjectUsers?.(args.projectId, {
      type: "session_created",
      projectId: args.projectId,
      agentId: args.agentId,
      sessionId: row.sessionId,
      source,
      ...(row.client === "org" ? { client: "org" as const } : {}),
    });
    return this.toInfo(row, false);
  }

  /** A new Session's snapshot: the settings, with the creator's picks (checked) on top. */
  private snapshotSandbox(args: {
    sandbox?: Partial<SessionSandbox>;
    isAdmin?: boolean;
  }): SandboxSettings {
    const defaults = this.defaultSandbox();
    return args.sandbox === undefined
      ? defaults
      : applySandboxPick(
          defaults,
          args.sandbox,
          defaults,
          args.isAdmin ?? false,
          this.localNetworkSupported(),
        );
  }

  /**
   * Absolute path of a Session's **latest** Trace file (the current context shard);
   * undefined when no Trace exists. Costs a directory walk, so only the single-session
   * GET includes it in the DTO (see SessionInfo.tracePath) — the web's `/model` switch
   * hands it to the new session's `[model_switch_from]` block so the model can read the
   * source history itself when it needs it.
   */
  async latestTracePath(row: SessionRow): Promise<string | undefined> {
    await this.deps.traceIndex.reconcileAgent(row.projectId, row.agentId);
    let files = this.deps.traceStore.listFilesBySession(row.projectId, row.agentId, row.sessionId);
    if (files.length === 0) {
      // Index miss with disk possibly ahead: one forced diff, then retry (the consumers'
      // rule — a stale index costs one extra scan, never a missing resume shard).
      await this.deps.traceIndex.reconcileAgent(row.projectId, row.agentId, { force: true });
      files = this.deps.traceStore.listFilesBySession(row.projectId, row.agentId, row.sessionId);
    }
    const latest = files.at(-1);
    return latest === undefined ? undefined : traceFilePath(this.deps.root, latest);
  }

  /**
   * One walk over the Trace directory: session_id → its **earliest** shard (the shard
   * whose head carries the original session_meta). Discovery (which Sessions have
   * records) and the meta-read location come out of a single pass, so classifying every
   * row (`counts=1`) costs one directory walk total instead of one per Session.
   */
  private async discoverTraces(projectId: string, agentId: string): Promise<Set<string>> {
    await this.deps.traceIndex.reconcileAgent(projectId, agentId);
    const out = new Set<string>();
    for (const f of this.deps.traceStore.listFilesByAgent(projectId, agentId)) {
      out.add(f.sessionId);
    }
    return out;
  }

  /**
   * Startup adoption sweep: walks the whole trace tree once per boot and adopts every
   * unmanaged Session (a Trace with no index row — legacy CLI-direct runs) as a
   * `client: "cli"` row, so lists stay pure-SQLite afterwards. Enumerates
   * `<root>/projects/<project>/agents/<agent>/` directories directly — legacy Traces can live
   * under Projects the DB has never seen — and reuses the existing discovery/adoption
   * path per Agent (mtime-gated TraceIndexService reconcile, then registration-time
   * facts; adoption reads no file itself). Idempotent (insertOrIgnore), so re-running —
   * e.g. after a hot swap re-assembles the business surface — only costs the gated
   * reconcile. Returns the number of rows adopted.
   */
  async adoptUnmanagedTraceSessions(): Promise<number> {
    let adopted = 0;
    for (const { id: projectId } of await listProjectDirs(this.deps.root)) {
      const agentIds = await listChildDirs(agentsDir(this.deps.root, projectId));
      for (const agentId of agentIds) {
        // A dot-directory (`.deleting/`, where a deleted Agent's files wait) is never an Agent.
        if (agentId.startsWith(".")) continue;
        const known = new Set(
          this.deps.sessions.listByAgent(projectId, agentId).map((r) => r.sessionId),
        );
        for (const sessionId of await this.discoverTraces(projectId, agentId)) {
          if (known.has(sessionId)) continue;
          if (this.adoptTraceSession(projectId, agentId, sessionId) !== null) adopted += 1;
        }
      }
    }
    return adopted;
  }

  /**
   * Adopts a Session that exists only in the Trace directory, from the index's
   * registration-time facts (the reconciler head-read the earliest shard's session_meta
   * once when the file first appeared — adoption itself reads no file).
   */
  private adoptTraceSession(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): SessionRow | null {
    const facts = this.deps.traceStore.getSession(sessionId);
    if (!facts?.metaRead) return null; // Corrupt/unreadable head: skip (does not block the list; retried by a later reconcile)
    // An older Trace version's session_meta lacks provider (the model reference
    // wasn't split into separate fields yet): no backward compat, skip adoption
    // (core will give a clear error on resume; the product hasn't launched yet, so
    // old data can simply be deleted and recreated).
    if (facts.provider === null || facts.modelId === null) return null;
    // Registration already narrowed the source (a head without one stays `null`, read with the
    // row's client); record it in the registry (single source of truth).
    this.deps.sources.set(sessionId, facts.source);
    const createdAt = sessionIdCreatedAt(sessionId) ?? facts.firstTs ?? new Date().toISOString();
    const row: SessionRow = {
      sessionId,
      projectId,
      agentId,
      provider: facts.provider,
      modelId: facts.modelId,
      workspace: facts.workspace,
      // The approval mode for an unmanaged Session (started via the CLI) isn't in the Trace, so it's backfilled with the default value.
      approvalMode: "allow-all",
      title: null,
      // Adopted = a Trace this server never created, i.e. a legacy CLI-direct run: the
      // row keeps that provenance, and lists serve it like any other.
      client: "cli",
      hasTrace: true,
      createdAt,
      // The CLI's own activity leaves no mark on this row (this server drives none of its
      // runs), so an adopted Session reads as last-active at its creation time until it is
      // resumed here; the Trace tail is not consulted (see SessionRow.lastActiveAt).
      lastActiveAt: createdAt,
    };
    // Idempotent backfill: concurrent list calls may discover the same Session for the first time simultaneously (consistent with AgentsRepo's convention).
    this.deps.sessions.insertOrIgnore(row);
    return row;
  }
}

/** Child directory names of `dir` (empty on a missing/unreadable directory — a fresh root has no Projects yet). */
async function listChildDirs(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** Local date as yyyy-mm-dd (matches the Trace date directory convention: core's internal formatLocalDate, not publicly exported). */
function localDate(d: Date): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
