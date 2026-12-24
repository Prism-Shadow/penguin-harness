/**
 * Settings › Server › Backup & move's routes (`/api/admin/backup`). The backup plugin's server
 * module (./module.ts) mounts them.
 *
 *   GET  /:parts                 a backup of one part (projects, plugins, agent-state, traces),
 *                                of several (`projects,traces`) or of all four (`all`), streamed
 *                                as a .tar.gz download
 *   POST /restore/plan           what each item a backup file holds would do here
 *   POST /restore/projects       write one Project's config (the Project exists: the client has
 *                                created it through the host's POST /api/projects)
 *   POST /restore/agent-state    add one Agent from its package, or replace its State
 *   POST /restore/traces         land one Agent's conversations, archived
 *
 * The plugin list has no restore route: the client installs through the host's plugin route.
 *
 * Every route is an admin's (403 `admin_required`) and a person's: the local API token every
 * Agent's shell holds is refused (`human_required`), downloads included, so an Agent can neither
 * read every Project's conversations nor overwrite a config.
 */
import { Hono } from "hono";
import { HttpError, readJson, requireHuman } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import type { RestorePlan } from "../types.js";
import { choiceName, partsOfChoice } from "../types.js";
import { backupFileName } from "../format/format.js";
import type { AgentStatePartDeps } from "../parts/agent-state.js";
import { planAgents, restoreAgent } from "../parts/agent-state.js";
import type { PluginsPartDeps } from "../parts/plugins.js";
import { planPlugins } from "../parts/plugins.js";
import type { ProjectsPartDeps } from "../parts/projects.js";
import { planProjects, restoreProject } from "../parts/projects.js";
import type { TracesPartDeps } from "../parts/traces.js";
import { planTraces, restoreTraces } from "../parts/traces.js";
import type { BackupStreamDeps } from "./backup-stream.js";
import { backupStream } from "./backup-stream.js";
import {
  parseAgentRequest,
  parsePlanRequest,
  parseProjectRequest,
  parseTracesRequest,
} from "./requests.js";

export interface BackupRouteDeps {
  stream: BackupStreamDeps;
  projects: ProjectsPartDeps;
  plugins: PluginsPartDeps;
  agentState: AgentStatePartDeps;
  traces: TracesPartDeps;
}

export function backupRoutes(deps: BackupRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(
        403,
        "admin_required",
        "Only an admin can back up or restore the server.",
      );
    }
    requireHuman(c);
    await next();
  });

  app.get("/:parts", (c) => {
    const parts = partsOfChoice(c.req.param("parts"));
    if (parts === null) {
      throw new HttpError(404, "not_found", `There is no backup of ${c.req.param("parts")}.`);
    }
    const name = backupFileName(choiceName(parts), deps.stream.now());
    return c.body(backupStream(deps.stream, parts), 200, {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    });
  });

  app.post("/restore/plan", async (c) => {
    const req = parsePlanRequest(await readJson(c));
    const plan: RestorePlan = {};
    if (req.projects !== undefined) plan.projects = planProjects(deps.projects, req.projects);
    const createdProjects = new Set(
      (plan.projects ?? []).filter((p) => p.action === "add").map((p) => p.id),
    );
    if (req.plugins !== undefined) {
      plan.plugins = await planPlugins(deps.plugins, req.plugins, createdProjects);
    }
    if (req.agents !== undefined) {
      plan.agents = await planAgents(deps.agentState, req.agents, createdProjects);
    }
    const createdAgents = new Set(
      (plan.agents ?? [])
        .filter((a) => a.action === "add")
        .map((a) => `${a.projectId}/${a.agentId}`),
    );
    if (req.traces !== undefined) {
      plan.traces = await planTraces(deps.traces, req.traces, createdAgents);
    }
    return c.json(plan);
  });

  app.post("/restore/projects", async (c) =>
    c.json(await restoreProject(deps.projects, parseProjectRequest(await readJson(c)))),
  );

  app.post("/restore/agent-state", async (c) =>
    c.json(await restoreAgent(deps.agentState, parseAgentRequest(await readJson(c)))),
  );

  app.post("/restore/traces", async (c) =>
    c.json(await restoreTraces(deps.traces, parseTracesRequest(await readJson(c)))),
  );

  return app;
}
