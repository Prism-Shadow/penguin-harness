/**
 * Agent routes:
 * GET|POST /api/projects/:p/agents, DELETE /:agentId (owner only), and
 * GET /api/projects/:p/agent-deletions/:deletionId (owner only), how far a delete's background
 * removal has got.
 * The list is the union of DB entries and directory scan results, including active
 * Session count, total Session count, config last-modified time, the Agent's author, whether
 * its API switch is on, and the organizations of the Project that employ it. Listing first
 * gives an employee without an author `author: company` (agent-author-migration.ts).
 * An employed Agent is not deleted: DELETE answers 409 `agent_employed`, naming each
 * organization and title, until the employee has left every one of them. The whole delete
 * chain, that guard included, is agent-deletion.ts, which the organization delete
 * runs too for the employees it takes with it.
 *
 * Moved from the server (http/routes/agents.ts); the server's AgentRoutes component still
 * wires these and keeps the skills route (services/agent-routes.ts).
 */
import { Hono } from "hono";
import { AGENT_AUTHORS } from "@prismshadow/penguin-core";
import type {
  AgentCreateResponse,
  AgentDeleteResponse,
  AgentDeletionResponse,
  AgentsResponse,
  AgentSummary,
} from "../types.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  badRequest,
  optionalBoolean,
  optionalEnum,
  optionalString,
  optionalStringArray,
  readJson,
  requireProjectDir,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { SessionService } from "@prismshadow/penguin-library-session/session-service";
import type { AgentConfig, AgentLifecycle } from "../contract.js";
import type { TraceIndex } from "@prismshadow/penguin-library-trace";
import type { ErrorLog } from "@prismshadow/penguin-library-observability";
import type { Schedules, SessionIndex } from "@prismshadow/penguin-library-session";
import type { Access } from "@prismshadow/penguin-library-project";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { UserDraftsStore } from "@prismshadow/penguin-library-auth";
import type { AgentEmploymentCensus, AgentRoutesSessions } from "../ports.js";
import { deleteAgentEverywhere } from "../agent-deletion.js";
import type { AgentDeletionWorkbenches } from "../agent-deletion.js";
import { migrateEmployeeAuthors } from "../agent-author-migration.js";

/** What this route group reaches — bound by its module (src/modules). */
export interface AgentsRouteDeps {
  agentApi: Pick<AgentApi, "enabledAgents" | "deleteByAgent">;
  scopeNodes: ScopeNodes;
  agentConfigService: Pick<AgentConfig, "requireExists" | "isBuiltinAgent" | "stampMissingAuthor">;
  agentService: Pick<
    AgentLifecycle,
    "listAgents" | "createAgent" | "deleteAgent" | "agentDeletion"
  >;
  errorsRepo: Pick<ErrorLog, "deleteByAgent">;
  manager: AgentRoutesSessions;
  access: Pick<Access, "requireProjectAccess" | "requireProjectOwner">;
  orgService: AgentEmploymentCensus;
  schedulesRepo: Pick<Schedules, "deleteByAgent">;
  sessionService: Pick<SessionService, "sessionStats">;
  sessionsRepo: Pick<SessionIndex, "listByAgent" | "deleteByAgent">;
  traceIndex: Pick<TraceIndex, "removeAgent">;
  workbenches: AgentDeletionWorkbenches;
  /** Users' unsent drafts, which go with the Agent's Sessions. */
  drafts: Pick<UserDraftsStore, "deleteBySessions">;
}

/** Window size in days for the card's activity sparkline (last 30 days, including today). */
const ACTIVITY_DAYS = 30;

export function agentsRoutes(deps: AgentsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    // Defensive id validation: don't rely on the implicit invariant that requireProjectAccess always runs before path construction.
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    // One read of the Project's organizations for every Agent's employments, and for the
    // organizations whose chart cannot be read (who they employ is unknown) — before the
    // Agents are read, so an employee the migration just stamped lists with its new author.
    const { employments, unreadableCharts } = await deps.orgService.employmentCensus(projectId);
    await migrateEmployeeAuthors(deps.agentConfigService, projectId, Object.keys(employments));
    const items = await deps.agentService.listAgents(projectId);
    // One query for the whole list: which Agents have their API switch on (this server's web.db).
    const scopeId = deps.scopeNodes.walk([{ kind: "project", id: projectId }])?.id;
    const apiEnabled = new Set(scopeId === undefined ? [] : deps.agentApi.enabledAgents(scopeId));
    const agents: AgentSummary[] = await Promise.all(
      items.map(async (item) => {
        const stats = await deps.sessionService.sessionStats(
          projectId,
          item.agentId,
          ACTIVITY_DAYS,
        );
        const employed = Object.hasOwn(employments, item.agentId)
          ? employments[item.agentId]
          : undefined;
        return {
          ...item,
          activeSessionCount: deps.manager.activeCountForAgent(projectId, item.agentId),
          sessionCount: stats.sessionCount,
          sessionActivity: stats.activity,
          apiEnabled: apiEnabled.has(item.agentId),
          ...(employed !== undefined ? { employments: employed } : {}),
        };
      }),
    );
    return c.json({
      agents,
      ...(unreadableCharts.length > 0 ? { unreadableCharts } : {}),
    } satisfies AgentsResponse);
  });

  app.post("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const body = await readJson(c);
    const agentId = requireString(body, "agentId", { label: "agentId" });
    const name = optionalString(body, "name", { minLen: 1, maxLen: 100, label: "name" });
    const description = optionalString(body, "description", {
      maxLen: 2000,
      label: "description",
    });
    const author = optionalEnum(body, "author", AGENT_AUTHORS);
    // Library plugins to seed the new Agent with (the create dialog's picker); unknown names
    // are rejected before the Agent directory exists.
    const plugins = optionalStringArray(body, "plugins");
    // The library's default-install plugins join them unless the client sent its complete list.
    const defaultPlugins = optionalBoolean(body, "defaultPlugins");
    // Skills imported from a directory the user picked. The pair only means anything together, so
    // half of it is a bad request rather than a silently ignored field.
    const skillsDirectory = optionalString(body, "skillsDirectory", {
      minLen: 1,
      maxLen: 4096,
      label: "skillsDirectory",
    });
    const directorySkills = optionalStringArray(body, "directorySkills");
    let directory: { path: string; names: string[] } | undefined;
    if (skillsDirectory !== undefined || directorySkills !== undefined) {
      if (skillsDirectory === undefined || directorySkills === undefined) {
        throw badRequest("skillsDirectory and directorySkills must be sent together.");
      }
      // The same admission the discovery route applies, so the two entry points cannot disagree
      // on what a valid directory is: a relative path would otherwise resolve against the server
      // process's cwd instead of being rejected.
      directory = { path: await requireProjectDir(skillsDirectory), names: directorySkills };
    }
    const item = await deps.agentService.createAgent(projectId, agentId, {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(author !== undefined ? { author } : {}),
      ...(plugins !== undefined ? { plugins } : {}),
      ...(defaultPlugins !== undefined ? { defaultPlugins } : {}),
      ...(directory !== undefined ? { directory } : {}),
      // The creator brings the plugins' server modules along (PRFC-0031).
      actor: { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin },
    });
    const agent: AgentSummary = {
      ...item,
      activeSessionCount: 0,
      sessionCount: 0,
      sessionActivity: Array.from({ length: ACTIVITY_DAYS }, () => 0),
      // A new Agent's API is off until its owner turns it on.
      apiEnabled: false,
    };
    return c.json({ agent } satisfies AgentCreateResponse, 201);
  });

  app.delete("/:agentId", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    // Deletion is a Project-level management operation: owner only.
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const deletion = await deleteAgentEverywhere(
      {
        ...deps,
        removeAgentTraces: (p, a) => {
          const id = deps.scopeNodes.walk([{ kind: "project", id: p }])?.id;
          if (id !== undefined) deps.traceIndex.removeAgent(id, a);
        },
        deleteAgentSchedules: (p, a) => {
          const id = deps.scopeNodes.walk([{ kind: "project", id: p }])?.id;
          if (id !== undefined) deps.schedulesRepo.deleteByAgent(id, a);
        },
        deleteAgentErrors: (p, a) => {
          const id = deps.scopeNodes.walk([{ kind: "project", id: p }])?.id;
          if (id !== undefined) deps.errorsRepo.deleteByAgent(id, a);
        },
        deleteAgentApi: (p, a) => {
          const id = deps.scopeNodes.walk([{ kind: "project", id: p }])?.id;
          if (id !== undefined) deps.agentApi.deleteByAgent(id, a);
        },
      },
      projectId,
      agentId,
    );
    return c.json({ deletion } satisfies AgentDeleteResponse, 202);
  });

  return app;
}

/** GET /api/projects/:projectId/agent-deletions/:deletionId: where a delete's removal stands. */
export function agentDeletionsRoutes(
  deps: Pick<AgentsRouteDeps, "access" | "agentService">,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/:deletionId", (c) => {
    const projectId = requireValidId(c, "projectId");
    const deletionId = requireValidId(c, "deletionId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const deletion = deps.agentService.agentDeletion(projectId, deletionId);
    if (deletion === null) {
      throw new HttpError(404, "agent_deletion_not_found", "No such deletion is in progress.");
    }
    return c.json({ deletion } satisfies AgentDeletionResponse);
  });

  return app;
}
