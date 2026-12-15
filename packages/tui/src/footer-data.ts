/**
 * Authoritative footer metadata loader for `runTui`: session title (live `/name` and resumed
 * titles plus lazy idle auto-title lookup), nonblocking local git branch for the active local
 * workspace (including linked worktrees and detached HEAD), and authoritative server-priced
 * session cost from `GET /api/projects/:projectId/usage`.
 *
 * Strictly read-only (never mutates `session.session` or writes git lock files), bounded to
 * attach/session-change/workspace-change and idle-after-task transitions (never per frame or on
 * a polling timer), and drops stale async results across session switches, renames, and disposal.
 */
import { execFile } from "node:child_process";
import type { UsageGroupRow, UsageResponse } from "@prismshadow/penguin-server/api";
import type { ServerClient, SessionInfo } from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { getSessionInfo } from "@prismshadow/penguin-cli-runtime/server-session";
import type { TranscriptState } from "@prismshadow/penguin-cli-runtime/transcript";
import type { ScreenLocale, UsageSummary } from "./screen/types.js";

const GIT_TIMEOUT_MS = 1500;
const GIT_MAX_BUFFER = 64 * 1024;
const GIT_ENV_STRIP = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
]);

/** Server-reported cost state for one Session row from `GET /api/projects/:id/usage`. */
export interface SessionCostRow {
  readonly cost: number | null;
  readonly hasUncosted: boolean;
}

/** Formatted USD / label cost fields ready to merge into `UsageSummary`. */
export interface FooterCostDisplay {
  readonly costUsd?: number;
  readonly costLabel?: string;
}

/** Resolved footer metadata snapshot merged by `buildFooterState`. */
export interface FooterDataSnapshot {
  readonly title?: string;
  readonly branch?: string;
  readonly costUsd?: number;
  readonly costLabel?: string;
}

/** Current session/transcript observation fed into `FooterDataController.observe`. */
export interface FooterDataObservation {
  readonly session: InteractiveSession;
  readonly state: TranscriptState;
  readonly workspace: string;
  readonly remote: boolean;
  readonly locale: ScreenLocale;
}

/** Edge seams for `createFooterDataController`. */
export interface FooterDataDeps {
  readonly onChange: () => void;
  readonly isDisposed?: () => boolean;
  readonly readGitBranch?: (workspace: string) => Promise<string | undefined>;
  readonly readSessionUsage?: (
    client: ServerClient,
    projectId: string,
    session: Pick<SessionInfo, "sessionId" | "agentId">,
  ) => Promise<SessionCostRow | null>;
  readonly readSessionInfo?: (client: ServerClient, sessionId: string) => Promise<SessionInfo>;
}

export interface FooterDataController {
  observe(input: FooterDataObservation): FooterDataSnapshot;
  dispose(): void;
}

/** Normalizes a single-line title or branch string, omitting empty/whitespace-only values. */
export function normalizeFooterText(raw: string | null | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const line = raw.split(/\r?\n/, 1)[0]?.trim() ?? "";
  return line.length > 0 ? line : undefined;
}

/**
 * True only when the CLI is attached to a local server discovered through the local data root
 * (live lock or auto-started) rather than an explicit `--server` / `PENGUIN_API_URL` target.
 * Prevents inspecting local git repos when talking to a remote or loopback-forwarded `--server`.
 */
export function isLocalWorkspaceAccessible(session: InteractiveSession, remote: boolean): boolean {
  if (remote) return false;
  const conn = session.client?.conn;
  return conn !== undefined && conn.loopback && conn.fromRoot;
}

function buildGitEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined || GIT_ENV_STRIP.has(key)) continue;
    env[key] = value;
  }
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_OPTIONAL_LOCKS = "0";
  return env;
}

interface GitExecResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly exitCode: number | null;
}

function runGitReadOnly(workspace: string, args: readonly string[]): Promise<GitExecResult> {
  return new Promise((resolve) => {
    try {
      execFile(
        "git",
        args,
        {
          cwd: workspace,
          env: buildGitEnv(),
          timeout: GIT_TIMEOUT_MS,
          maxBuffer: GIT_MAX_BUFFER,
          windowsHide: true,
        },
        (err, stdout) => {
          if (!err) {
            resolve({ ok: true, stdout: stdout.trim(), exitCode: 0 });
            return;
          }
          const code = (err as NodeJS.ErrnoException & { code?: unknown }).code;
          resolve({
            ok: false,
            stdout: "",
            exitCode: typeof code === "number" ? code : null,
          });
        },
      );
    } catch {
      resolve({ ok: false, stdout: "", exitCode: null });
    }
  });
}

/**
 * Reads the local git branch (or `detached@<short-sha>`) for `workspace` without blocking or
 * writing repo state. Supports normal repos, subdirectories, and linked worktrees; suppresses
 * stderr noise and returns `undefined` outside git repos or on error.
 */
export async function readLocalGitBranch(workspace: string): Promise<string | undefined> {
  const dir = workspace.trim();
  if (dir.length === 0) return undefined;

  const sym = await runGitReadOnly(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (sym.ok) {
    return normalizeFooterText(sym.stdout);
  }
  // `git symbolic-ref --quiet --short HEAD` exits 1 inside a git repo when HEAD is detached.
  if (sym.exitCode !== 1) return undefined;

  const rev = await runGitReadOnly(dir, ["rev-parse", "--short", "HEAD"]);
  if (!rev.ok) return undefined;
  const sha = normalizeFooterText(rev.stdout);
  return sha !== undefined ? `detached@${sha}` : undefined;
}

/**
 * Reads the Session's authoritative usage row from `GET /api/projects/:projectId/usage`,
 * matching `library/session/src/web/chat/session/session-usage-read.ts`.
 * Returns `null` when the server has no row for this Session yet.
 */
export async function fetchSessionUsageRow(
  client: ServerClient,
  projectId: string,
  session: Pick<SessionInfo, "sessionId" | "agentId">,
): Promise<SessionCostRow | null> {
  const params = new URLSearchParams({
    groupBy: "session",
    agentId: session.agentId,
  });
  const res = await client.request<UsageResponse>(
    "GET",
    `/api/projects/${encodeURIComponent(projectId)}/usage?${params.toString()}`,
  );
  if (!res || !Array.isArray(res.groups)) return null;
  const row = res.groups.find((g: UsageGroupRow) => g.key === session.sessionId);
  if (!row) return null;
  const validCost =
    typeof row.cost === "number" && Number.isFinite(row.cost) && row.cost >= 0
      ? row.cost === 0
        ? 0
        : row.cost
      : null;
  return {
    cost: validCost,
    hasUncosted: row.hasUncosted === true,
  };
}

function formatCompactUsd(usd: number): string {
  const abs = Math.abs(usd);
  if (abs === 0) return "$0.00";
  if (abs < 0.001) {
    const sig = Number(usd.toPrecision(4)).toLocaleString("en-US", {
      maximumSignificantDigits: 4,
      useGrouping: false,
    });
    return `$${sig}`;
  }
  if (abs < 0.01) {
    return `$${usd.toFixed(4).replace(/0+$/, "")}`;
  }
  if (abs < 1) {
    return `$${usd.toFixed(3).replace(/0$/, "")}`;
  }
  return `$${usd.toFixed(2)}`;
}

/**
 * Projects a server-reported per-Session usage row into `UsageSummary` cost fields:
 * - missing row -> omitted (never invents `$0`);
 * - priced zero (`cost === 0`, `!hasUncosted`) -> `costUsd: 0` (preserving real server `$0`);
 * - positive priced row (`cost > 0`, `!hasUncosted`) -> `costUsd` + compact `costLabel`;
 * - partially priced (`cost >= 0`, `hasUncosted`) -> `costUsd` + `costLabel` (e.g. `"$0.012+"`);
 * - reported unpriced (`cost === null`, `hasUncosted`) -> `costLabel` (`"unpriced"` / `"未定价"`).
 */
export function formatSessionCost(
  row: SessionCostRow | null | undefined,
  locale: ScreenLocale,
): FooterCostDisplay {
  if (!row) return {};
  if (row.cost !== null && Number.isFinite(row.cost) && row.cost >= 0) {
    const costUsd = row.cost === 0 ? 0 : row.cost;
    if (row.hasUncosted) {
      return {
        costUsd,
        costLabel: `${formatCompactUsd(costUsd)}+`,
      };
    }
    return costUsd > 0 ? { costUsd, costLabel: formatCompactUsd(costUsd) } : { costUsd };
  }
  if (row.hasUncosted) {
    return { costLabel: locale === "zh" ? "未定价" : "unpriced" };
  }
  return {};
}

/** Merges authoritative server cost fields into `UsageSummary`, omitting unknowns. */
export function mergeFooterUsageCost(
  usage: UsageSummary | undefined,
  cost: FooterCostDisplay,
): UsageSummary | undefined {
  if (cost.costUsd === undefined && cost.costLabel === undefined) {
    return usage;
  }
  return {
    ...(usage ?? {}),
    ...(cost.costUsd !== undefined ? { costUsd: cost.costUsd } : {}),
    ...(cost.costLabel !== undefined ? { costLabel: cost.costLabel } : {}),
  };
}

const EMPTY_SUBAGENT_IDS: ReadonlySet<string> = new Set();

function collectRunningSubagentIds(
  runtime: TranscriptState["subagentRuntime"],
): ReadonlySet<string> {
  if (runtime.length === 0) return EMPTY_SUBAGENT_IDS;
  let ids: Set<string> | undefined;
  for (const info of runtime) {
    if (!info.running) continue;
    ids ??= new Set();
    ids.add(info.sessionId);
  }
  return ids ?? EMPTY_SUBAGENT_IDS;
}

function hasFinishedSubagent(prev: ReadonlySet<string>, next: ReadonlySet<string>): boolean {
  if (prev.size === 0) return false;
  for (const id of prev) {
    if (!next.has(id)) return true;
  }
  return false;
}

/**
 * Lazy, bounded metadata controller attached to `createScreenSync`. Refreshes authoritative
 * session cost, server auto-title, and local git branch only on attach/session/workspace changes,
 * idle-after-task transitions, and background child completion/removal while idle — never per
 * streaming frame and never via polling timers.
 */
export function createFooterDataController(deps: FooterDataDeps): FooterDataController {
  const readBranch = deps.readGitBranch ?? readLocalGitBranch;
  const readUsage = deps.readSessionUsage ?? fetchSessionUsageRow;
  const readInfo = deps.readSessionInfo ?? getSessionInfo;

  let disposed = false;

  let activeSessionId: string | null = null;
  let lastObservedLiveTitle: string | undefined;
  let fetchedTitle: string | undefined;
  let costSnapshot: SessionCostRow | null = null;
  let titleToken = 0;
  let costToken = 0;

  let wasBusy = false;
  let lastRunsEnded = 0;
  let lastObservedTaskUsage: TranscriptState["lastTaskUsage"] = null;
  let lastRunningSubagentIds: ReadonlySet<string> = EMPTY_SUBAGENT_IDS;

  let activeBranchWorkspace: string | null = null;
  let branch: string | undefined;
  let branchToken = 0;

  const isInactive = (): boolean => disposed || deps.isDisposed?.() === true;

  const triggerCostRefresh = (
    client: ServerClient,
    projectId: string,
    live: Pick<SessionInfo, "sessionId" | "agentId">,
  ): void => {
    if (!projectId) return;
    const token = ++costToken;
    const targetSessionId = live.sessionId;
    void Promise.resolve()
      .then(() => readUsage(client, projectId, live))
      .then((row) => {
        if (isInactive() || token !== costToken || activeSessionId !== targetSessionId) return;
        if (row === null) return;
        const changed =
          costSnapshot?.cost !== row.cost || costSnapshot?.hasUncosted !== row.hasUncosted;
        costSnapshot = row;
        if (changed) deps.onChange();
      })
      .catch(() => undefined);
  };

  const triggerTitleRefresh = (client: ServerClient, sessionId: string): void => {
    const token = ++titleToken;
    void Promise.resolve()
      .then(() => readInfo(client, sessionId))
      .then((info) => {
        if (isInactive() || token !== titleToken || activeSessionId !== sessionId) return;
        const next = normalizeFooterText(info?.title);
        if (next === undefined || next === fetchedTitle) return;
        fetchedTitle = next;
        deps.onChange();
      })
      .catch(() => undefined);
  };

  const triggerBranchRefresh = (workspace: string): void => {
    const token = ++branchToken;
    void Promise.resolve()
      .then(() => readBranch(workspace))
      .then((next) => {
        if (isInactive() || token !== branchToken || activeBranchWorkspace !== workspace) return;
        const normalized = normalizeFooterText(next);
        if (normalized === branch) return;
        branch = normalized;
        deps.onChange();
      })
      .catch(() => undefined);
  };

  const observe = (input: FooterDataObservation): FooterDataSnapshot => {
    const { session, state, workspace, remote, locale } = input;
    const live = session.session;
    const sessionId = live?.sessionId ?? null;
    const liveTitle = normalizeFooterText(live?.title);
    const isBusy = state.status !== "idle" || session.busy;
    const runsEnded = session.view?.runsEnded ?? 0;
    const taskUsage = state.lastTaskUsage;
    const runningSubagentIds = collectRunningSubagentIds(state.subagentRuntime);

    const sessionChanged = sessionId !== activeSessionId;
    let idleAfterTask = false;
    let subagentSettled = false;

    if (sessionChanged) {
      activeSessionId = sessionId;
      lastObservedLiveTitle = liveTitle;
      fetchedTitle = undefined;
      costSnapshot = null;
      titleToken += 1;
      costToken += 1;
      wasBusy = isBusy;
      lastRunsEnded = runsEnded;
      lastObservedTaskUsage = taskUsage;
      lastRunningSubagentIds = runningSubagentIds;
    } else {
      if (liveTitle !== lastObservedLiveTitle) {
        lastObservedLiveTitle = liveTitle;
        fetchedTitle = undefined;
        titleToken += 1;
      }
      const completedRun =
        !isBusy &&
        (wasBusy ||
          runsEnded > lastRunsEnded ||
          (taskUsage !== null && taskUsage !== lastObservedTaskUsage));
      if (completedRun) {
        idleAfterTask = true;
      }
      if (!isBusy && hasFinishedSubagent(lastRunningSubagentIds, runningSubagentIds)) {
        subagentSettled = true;
      }
      wasBusy = isBusy;
      lastRunsEnded = runsEnded;
      lastObservedTaskUsage = taskUsage;
      lastRunningSubagentIds = runningSubagentIds;
    }

    const local = isLocalWorkspaceAccessible(session, remote);
    const trimmedWorkspace = workspace.trim();
    const nextBranchWorkspace = local && trimmedWorkspace.length > 0 ? trimmedWorkspace : null;
    const branchWorkspaceChanged = nextBranchWorkspace !== activeBranchWorkspace;

    if (branchWorkspaceChanged) {
      activeBranchWorkspace = nextBranchWorkspace;
      branch = undefined;
      branchToken += 1;
    }

    if (!isInactive()) {
      if (live !== null) {
        const projectId = live.projectId || session.projectId;
        if (sessionChanged || idleAfterTask || subagentSettled) {
          triggerCostRefresh(session.client, projectId, live);
        }
        if (
          !isBusy &&
          liveTitle === undefined &&
          fetchedTitle === undefined &&
          (sessionChanged || idleAfterTask)
        ) {
          triggerTitleRefresh(session.client, live.sessionId);
        }
      }
      if (nextBranchWorkspace !== null && (branchWorkspaceChanged || idleAfterTask)) {
        triggerBranchRefresh(nextBranchWorkspace);
      }
    }

    const title = liveTitle ?? fetchedTitle;
    const cost = formatSessionCost(costSnapshot, locale);
    return {
      ...(title !== undefined ? { title } : {}),
      ...(branch !== undefined ? { branch } : {}),
      ...(cost.costUsd !== undefined ? { costUsd: cost.costUsd } : {}),
      ...(cost.costLabel !== undefined ? { costLabel: cost.costLabel } : {}),
    };
  };

  const dispose = (): void => {
    disposed = true;
    titleToken += 1;
    costToken += 1;
    branchToken += 1;
  };

  return { observe, dispose };
}
