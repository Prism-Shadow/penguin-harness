/**
 * Version routes: the running release identity, the update-check reminder, and the
 * admin-only self-update with its restart.
 *
 *   GET  /api/version               -> deps.versionReport(): the running build's identity
 *                                      plus this root's pushed harness, the same record
 *                                      `penguin version --json` prints
 *   GET  /api/version/update-check  -> UpdateCheckService (fail-soft, cached, opt-out env;
 *                                      ?force=1 bypasses the cache for the manual check)
 *   GET  /api/version/update        -> admin only: the self-update job's status
 *   POST /api/version/update        -> admin only: starts the job — `penguin update --yes`
 *                                      in the background, progress readable at GET
 *                                      (the server's services/update-job.ts owns the run)
 *   POST /api/version/restart       -> admin only: restart into the installed release
 *
 * The restart is the supervisor's job: `penguin server|web` runs this process as a child and
 * relaunches it when it exits with core's SERVER_RESTART_EXIT_CODE, which is how the
 * platform's own restart control leaves after the graceful shutdown
 * (the server's services/process-restart.ts). Without a supervisor the route says so
 * (`no_supervisor`) instead of stopping a service nobody would bring back, and the page
 * shows the manual restart hint.
 *
 * The route group is this package's (the settings domain serves the server's own
 * account-level surfaces); the server values it needs — the version report assembler, the
 * update check, the update job and the restart control — arrive as injected ports on
 * {@link VersionRouteDeps}, wired by the server's component (the server's
 * services/update-check-service.ts keeps the @Component and re-exports `versionRoutes`
 * through its http/routes/version.ts shim), because they live in packages this one cannot
 * depend on.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import type { HarnessHistory, VersionReport } from "@prismshadow/penguin-core";
import { diffIfaces } from "@prismshadow/penguin-hmr";
import type { IfacesDiff } from "@prismshadow/penguin-hmr";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type { HarnessHistoryIface } from "@prismshadow/penguin-library-trace/harness-history";

/** GET /api/version: the running build's identity plus this root's pushed harness. */
export type VersionResponse = VersionReport;

/** GET /api/version/history: the harness versions this data root has committed, newest first. */
export type VersionHistoryResponse = HarnessHistory;

/** POST /api/version/history/rollback `{ id }`: the push back has started; the swap follows. */
export interface VersionRollbackResponse {
  started: true;
  id: string;
}

/** GET /api/version/history/diff?from=&to=: what changed between two stored interface tables. */
export type VersionHistoryDiffResponse = IfacesDiff;

/**
 * GET /api/version/update-check: newest published release vs the running version.
 * Always HTTP 200 (fail-soft): a lookup failure sets `error` and leaves `latestVersion`
 * null rather than failing the request; results are cached server-side.
 */
export interface UpdateCheckResponse {
  currentVersion: string;
  /** Same as VersionResponse.buildDate: the running version's release date, stamped at build time. */
  buildDate: string | null;
  /** Newest published release (normalized, no leading `v`); null when the lookup failed or checks are disabled. */
  latestVersion: string | null;
  updateAvailable: boolean;
  /** Release page of the newest release (for the "release notes" link). */
  releaseUrl: string | null;
  /** Publish timestamp of the newest release (ISO 8601). */
  publishedAt: string | null;
  /** When this result was produced (ISO 8601) — a cached result keeps its original timestamp. */
  checkedAt: string;
  /** Present (true) when update checks are turned off via PENGUIN_UPDATE_CHECK=off; no network call was made. */
  disabled?: true;
  /** Why the lookup failed: unreachable network / GitHub rate limit / unusable response. */
  error?: "network" | "rate_limited" | "bad_response";
}

/**
 * The outcome of one self-update run (`penguin update --yes` on the server host), carried
 * by {@link UpdateJobStatus.result}. `unsupported` covers both a server not launched via
 * the CLI and the CLI's own refusals (source checkout, unrecognized install layout, Windows).
 */
export interface UpdateRunResponse {
  status: "updated" | "failed" | "unsupported";
  /** Set when the server cannot run the CLI at all (started without `penguin server|web`). */
  reason?: "not_launched_via_cli";
  /** Tail of the update command's combined stdout+stderr (capped; empty when nothing ran). */
  output: string;
  /** True when the install changed (or was already current): restart the service to run the new version. */
  needsRestart: boolean;
}

/**
 * Where a running self-update is: resolving the release and fetching the installer,
 * downloading the bundle (the one phase with a percentage), or verifying and installing it.
 */
export type UpdateJobPhase = "resolving" | "downloading" | "installing";

/**
 * GET / POST /api/version/update (admin only): the self-update job. POST starts a run when
 * none is in flight — a finished run may be started again, which is how a failed one is
 * retried — and answers with the status exactly as GET does; the page polls GET while
 * `state` is `running`. One job per process: two admins clicking at once share the one run,
 * and the finished status stays readable until the next start.
 */
export interface UpdateJobStatus {
  state: "idle" | "running" | "done";
  /** The release the run targets — the update check's newest version when the run started; null when none was known. */
  targetVersion: string | null;
  /** Running only. */
  phase?: UpdateJobPhase;
  /** Running, `downloading` only: 0–100 read off the installer's progress bar; null until its first tick. */
  percent?: number | null;
  /** Tail of the update command's combined stdout+stderr so far (capped; empty when nothing ran). */
  output: string;
  /** Done only. */
  result?: UpdateRunResponse;
  startedAt?: string;
  finishedAt?: string;
}

/**
 * POST /api/version/restart (admin only): asks the process to exit with the supervisor's
 * restart code after a graceful shutdown, so `penguin server|web` relaunches it on the
 * installed release. `restarting: false` when nothing supervises this process — it was
 * started some other way than through the CLI, or it is a dev run — and the page shows the
 * manual restart hint instead.
 */
export interface RestartResponse {
  restarting: boolean;
  reason?: "no_supervisor";
}

/** The "restart to update" step: whether a supervisor relaunches this process, and the leaving (the server's services/process-restart.ts). */
export interface RestartControl {
  /** Whether a supervisor relaunches this process on the restart exit code. */
  supervised(): boolean;
  /** Leaves for the supervisor to relaunch. Only meaningful when supervised. */
  request(): void;
}

/** What the core's version answer reaches — bound by its module (the server's src/platform.ts). */
export interface CoreVersionRouteDeps {
  config: Pick<Config, "root">;
  /** The running build's identity plus this root's pushed harness (the server's version-report.ts). */
  versionReport: (root: string) => Promise<VersionReport>;
}

/** What the update half of the prefix reaches — bound by the desktop bridge's module. */
export interface VersionUpdateRouteDeps {
  config: Pick<Config, "root">;
  /** The update-check reminder (the server's UpdateCheckService), fail-soft and cached. */
  updateCheck: {
    /** `force` — the web's manual "check for updates" action — bypasses the TTL cache. */
    check(force?: boolean): Promise<UpdateCheckResponse>;
  };
  /** The admin self-update run in the background (`penguin update --yes`), with its progress for the update modal. */
  updateJob: {
    status(): UpdateJobStatus;
    start(cliEntry: string | null, targetVersion: string | null): UpdateJobStatus;
  };
  /** The "restart to update" step (the server's processRestart()). */
  restart: RestartControl;
  history: HarnessHistoryIface;
}

/** What the combined route group reaches (backward-compatible alias). */
export type VersionRouteDeps = CoreVersionRouteDeps & VersionUpdateRouteDeps;

/** Delay between answering the restart request and leaving: lets the response flush. */
const RESTART_DELAY_MS = 50;

function requireAdmin(c: Context<AppEnv>): void {
  if (!c.var.user.isAdmin) {
    throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
  }
}

/** The running release identity — the core's own answer, needing nothing beyond config. */
export function coreVersionRoutes(deps: CoreVersionRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    return c.json((await deps.versionReport(deps.config.root)) satisfies VersionResponse);
  });

  return app;
}

/** The update-check reminder, the self-update job and its restart, and the version history. */
export function versionUpdateRoutes(deps: VersionUpdateRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** The versions that have booted on this root, newest first, with the runtime's current commit. */
  app.get("/history", async (c) => {
    return c.json((await deps.history.list()) satisfies VersionHistoryResponse);
  });

  /** A recorded interface table by hash — what a version was built from. */
  app.get("/history/ifaces/:hash", async (c) => {
    const table = await deps.history.table(c.req.param("hash"));
    if (table === null) throw new HttpError(404, "not_found", "No interface table with that hash.");
    return c.json(table);
  });

  /** What changed between two recorded tables (`from` / `to` are hashes; either may be "none"). */
  app.get("/history/diff", async (c) => {
    const load = async (q: string | undefined) =>
      q === undefined || q === "none" ? null : await deps.history.table(q);
    const [from, to] = await Promise.all([load(c.req.query("from")), load(c.req.query("to"))]);
    const asTable = (t: unknown) => t as Parameters<typeof diffIfaces>[0];
    return c.json(diffIfaces(asTable(from), asTable(to)) satisfies VersionHistoryDiffResponse);
  });

  /**
   * Pushes a kept version back through the runtime (admin). Answers before the swap: this
   * platform is what gets replaced. A push the runtime refuses leaves this platform running,
   * and the next GET /history carries the refusal as `lastRollback`.
   */
  app.post("/history/rollback", async (c) => {
    if (!c.get("user").isAdmin) throw new HttpError(403, "forbidden", "Rollback is admin-only.");
    const { id } = (await c.req.json().catch(() => ({}))) as { id?: unknown };
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]+$/.test(id))
      throw new HttpError(400, "bad_request", "`id` names a recorded version.");
    const entries = (await deps.history.list()).entries;
    const target = entries.find((e) => e.id === id);
    if (target === undefined || !target.rollbackable)
      throw new HttpError(404, "not_found", "No kept artifacts for that version.");
    void deps.history.rollback(id).catch(() => undefined);
    return c.json({ started: true, id } satisfies VersionRollbackResponse, 202);
  });

  app.get("/update-check", async (c) => {
    // ?force=1 (the web's manual "check for updates" action) bypasses the TTL cache;
    // see UpdateCheckService.check for why a user-initiated press-through is acceptable.
    return c.json(await deps.updateCheck.check(c.req.query("force") === "1"));
  });

  app.get("/update", (c) => {
    requireAdmin(c);
    return c.json(deps.updateJob.status() satisfies UpdateJobStatus);
  });

  app.post("/update", async (c) => {
    requireAdmin(c);
    // Which release the run targets is a label for the modal, read from the server's own
    // (cached) lookup — never from the request, and never something the run depends on:
    // `penguin update` resolves the release itself.
    const check = await deps.updateCheck.check(false);
    const target = check.updateAvailable ? check.latestVersion : null;
    const cliEntry = process.env.PENGUIN_CLI_ENTRY ?? null;
    return c.json(deps.updateJob.start(cliEntry, target) satisfies UpdateJobStatus);
  });

  app.post("/restart", (c) => {
    requireAdmin(c);
    if (!deps.restart.supervised()) {
      return c.json({ restarting: false, reason: "no_supervisor" } satisfies RestartResponse);
    }
    // Answer first, then leave: the response must be on the wire before the listener closes.
    setTimeout(() => deps.restart.request(), RESTART_DELAY_MS).unref();
    return c.json({ restarting: true } satisfies RestartResponse);
  });

  return app;
}

export function versionRoutes(deps: VersionRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.route("/", coreVersionRoutes(deps));
  app.route("/", versionUpdateRoutes(deps));
  return app;
}
