/**
 * Project routes: GET|POST /api/projects, PATCH|DELETE /api/projects/:p,
 * PUT /api/projects/:p/workspace-trust.
 */
import path from "node:path";
import { Hono } from "hono";
import { requireHuman } from "@prismshadow/penguin-library-auth/require-human";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import {
  badRequest,
  optionalString,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { ProjectLifecycle } from "./project.js";
import type { ProjectSummary } from "@prismshadow/penguin-library-session";
import type { ProjectMachines } from "./ports.js";
import { skippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";
import type {
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectDeleteResponse,
  ProjectUpdateRequest,
  ProjectUpdateResponse,
  ProjectsResponse,
} from "./types.js";

export type {
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectDeleteResponse,
  ProjectUpdateRequest,
  ProjectUpdateResponse,
  ProjectsResponse,
};

/** What this route group reaches — bound by the module below. */
export interface ProjectsRouteDeps {
  projectService: Pick<
    ProjectLifecycle,
    "listProjects" | "createProject" | "renameProject" | "trustWorkspace" | "deleteProject"
  >;
  /** The machines this Project uses carry its name too (machines/service.ts). */
  machines: ProjectMachines;
}

export function projectsRoutes(deps: ProjectsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const projects = await deps.projectService.listProjects(c.var.user.userId);
    return c.json({ projects } satisfies ProjectsResponse);
  });

  app.post("/", async (c) => {
    const body = await readJson(c);
    const projectId = requireString(body, "projectId", { label: "projectId" });
    const name = optionalString(body, "name", { minLen: 1, maxLen: 100, label: "name" });
    const project = await deps.projectService.createProject(c.var.user, projectId, name);
    return c.json({ project } satisfies ProjectCreateResponse, 201);
  });

  /** Rename (owner): the display name only — the id names the directory and is immutable. */
  app.patch("/:projectId", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const body = await readJson(c);
    // Trimmed before the length check, so "   " is rejected rather than stored as a blank
    // display name (minLen alone counts the spaces). The web client trims too; this makes a
    // direct API call behave the same.
    const name = requireString(body, "name", { maxLen: 100, label: "name" }).trim();
    if (name === "") throw badRequest("name must be at least 1 characters.");
    const project = await deps.projectService.renameProject(c.var.user.userId, projectId, name);
    // Not awaited: the person renaming is not the one who should wait for a set of ssh tunnels.
    void deps.machines.syncConfigEverywhere(projectId);
    return c.json({ project } satisfies ProjectUpdateResponse);
  });

  /**
   * Whether Agents may use what a repository brings for them (any member, as for a Session's
   * settings). Not the local API token: an Agent holds it, and may not agree for itself.
   */
  app.put("/:projectId/workspace-trust", async (c) => {
    const projectId = requireValidId(c, "projectId");
    requireHuman(c);
    const body = await readJson(c);
    const workspace = requireString(body, "workspace");
    if (!path.isAbsolute(workspace)) throw badRequest("workspace must be an absolute path.");
    if (typeof body.trusted !== "boolean") throw badRequest("trusted must be a boolean.");
    const { userId } = c.var.user;
    await deps.projectService.trustWorkspace(userId, projectId, workspace, body.trusted);
    return c.body(null, 204);
  });

  app.delete("/:projectId", async (c) => {
    // Defensive id validation: deleteProject constructs the project directory path and recursively deletes it.
    const skipped = await deps.projectService.deleteProject(
      c.var.user.userId,
      requireValidId(c, "projectId"),
    );
    if (skipped.length > 0) return c.json(skippedPaths(skipped) satisfies ProjectDeleteResponse);
    return c.body(null, 204);
  });

  return app;
}
