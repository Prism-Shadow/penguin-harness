/**
 * Project routes: GET|POST /api/projects, PATCH|DELETE /api/projects/:p.
 */
import { Hono } from "hono";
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
import type { SkippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";

/** What this route group reaches — bound by the module below. */
export interface ProjectsRouteDeps {
  projectService: Pick<
    ProjectLifecycle,
    "listProjects" | "createProject" | "renameProject" | "deleteProject"
  >;
  /** The machines this Project uses carry its name too (machines/service.ts). */
  machines: ProjectMachines;
}

/** The projects answer the list and the create/update responses carry (see the server's api/types.ts). */
export interface ProjectsResponse {
  projects: ProjectSummary[];
}

export interface ProjectCreateRequest {
  /**
   * Semantic id, specified by the creator: `^[a-z][a-z0-9_-]{1,63}$`, immutable after creation.
   * Non-admins must prefix it with `<username>-` (the web input locks the prefix segment);
   * admins are unrestricted.
   */
  projectId: string;
  /** Display name; defaults to projectId. */
  name?: string;
}

export interface ProjectCreateResponse {
  project: ProjectSummary;
}

export interface ProjectUpdateRequest {
  /** New display name. The projectId itself is immutable — only this label can change. */
  name: string;
}

export interface ProjectUpdateResponse {
  project: ProjectSummary;
}

/**
 * DELETE /api/projects/:projectId when the deletion left files on disk (200; 204 when it left
 * nothing). The Project is deleted either way; what is named here are the entries of its folder
 * the operating system would not let the server remove, each with the OS's code.
 */
export type ProjectDeleteResponse = SkippedPaths;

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

  app.delete("/:projectId", async (c) => {
    // Defensive id validation: deleteProject constructs the project directory path and recursively deletes it.
    const skipped = await deps.projectService.deleteProject(
      c.var.user.userId,
      requireValidId(c, "projectId"),
      c.var.byPerson === true,
    );
    if (skipped.length > 0) return c.json(skippedPaths(skipped) satisfies ProjectDeleteResponse);
    return c.body(null, 204);
  });

  return app;
}
