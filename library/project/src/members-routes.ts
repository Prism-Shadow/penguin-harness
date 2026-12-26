/**
 * Member authorization routes:
 * GET|POST /api/projects/:p/members, DELETE /api/projects/:p/members/:userId.
 * Reading requires access; adding/removing is owner-only (validated inside the service).
 * Served on every server, the desktop app's included: there is no single-user mode.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import {
  pathParam,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { MemberInfo, ProjectLifecycle } from "./project.js";

/**
 * What this route group reaches — bound by the project-admin component (projects-routes.ts).
 */
export interface MembersRouteDeps {
  projectService: Pick<ProjectLifecycle, "listMembers" | "addMember" | "removeMember">;
}

/** The members answer the member list and the add response carry (see the server's api/types.ts). */
export interface MembersResponse {
  members: MemberInfo[];
}

export interface MemberAddRequest {
  /** Username of the user being granted access (owner invites by username). */
  userId: string;
}

export interface MemberAddResponse {
  member: MemberInfo;
}

export function membersRoutes(deps: MembersRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    // Defensive id validation.
    const members = deps.projectService.listMembers(
      c.var.user.userId,
      requireValidId(c, "projectId"),
    );
    return c.json({ members } satisfies MembersResponse);
  });

  app.post("/", async (c) => {
    const body = await readJson(c);
    const userId = requireString(body, "userId", { label: "userId" });
    const member = deps.projectService.addMember(
      c.var.user.userId,
      requireValidId(c, "projectId"),
      userId,
    );
    return c.json({ member } satisfies MemberAddResponse, 201);
  });

  app.delete("/:userId", (c) => {
    deps.projectService.removeMember(
      c.var.user.userId,
      requireValidId(c, "projectId"),
      pathParam(c, "userId"),
    );
    return c.body(null, 204);
  });

  return app;
}
