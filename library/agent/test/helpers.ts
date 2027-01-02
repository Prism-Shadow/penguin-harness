/**
 * Test helpers for the agent domain's own unit tests: a temp data root, an in-memory database,
 * the real services wired over both, and a Hono app that mounts this package's route groups
 * with a stand-in for the server's auth middleware. What stays fake is what the server binds
 * from above — access control, the employment census, the session manager — the same seams the
 * routes' own deps interfaces name; everything in this package (services, repos, routes) is the
 * real thing, exercised exactly as the server assembles it.
 */
import fsSync, { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import type { SessionOrigins } from "@prismshadow/penguin-library-session";
import { sinkLog } from "@prismshadow/penguin-library-log";
import { wire } from "@prismshadow/penguin-core/kernel";
import { createAgent as coreCreateAgent } from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import { TraceIndexService } from "@prismshadow/penguin-library-trace/trace-index";
import { TraceService } from "@prismshadow/penguin-library-trace/trace-service";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { AgentApiRepo } from "@prismshadow/penguin-library-agent-api/agent-api-repo";
import { AgentConfigService } from "../src/agent-config-service.js";
import { AgentService } from "../src/agent-service.js";
import { MemoryService } from "../src/memory-service.js";
import { SnapshotService } from "../src/snapshot-service.js";
import { agentDeletionsRoutes, agentsRoutes, type AgentsRouteDeps } from "../src/routes/agents.js";
import { agentArchiveRoutes, type AgentArchiveRouteDeps } from "../src/routes/agent-archive.js";
import { agentAvatarRoutes } from "../src/routes/agent-avatar.js";
import {
  agentApiRoutes,
  type AgentApiKeyMint,
  type AgentApiRouteDeps,
} from "../src/routes/agent-api.js";
import { agentConfigRoutes, type AgentConfigRouteDeps } from "../src/routes/agent-config.js";
import { memoryRoutes, type MemoryRouteDeps } from "../src/routes/memory.js";
import type { Employment, UnreadableChart } from "../src/types.js";
import type { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { openDatabase } from "../../db/src/index.js";
import { AGENT_API_SCHEMA } from "@prismshadow/penguin-library-agent-api";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { TRACE_SCHEMA } from "@prismshadow/penguin-library-trace";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { SETTINGS_SCHEMA } from "../../setting/src/schema.js";

// The library/db connection is reached by relative path on purpose: it is not a declared
// dependency of this package, and a devDependency would move pnpm-lock.yaml, which this
// branch must not touch. Same pattern as other cross-package test imports (see
// library/sandbox/test/session-sandbox.test.ts).

/** The roots {@link makeTempRoot} handed out that nothing has removed yet. */
const tempRoots = new Set<string>();

/** A fresh directory under the OS temp directory. Remove it with {@link removeTempRoot} when the test is done. */
export async function makeTempRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-agent-test-"));
  tempRoots.add(root);
  return root;
}

/**
 * Removes a root. maxRetries: Windows can report ENOTEMPTY/EBUSY while handles from the test's
 * own just-closed files (SQLite, trace writers) are still being released.
 */
export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  tempRoots.delete(root);
}

/** Removes every root still handed out; one that cannot be removed is left for the report. */
export async function removeTempRoots(): Promise<void> {
  await Promise.all([...tempRoots].map((root) => removeTempRoot(root).catch(() => {})));
}

let symlinkCapability: boolean | undefined;

/**
 * Symlink creation needs a privilege or Developer Mode on Windows; canCreateSymlink() probes
 * once and caches, so these cases still run where the capability exists.
 */
export function canCreateSymlink(): boolean {
  if (symlinkCapability === undefined) {
    const probeDir = mkdtempSync(path.join(os.tmpdir(), "penguin-symlink-probe-"));
    try {
      symlinkSync(probeDir, path.join(probeDir, "probe"), "dir");
      symlinkCapability = true;
    } catch {
      symlinkCapability = false;
    } finally {
      rmSync(probeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
  return symlinkCapability;
}

/** A user row; only the routes the tests reach read `userId` and `isAdmin` off it. */
export function userRow(userId: string, opts: { isAdmin?: boolean } = {}): UserRow {
  return {
    userId,
    passwordHash: "",
    isAdmin: opts.isAdmin ?? false,
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

export type ProjectRole = "owner" | "member";

/**
 * The Access the routes reach: who each Project's owner and members are, decided here alone
 * (the server's ProjectAccess reads the projects and members tables; the semantics — a
 * non-member's 404, a member's 403 — are copied from library/project/src/access.ts so the
 * routes cannot tell the stand-in from the real thing).
 */
export class TestAccess {
  private readonly roles = new Map<string, ProjectRole>();

  constructor(roles: Record<string, ProjectRole> = {}) {
    for (const [userId, role] of Object.entries(roles)) this.roles.set(userId, role);
  }

  find(userId: string, projectId: string) {
    const role = this.roles.get(userId);
    if (role === undefined) return null;
    return { projectId, ownerUserId: "u-owner", createdAt: "x", role };
  }

  requireProjectAccess(userId: string, projectId: string) {
    const row = this.find(userId, projectId);
    if (!row) {
      throw new HttpError(
        404,
        "project_not_found",
        "Project does not exist or you do not have access.",
      );
    }
    return row;
  }

  canAccess(userId: string, projectId: string): boolean {
    return this.find(userId, projectId) !== null;
  }

  requireProjectOwner(userId: string, projectId: string) {
    const row = this.requireProjectAccess(userId, projectId);
    if (row.role !== "owner") {
      throw new HttpError(
        403,
        "owner_required",
        "Only the Project owner can perform this operation.",
      );
    }
    return row;
  }

  accessibleProjectIds(userId: string): string[] {
    return this.roles.has(userId) ? ["p1"] : [];
  }

  async listProjects(userId: string) {
    return this.accessibleProjectIds(userId).map((projectId) => ({
      projectId,
      role: this.roles.get(userId)!,
      ownerUserId: "u-owner",
      createdAt: "x",
    }));
  }
}

/** The JSON client's surface, over the mounted app as one signed-in user. */
export interface Client {
  get(url: string): Promise<Response>;
  put(url: string, body?: unknown): Promise<Response>;
  post(url: string, body?: unknown): Promise<Response>;
  delete(url: string): Promise<Response>;
  /** POSTs `bytes` as the raw body, as an Agent package upload is sent. */
  upload(url: string, bytes: Uint8Array | Buffer): Promise<Response>;
}

/**
 * A fresh key as the server's amsp/keys.ts mints it: the secret (handed to the caller once),
 * its hash and the prefix the list shows. base64url of 32 bytes is 43 characters.
 */
export function mintAgentApiKey(): AgentApiKeyMint {
  const secret = `penguin_${randomBytes(32).toString("base64url")}`;
  return {
    keyId: `key-${randomBytes(8).toString("hex")}`,
    secret,
    tokenHash: createHash("sha256").update(secret).digest("hex"),
    prefix: secret.slice(0, 16),
  };
}

export interface AgentWorldOpts {
  /** Access roles; anyone not named is an outsider to every Project. */
  access?: TestAccess;
  /** Who the organizations employ, by agent id (the census the agents routes' listing reads). */
  employments?: Record<string, Employment[]>;
  /** The snapshot service's log; defaults to collecting nothing. */
  log?: (line: string) => void;
  /** The snapshot service's clock. */
  now?: () => Date;
  /** The admin's master switch the API tab reports; defaults to on. */
  apiEnabled?: () => boolean;
  /** The Project config the API tab resolves model references against; defaults to no models. */
  projectConfig?: Pick<ProjectConfigStore, "loadConfig">;
}

/**
 * The agent domain over a temp root and one in-memory database: the real services, the real
 * repos, and stand-ins at exactly the ports the server binds from above. `agents` is a memory
 * index (the server's AgentsRepo over the db, narrowed to the interface AgentService reads);
 * `library`, `pluginInstaller`, `pluginModules`, `workbenches` and `directorySkills` are
 * pass-through stubs the routes here never exercise past their happy path.
 */
export class AgentWorld {
  readonly root: string;
  readonly db = openDatabase(":memory:", [
    AUTH_SCHEMA,
    SETTINGS_SCHEMA,
    PROJECTS_SCHEMA,
    SESSION_SCHEMA,
    AGENT_API_SCHEMA,
    TRACE_SCHEMA,
  ]);
  readonly access: TestAccess;
  readonly agentConfig: AgentConfigService;
  readonly snapshots: SnapshotService;
  readonly memoryService: MemoryService;
  readonly agentService: AgentService;
  readonly agentApi: AgentApiRepo;
  readonly sessionsRepo: SessionsRepo;
  readonly traceIndex: TraceIndexService;
  readonly traces: TraceService;
  /** The confinement mcp-test starts a local server under; none unless a test sets one. */
  confineSpawn: AgentConfigRouteDeps["confineSpawn"] = () => null;
  private readonly app: Hono<AppEnv>;

  constructor(root: string, opts: AgentWorldOpts = {}) {
    this.root = root;
    this.db.exec("PRAGMA foreign_keys = OFF");
    this.access = opts.access ?? new TestAccess();
    this.agentConfig = wire(AgentConfigService, { paths: { root } });
    this.snapshots = wire(SnapshotService, {
      paths: { root },
      log: sinkLog(opts.log ?? (() => {})),
      clock: { now: opts.now ?? (() => new Date()) },
    });
    this.memoryService = wire(MemoryService, {
      paths: { root },
      agentConfigService: this.agentConfig,
    });
    this.agentService = wire(AgentService, {
      paths: { root },
      agents: new MemoryAgentIndex(),
      agentConfig: this.agentConfig,
      snapshots: this.snapshots,
      library: new EmptyPluginLibrary(),
      pluginInstaller: { install: async () => {}, installBare: async () => {} },
      pluginModules: { ensure: async () => [] },
      workbenches: { migrate: async () => {} },
      directorySkills: { resolve: async () => [] },
      hostCreateAgent: coreCreateAgent,
    });
    this.agentApi = wire(AgentApiRepo, { db: this.db });
    this.sessionsRepo = wire(SessionsRepo, { db: this.db });
    const sources: SessionOrigins = {
      set: () => {},
      get: () => undefined,
      delete: () => {},
    };
    this.traceIndex = wire(TraceIndexService, {
      paths: { root },
      repo: wire(TraceIndexRepo, { db: this.db }),
      sources,
    });
    this.traces = wire(TraceService, {
      paths: { root },
      index: this.traceIndex,
      store: this.traceIndex.repo,
      sessions: this.sessionsRepo,
      sources,
    });
    this.app = this.mount(opts);
  }

  /** One Agent's State, initialized the way the server's Project creation provision it. */
  async createAgent(projectId: string, agentId: string): Promise<void> {
    await coreCreateAgent({ root: this.root, projectId, agentId });
  }

  /** Releases the in-memory SQLite handle. */
  close(): void {
    this.db.close();
  }

  /** The routes as one signed-in user; `sessionVia: "token"` is the local API token's session. */
  client(userId: string, sessionVia: SessionVia = "password"): Client {
    const headers = (body?: unknown): Record<string, string> => ({
      "x-test-user": userId,
      "x-test-via": sessionVia,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    });
    const call =
      (method: string) =>
      (url: string, body?: unknown): Promise<Response> =>
        Promise.resolve(
          this.app.request(url, {
            method,
            headers: headers(body),
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          }),
        );
    return {
      get: (url) => Promise.resolve(this.app.request(url, { headers: headers() })),
      put: call("PUT"),
      post: call("POST"),
      delete: (url) =>
        Promise.resolve(this.app.request(url, { method: "DELETE", headers: headers() })),
      upload: (url, bytes) => {
        const body = new Uint8Array(bytes.byteLength);
        body.set(bytes);
        return Promise.resolve(
          this.app.request(url, {
            method: "POST",
            headers: {
              ...headers(),
              "content-type": "application/octet-stream",
              "content-length": String(bytes.byteLength),
            },
            body,
          }),
        );
      },
    };
  }

  private mount(opts: AgentWorldOpts): Hono<AppEnv> {
    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("*", async (c, next) => {
      const who = c.req.header("x-test-user");
      c.set("user", userRow(who ?? "u1"));
      c.set("sessionVia", (c.req.header("x-test-via") as SessionVia | undefined) ?? "password");
      await next();
    });

    const census = {
      employmentCensus: async (): Promise<{
        employments: Record<string, Employment[]>;
        unreadableCharts: UnreadableChart[];
      }> => ({ employments: opts.employments ?? {}, unreadableCharts: [] }),
      employersOf: async (): Promise<Employment[]> => [],
    };
    const manager = {
      activeCountForAgent: () => 0,
      invalidateAgentRuntimes: () => {},
      beginAgentDeletion: (): Promise<void>[] => [],
      endAgentDeletion: () => {},
    };
    const workbenches = {
      whileReleased: async <T>(_p: string, _a: string, work: () => Promise<T>): Promise<T> =>
        work(),
      releaseAgent: async () => {},
    };
    const rows = { deleteByAgent: () => {} };

    const agentsDeps: AgentsRouteDeps = {
      agentApi: this.agentApi,
      mcpCredentials: rows,
      agentConfigService: this.agentConfig,
      agentService: this.agentService,
      errorsRepo: rows,
      manager,
      access: this.access,
      orgService: census,
      schedulesRepo: rows,
      sessionService: {
        sessionStats: async () => ({
          sessionCount: 0,
          activity: Array.from({ length: 30 }, () => 0),
        }),
      },
      sessionsRepo: this.sessionsRepo,
      traceIndex: this.traceIndex,
      workbenches,
      drafts: rows,
    };
    const archiveDeps: AgentArchiveRouteDeps = {
      root: this.root,
      traceIndex: this.traceIndex,
      traceStore: this.traceIndex.repo,
      sessions: this.sessionsRepo,
      access: this.access,
      agentConfig: this.agentConfig,
      agents: this.agentService,
      snapshots: this.snapshots,
      traces: this.traces,
      workbenches,
      clock: { now: opts.now ?? (() => new Date()) },
      migrateWorkbenches: async () => {},
      ensureWorkbenchLinkTarget: async () => {},
    };
    const configDeps: AgentConfigRouteDeps = {
      agentConfigService: this.agentConfig,
      mcpCredentials: {
        authFor: () => ({
          identity: "nobody",
          token: async () => undefined,
          onUnauthorized: async () => undefined,
          onInsufficientScope: () => undefined,
        }),
        prune: async () => undefined,
      },
      manager,
      access: this.access,
      config: { root: this.root },
      confineSpawn: (projectId, agentId) => this.confineSpawn(projectId, agentId),
    };
    const apiDeps: AgentApiRouteDeps = {
      agentApi: this.agentApi,
      projectConfig: opts.projectConfig ?? { loadConfig: async () => ({ models: [] }) },
      agentConfigService: this.agentConfig,
      access: this.access,
      settings: { getAgentApiEnabled: opts.apiEnabled ?? (() => true) } satisfies Pick<
        Settings,
        "getAgentApiEnabled"
      >,
      clock: { now: () => new Date() },
      mint: mintAgentApiKey,
      approvalModes: ["always-ask", "read-only", "allow-all", "deny-all"],
    };
    const memoryDeps: MemoryRouteDeps = {
      memoryService: this.memoryService,
      sessions: this.sessionsRepo,
      access: this.access,
    };

    app.route("/api/projects/:projectId/agents", agentsRoutes(agentsDeps));
    app.route("/api/projects/:projectId/agents", agentArchiveRoutes(archiveDeps));
    app.route(
      "/api/projects/:projectId/agent-deletions",
      agentDeletionsRoutes({ access: this.access, agentService: this.agentService }),
    );
    app.route("/api/projects/:projectId/agents/:agentId/config", agentConfigRoutes(configDeps));
    app.route("/api/projects/:projectId/agents/:agentId/memory", memoryRoutes(memoryDeps));
    app.route(
      "/api/projects/:projectId/agents/:agentId/avatar",
      agentAvatarRoutes({
        root: this.root,
        agentConfigService: this.agentConfig,
        access: this.access,
      }),
    );
    app.route("/api/projects/:projectId/agents/:agentId/api", agentApiRoutes(apiDeps));
    return app;
  }
}

/** The agents index the server keeps in its db (the AgentIndex mechanism), in memory. */
class MemoryAgentIndex {
  private readonly rows = new Map<string, Map<string, string>>();

  insertOrIgnore(row: { projectId: string; agentId: string; createdAt: string }): void {
    this.of(row.projectId).set(row.agentId, row.createdAt);
  }

  exists(projectId: string, agentId: string): boolean {
    return this.of(projectId).has(agentId);
  }

  list(projectId: string): { projectId: string; agentId: string; createdAt: string }[] {
    return [...this.of(projectId).entries()].map(([agentId, createdAt]) => ({
      projectId,
      agentId,
      createdAt,
    }));
  }

  delete(projectId: string, agentId: string): void {
    this.of(projectId).delete(agentId);
  }

  deleteByProject(projectId: string): void {
    this.rows.delete(projectId);
  }

  private of(projectId: string): Map<string, string> {
    let rows = this.rows.get(projectId);
    if (!rows) {
      rows = new Map();
      this.rows.set(projectId, rows);
    }
    return rows;
  }
}

/** A plugin library with nothing in it: creation paths that pick nothing need nothing. */
class EmptyPluginLibrary {
  list(): LibraryPlugin[] {
    return [];
  }
  async current(): Promise<LibraryPlugin[]> {
    return [];
  }
  get(_name: string): LibraryPlugin | undefined {
    return undefined;
  }
  defaultInstalled(): LibraryPlugin[] {
    return [];
  }
  resolve(names: readonly string[]): LibraryPlugin[] {
    return names.map((name) => {
      throw new HttpError(404, "unknown_plugin", `No such library plugin: ${name}.`);
    });
  }
  seed(picked: readonly string[]): string[] {
    return [...picked];
  }
}
