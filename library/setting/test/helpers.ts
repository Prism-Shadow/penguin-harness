/**
 * Test helpers: a temp directory root, mirroring the server suite's own (packages/server/test/
 * helpers.ts), and the session stand-in a standalone-mounted route group needs.
 *
 * The routes this package owns reach the request's user through Hono's context variables
 * (`c.var.user`, `c.var.authContext`) — values the server's auth middleware fills during
 * assembly. A standalone mount fills them with a middleware of its own, so a route test needs
 * neither the auth stack nor the assembled app: the gate reads the same two fields either way.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { MiddlewareHandler } from "hono";
import { Amr, type AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import type { UserRow } from "@prismshadow/penguin-library-principal";

export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-setting-test-"));
}

export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** The row the auth middleware would have attached for a signed-in account. */
export function userRow(userId: string, isAdmin: boolean): UserRow {
  return {
    userId,
    passwordHash: "",
    isAdmin,
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

/**
 * Stands in for the auth middleware on a standalone mount: every request is the given user,
 * established the given way (`sessionVia`; `"desktop"` is the shell's own window, `"password"`
 * a browser signed into the same desktop-mode server).
 */
export function asUser(
  user: UserRow,
  sessionVia: "password" | "desktop" | "token" = "password",
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("user", user);
    const amr = Amr.of(sessionVia);
    c.set("authContext", {
      principalId: user.userId,
      isAdmin: user.isAdmin,
      amr: amr.values,
    });
    c.set("amr", amr);
    await next();
  };
}
