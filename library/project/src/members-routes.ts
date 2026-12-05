/**
 * Member authorization routes:
 * GET|POST /api/projects/:p/members, DELETE /api/projects/:p/members/:userId.
 * Reading requires access; adding/removing is owner-only (validated inside the service).
 * Desktop mode rejects the whole surface (single-user; 403 `desktop_single_user`).
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { MiddlewareHandler } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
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
  desktopMode: boolean;
  projectService: Pick<ProjectLifecycle, "listMembers" | "addMember" | "removeMember">;
}

/**
 * Guard for user-management surfaces, as the member routes use it: the desktop app is
 * single-user, so the whole surface answers 403 with a dedicated code rather than being
 * unmounted — a stray client gets a clear, localizable error instead of a 404. The server's
 * own desktop routes carry the same guard for the admin user surface (their copy in the
 * server's routes/desktop.ts; the shapes are the same).
 */
function rejectInDesktopMode(deps: MembersRouteDeps): MiddlewareHandler {
  return async (_c, next) => {
    if (deps.desktopMode) {
      throw new HttpError(
        403,
        "desktop_single_user",
        "User management is disabled in the desktop app (single-user mode).",
      );
    }
    await next();
  };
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

  app.use("*", rejectInDesktopMode(deps));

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
