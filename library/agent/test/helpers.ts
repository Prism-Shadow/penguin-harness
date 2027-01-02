/**
 * Test helpers for the agent domain's own unit tests: a temp data root, an in-memory database,
 * the real services wired over both, and a Hono app that mounts this package's route groups
 * with a stand-in for the server's auth middleware. What stays fake is what the server binds
 * from above — access control, the employment census, the session manager — the same seams the
 * routes' own deps interfaces name; everything in this package (services, repos, routes) is the
 * real thing, exercised exactly as the server assembles it.
 */
import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import {
  canCreateSymlink,
  makeTempRoot as makeSharedTempRoot,
  removeTempRoot,
  removeTempRoots,
} from "@prismshadow/penguin-testing/edges";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { sinkLog } from "@prismshadow/penguin-library-log";
import { wire } from "@prismshadow/penguin-core/kernel";
import { createAgent as coreCreateAgent } from "@prismshadow/penguin-core";
import type { LibraryPlugin } from "@prismshadow/penguin-core";
import { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import { TraceIndexService } from "@prismshadow/penguin-library-trace/trace-index";
import { TraceService } from "@prismshadow/penguin-library-trace/trace-service";
import { UserDraftsRepo } from "@prismshadow/penguin-library-auth/repos/user-drafts";
import { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { AgentApiRepo } from "@prismshadow/penguin-library-agent-api/agent-api-repo";
import type { ErrorLog } from "@prismshadow/penguin-library-observability";
import type { AgentPluginLibrary } from "../src/ports.js";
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
import { makeTestUserRow } from "../../principal/test/testing.js";
import { AGENT_API_SCHEMA } from "@prismshadow/penguin-library-agent-api";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { TRACE_SCHEMA } from "@prismshadow/penguin-library-trace";
import { ProjectAccess } from "../../project/src/access.js";
import { AgentsRepo } from "../../project/src/repos/agents.js";
import { MembersRepo } from "../../project/src/repos/members.js";
import { ProjectsRepo } from "../../project/src/repos/projects.js";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { SCOPE_SCHEMA } from "../../scope/src/schema.js";
import { ScopeNodesRepo } from "../../scope/src/scope-nodes-repo.js";
import { SETTINGS_SCHEMA } from "../../setting/src/schema.js";

// The library/db connection is reached by relative path on purpose: it is not a declared
// dependency of this package, and a devDependency would move pnpm-lock.yaml, which this
// branch must not touch. Same pattern as other cross-package test imports (see
// library/sandbox/test/session-sandbox.test.ts).

/** A fresh directory under the OS temp directory. Remove it with {@link removeTempRoot} when the test is done. */
export function makeTempRoot(): Promise<string> {
  return makeSharedTempRoot("penguin-agent-test-");
}

export { canCreateSymlink, removeTempRoot, removeTempRoots };

/** A user row; delegates to the shared principal test fixture helper. */
export function userRow(userId: string, opts: { isAdmin?: boolean } = {}): UserRow {
  return makeTestUserRow(userId, {
    passwordHash: "",
    createdAt: "2026-01-01T00:00:00Z",
    ...(opts.isAdmin !== undefined ? { isAdmin: opts.isAdmin } : {}),
  });
}

export type ProjectRole = "owner" | "member";

/**
 * The Access the routes reach, backed by real `ProjectsRepo`, `MembersRepo`, `ScopeNodesRepo`,
 * and `ProjectAccess` over an in-memory SQLite database (`[PROJECTS_SCHEMA, SCOPE_SCHEMA]`).
 * Projects are lazily seeded on first lookup so tests can target arbitrary `projectId`s while
 * exercising the real owner/member authorization semantics.
 */
export class TestAccess {
  private readonly hasRoles: boolean;
  private readonly ownerUserId: string;
  private readonly memberUserIds: string[];
  private readonly db = openDatabase(":memory:", [PROJECTS_SCHEMA, SCOPE_SCHEMA]);
  private readonly projects: ProjectsRepo;
  private readonly members: MembersRepo;
  private readonly inner: ProjectAccess;
  private readonly seeded = new Set<string>();

  constructor(roles: Record<string, ProjectRole> = {}) {
    this.db.exec("PRAGMA foreign_keys = OFF");
    const entries = Object.entries(roles);
    this.hasRoles = entries.length > 0;
    let owner: string | undefined;
    const members: string[] = [];
    for (const [userId, role] of entries) {
      if (role === "owner") {
        if (owner !== undefined && owner !== userId) {
          throw new Error(
            `TestAccess supports at most one owner per project (got ${owner}, ${userId}).`,
          );
        }
        owner = userId;
      } else {
        members.push(userId);
      }
    }
    this.ownerUserId = owner ?? "u-owner";
    this.memberUserIds = members;

    const scopeNodes = wire(ScopeNodesRepo, { db: this.db });
    scopeNodes.setup();
    this.projects = wire(ProjectsRepo, { db: this.db, scopeNodes });
    this.projects.setup();
    this.members = wire(MembersRepo, { db: this.db });
    // `ProjectConfigService` requires TOML config files, models, and clock runtime;
    // omit `projectConfig` here instead of casting a partial stub `as ProjectConfigStore`.
    this.inner = wire(ProjectAccess, {
      projects: this.projects,
      members: this.members,
    });
  }

  private ensureProject(projectId: string): void {
    if (!this.hasRoles || this.seeded.has(projectId)) return;
    this.seeded.add(projectId);
    this.projects.insert({
      projectId,
      ownerUserId: this.ownerUserId,
      createdAt: "x",
    });
    for (const userId of this.memberUserIds) {
      this.members.insert({ projectId, userId, createdAt: "x" });
    }
  }

  find(userId: string, projectId: string) {
    this.ensureProject(projectId);
    return this.inner.find(userId, projectId);
  }

  requireProjectAccess(userId: string, projectId: string) {
    this.ensureProject(projectId);
    return this.inner.requireProjectAccess(userId, projectId);
  }

  canAccess(userId: string, projectId: string): boolean {
    this.ensureProject(projectId);
    return this.inner.canAccess(userId, projectId);
  }

  requireProjectOwner(userId: string, projectId: string) {
    this.ensureProject(projectId);
    return this.inner.requireProjectOwner(userId, projectId);
  }

  accessibleProjectIds(userId: string): string[] {
    return this.inner.accessibleProjectIds(userId);
  }

  async listProjects(userId: string) {
    return this.projects.listAccessible(userId).map((row) => ({
      projectId: row.projectId,
      name: row.projectId,
      role: row.role,
      ownerUserId: row.ownerUserId,
      createdAt: row.createdAt,
    }));
  }

  close(): void {
    this.db.close();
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
 * repos (`AgentsRepo`, `AgentApiRepo`, `UserDraftsRepo`, `SchedulesRepo`, `SessionsRepo`,
 * `TraceIndexRepo`, `SessionSources`), and narrow typed stand-ins at the ports bound from
 * above (`library`, `pluginInstaller`, `pluginModules`, `workbenches`, `directorySkills`,
 * `errorsRepo`).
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
  readonly drafts: UserDraftsRepo;
  readonly schedulesRepo: SchedulesRepo;
  readonly sessionsRepo: SessionsRepo;
  readonly traceIndex: TraceIndexService;
  readonly traces: TraceService;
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
      agents: wire(AgentsRepo, { db: this.db }),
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
    this.drafts = wire(UserDraftsRepo, { db: this.db });
    this.schedulesRepo = wire(SchedulesRepo, { db: this.db });
    this.sessionsRepo = wire(SessionsRepo, { db: this.db });
    const sources = new SessionSources();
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

  /** Releases the in-memory SQLite handles. */
  close(): void {
    this.access.close();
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
    // Narrow port double: `library/observability` depends on `library/project` which depends on
    // `library/agent`, so importing `ErrorsRepo` here would introduce a package cycle.
    const errorsRepo = { deleteByAgent: () => {} } satisfies Pick<ErrorLog, "deleteByAgent">;

    const agentsDeps: AgentsRouteDeps = {
      agentApi: this.agentApi,
      agentConfigService: this.agentConfig,
      agentService: this.agentService,
      errorsRepo,
      manager,
      access: this.access,
      orgService: census,
      schedulesRepo: this.schedulesRepo,
      sessionService: {
        sessionStats: async () => ({
          sessionCount: 0,
          activity: Array.from({ length: 30 }, () => 0),
        }),
      },
      sessionsRepo: this.sessionsRepo,
      traceIndex: this.traceIndex,
      workbenches,
      drafts: this.drafts,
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
      manager,
      access: this.access,
      config: { root: this.root },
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

/**
 * A plugin library with nothing in it: creation paths that pick nothing need nothing.
 * Kept as a typed `AgentPluginLibrary` double because `DiskPluginLibrary` lives in
 * `library/plugin`, which depends on `library/project -> library/agent` (cycle).
 */
class EmptyPluginLibrary implements AgentPluginLibrary {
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
  seed(picked: readonly string[], defaults: readonly Pick<LibraryPlugin, "name">[]): string[] {
    const out = [...picked];
    for (const entry of defaults) {
      if (!out.includes(entry.name)) out.push(entry.name);
    }
    return out;
  }
}
