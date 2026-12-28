/**
 * Admin user-backend routes: only the built-in admin can use these (403 for non-admins), on
 * every server — the desktop app's included; there is no single-user mode.
 * GET|POST /api/admin/users, POST /api/admin/users/:userId/password, DELETE /api/admin/users/:userId.
 *
 * The users group is this package's (it speaks only the auth service); the @Component that composes the whole `/api/admin` surface stays with the server
 * (`http/routes/admin.ts` keeps it, beside the settings and plugin-config groups), because it
 * reaches capability handles a library cannot name.
 */
import { Hono } from "hono";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { pathParam, readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import type { Admin } from "./auth.js";
import type { UserInfo } from "@prismshadow/penguin-library-principal";

/** GET /api/admin/users. */
export interface AdminUsersResponse {
  users: UserInfo[];
}

export interface AdminUserCreateRequest {
  /** Username, i.e. user_id: `^[a-z][a-z0-9_-]{1,31}$`. */
  userId: string;
  /** Initial password (at least 8 characters), flagged as an initial password. */
  password: string;
}

/** POST /api/admin/users. */
export interface AdminUserCreateResponse {
  user: UserInfo;
}

export interface AdminPasswordResetRequest {
  /** New initial password (at least 8 characters); resets invalidate all of the user's sessions. */
  password: string;
}

/** What this route group reaches — bound by its module (the server's src/modules). */
export interface AdminRouteDeps {
  adminService: Admin;
}

export function adminUsersRoutes(deps: AdminRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "admin_required", "Only an admin can perform this operation.");
    }
    await next();
  });

  app.get("/", (c) => {
    return c.json({ users: deps.adminService.listUsers() } satisfies AdminUsersResponse);
  });

  app.post("/", async (c) => {
    const body = await readJson(c);
    const userId = requireString(body, "userId", { label: "userId" });
    const password = requireString(body, "password", { label: "password" });
    const user = await deps.adminService.createUser(userId, password, c.var.byPerson !== true);
    return c.json({ user } satisfies AdminUserCreateResponse, 201);
  });

  app.post("/:userId/password", async (c) => {
    const body = await readJson(c);
    const password = requireString(body, "password", { label: "password" });
    await deps.adminService.resetPassword(
      pathParam(c, "userId"),
      password,
      c.var.byPerson !== true,
    );
    return c.body(null, 204);
  });

  app.delete("/:userId", async (c) => {
    await deps.adminService.deleteUser(pathParam(c, "userId"), c.var.byPerson === true);
    return c.body(null, 204);
  });

  return app;
}
