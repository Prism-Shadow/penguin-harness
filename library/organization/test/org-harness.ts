/**
 * A company-mode harness on doubles: the real file store, caches and service, with the
 * session manager, session creation, the Agent lifecycle (plugin versions included) and usage
 * pricing replaced by recording fakes and the clock under test control. Shared by the runtime
 * and scenario suites so both exercise the same seams the app binds in production.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { saveProjectConfig } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { MembersRepo } from "@prismshadow/penguin-library-project/repos/members";
import { OrgCacheRepo } from "@prismshadow/penguin-library-organization/organizations";
import { ProjectsRepo } from "@prismshadow/penguin-library-project/repos/projects";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { OrgStore } from "@prismshadow/penguin-library-organization/store";
import type { ErrorRecordArgs } from "@prismshadow/penguin-library-observability";
import { DEFAULT_EMPLOYEE_PLUGINS } from "@prismshadow/penguin-library-organization/runtime/deps";
import type { OrgDeps } from "@prismshadow/penguin-library-organization/runtime/deps";
import { OrganizationScheduler } from "@prismshadow/penguin-library-organization/runtime/scheduler";
import { OrganizationService } from "@prismshadow/penguin-library-organization/runtime/service";
import { SEMANTIC_ID_RULES } from "@prismshadow/penguin-library-project/semantic-id";
import { suggestSemanticId } from "@prismshadow/penguin-library-project/semantic-id-suggest";
import { isNewSemanticId } from "@prismshadow/penguin-library-http/ids";
import { ProjectConfigService } from "@prismshadow/penguin-library-project/project-config-service";
import type { ServerEvent } from "@prismshadow/penguin-library-project";

export interface StartedTask {
  sessionId: string;
  text: string;
  queueIfBusy: boolean;
}

export interface OrgHarness {
  root: string;
  projectId: string;
  store: OrgStore;
  cache: OrgCacheRepo;
  sessions: SessionsRepo;
  service: OrganizationService;
  scheduler: OrganizationScheduler;
  /** The controlled clock; assign to move time. */
  clock: { nowMs: number };
  /** Sessions currently reported as running by the fake manager. */
  busy: Set<string>;
  /** Every Task the runtime started, in order. */
  started: StartedTask[];
  /** Every session the fake creator opened. */
  created: Array<{ projectId: string; agentId: string; workspace?: string; client: "org" }>;
  /** Agents the fake lifecycle created, with their plugin seeds. */
  agentsCreated: Array<{ agentId: string; plugins: readonly string[] }>;
  /** AGENTS.md text written per Agent. */
  briefs: Map<string, string>;
  /** Cost per session the fake pricing reports. */
  costs: Map<string, number>;
  events: ServerEvent[];
  errors: ErrorRecordArgs[];
  /** The admin master switch. */
  flags: { companyMode: boolean };
  /** The Agents that exist in the Project, as the fake gateway answers `exists`; delete one to make its desk unopenable. */
  agents: Set<string>;
  /** The plugin library and the Agents' installed copies, as the fake gateway answers them. */
  plugins: FakePlugins;
  /** Closes the database and removes the harness's temporary data root. */
  cleanup: () => Promise<void>;
}

/**
 * What the fake `agents` gateway knows about plugins: the version the library offers per
 * plugin name, the version each Agent carries (keyed `<agentId>:<plugin>`), the updates it was
 * asked to perform, and the pairs whose update throws. A hire records every plugin it was
 * created with at the library's version, so an employee is up to date until a test sets one of
 * its entries back.
 */
export interface FakePlugins {
  library: Map<string, string>;
  installed: Map<string, string>;
  updated: Array<{ agentId: string; plugin: string }>;
  failUpdates: Set<string>;
}

/** The version the fake library offers for every plugin an employee is hired with. */
export const FAKE_LIBRARY_VERSION = "2026.09.14.1";

/** A fresh directory under the OS temp directory, one harness's data root; callers remove it in teardown. */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-library-organization-test-"));
}

function textOf(input: AmspRecord[]): string {
  const first = input[0] as { payload?: { text?: string } } | undefined;
  return first?.payload?.text ?? "";
}

export async function makeOrgHarness(opts: {
  projectId?: string;
  ownerUserId?: string;
  nowMs: number;
  /** Which server this is and how it reaches another; none = a server with no machines. */
  machines?: OrgMachines;
  /** What plugins release when an organization is deleted; none by default. */
  retirements?: OrgDeps["retirements"];
  /** How a deleted organization's session is stopped; none by default. */
  stopSession?: OrgDeps["stopSession"];
}): Promise<OrgHarness> {
  const projectId = opts.projectId ?? "p1";
  const owner = opts.ownerUserId ?? "alice";
  const root = await makeTempRoot();
  await saveProjectConfig(root, projectId, {
    default_model: { provider: "custom", model_id: "m-bench" },
    models: [{ provider: "custom", model_id: "m-bench" }],
  });
  const db = openDatabase(":memory:");
  wire(UsersRepo, { db }).insert({
    userId: owner,
    passwordHash: "x",
    isAdmin: false,
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: "2026-08-01T00:00:00Z",
  });
  const projects = wire(ProjectsRepo, { db });
  projects.insert({ projectId, ownerUserId: owner, createdAt: "2026-08-01T00:00:00Z" });
  const sessions = wire(SessionsRepo, { db });
  const cache = wire(OrgCacheRepo, { db });
  const store = new OrgStore(root);
  const clock = { nowMs: opts.nowMs };
  const busy = new Set<string>();
  const started: StartedTask[] = [];
  const created: OrgHarness["created"] = [];
  const agentsCreated: OrgHarness["agentsCreated"] = [];
  const briefs = new Map<string, string>();
  const costs = new Map<string, number>();
  const events: ServerEvent[] = [];
  const errors: ErrorRecordArgs[] = [];
  const flags = { companyMode: true };
  const existingAgents = new Set<string>();
  const plugins: FakePlugins = {
    library: new Map(DEFAULT_EMPLOYEE_PLUGINS.map((name) => [name, FAKE_LIBRARY_VERSION])),
    installed: new Map(),
    updated: [],
    failUpdates: new Set(),
  };
  let seq = 0;
  const deps: OrgDeps = {
    root,
    store,
    cache,
    projects,
    members: wire(MembersRepo, { db }),
    sessions,
    runner: {
      statusOf: (id) => (busy.has(id) ? "running" : "idle"),
      startTask: async (sessionId, input, o) => {
        started.push({ sessionId, text: textOf(input), queueIfBusy: o?.queueIfBusy === true });
        return { sessionId, queued: busy.has(sessionId) };
      },
    },
    sessionCreator: {
      createSession: async (args) => {
        seq++;
        const sessionId = `session-2026-09-01-00-00-${String(seq).padStart(2, "0")}-${String(seq).padStart(8, "0")}`;
        created.push({
          projectId: args.projectId,
          agentId: args.agentId,
          ...(args.workspace !== undefined ? { workspace: args.workspace } : {}),
          client: args.client,
        });
        const createdAt = new Date(clock.nowMs).toISOString();
        sessions.insert({
          sessionId,
          projectId: args.projectId,
          agentId: args.agentId,
          provider: args.provider ?? "custom",
          modelId: args.modelId ?? "m-bench",
          workspace: args.workspace ?? root,
          approvalMode: args.approvalMode ?? "allow-all",
          title: null,
          // The row the real SessionService writes carries the caller's hint verbatim; a
          // fake that hardcoded "web" here would pass the marker's own test.
          client: args.client,
          lastActiveAt: createdAt,
          createdAt,
        });
        return { sessionId, workspace: args.workspace ?? root };
      },
    },
    agents: {
      exists: async (_p, agentId) => existingAgents.has(agentId),
      create: async (_p, agentId, _name, _description, seeds) => {
        existingAgents.add(agentId);
        agentsCreated.push({ agentId, plugins: seeds });
        // Creation installs the library's current content, which is why a fresh hire is never
        // a candidate for the pass that keeps plugins current.
        for (const name of seeds) {
          const version = plugins.library.get(name);
          if (version !== undefined) plugins.installed.set(`${agentId}:${name}`, version);
        }
      },
      displayName: async (_p, agentId) => `Name of ${agentId}`,
      writeAgentsMd: async (_p, agentId, content) => {
        briefs.set(agentId, content);
      },
      pluginVersion: async (_p, agentId, plugin) => ({
        installed: plugins.installed.get(`${agentId}:${plugin}`) ?? null,
        library: plugins.library.get(plugin) ?? null,
      }),
      updatePlugin: async (_p, agentId, plugin) => {
        if (plugins.failUpdates.has(`${agentId}:${plugin}`)) {
          throw new Error(`plugin ${plugin} could not be written`);
        }
        const version = plugins.library.get(plugin);
        if (version === undefined) throw new Error(`Plugin is not in the library: ${plugin}`);
        plugins.installed.set(`${agentId}:${plugin}`, version);
        plugins.updated.push({ agentId, plugin });
      },
    },
    projectConfig: wire(ProjectConfigService, { paths: { root } }),
    usage: {
      costBySession: async (_p, ids) => ({
        bySession: new Map(ids.filter((id) => costs.has(id)).map((id) => [id, costs.get(id)!])),
        unpriced: false,
      }),
      dailyCostForSessions: async () => [],
    },
    messagingChannel: () => null,
    // The semantic-id vocabulary is the project domain's; the harness binds it the way the
    // app's module does, minus the model ask (completeOnce stays unset, as the deps field
    // allows).
    semanticId: {
      suggest: ({ projectId, name, kind, taken, completeOnce, recordFailure }) =>
        suggestSemanticId({ completeOnce, recordFailure }, projectId, {
          name,
          kind,
          rule: SEMANTIC_ID_RULES[kind],
          taken,
        }),
      acceptsNew: isNewSemanticId,
    },
    errors: { record: (e) => void errors.push(e) },
    notifyProject: (_p, event) => void events.push(event),
    companyModeEnabled: () => flags.companyMode,
    ...(opts.machines !== undefined ? { machines: opts.machines } : {}),
    ...(opts.retirements !== undefined ? { retirements: opts.retirements } : {}),
    ...(opts.stopSession !== undefined ? { stopSession: opts.stopSession } : {}),
    now: () => clock.nowMs,
    log: () => {},
  };
  const scheduler = new OrganizationScheduler(deps, { intervalMs: 1_000_000 });
  const service = new OrganizationService(deps, scheduler);
  return {
    root,
    projectId,
    store,
    cache,
    sessions,
    service,
    scheduler,
    clock,
    busy,
    started,
    created,
    agentsCreated,
    briefs,
    costs,
    events,
    errors,
    flags,
    agents: existingAgents,
    plugins,
    cleanup: async () => {
      db.close();
      await fs.rm(root, { recursive: true, force: true });
    },
  };
}
