/**
 * Terminal control plane: `/api/terminals`, one route group of the platform's Hono app.
 *
 * Mounted by http/app.ts's HttpModule beside the business route groups, so all
 * platform routes register into ONE app and swap as one unit. This group owns
 * the terminal and Session management routes and nothing else under its prefix: unknown paths and methods fall
 * to the parent app's notFound, which declines to the runtime. The identity gate is
 * attached per-route, not as a prefix middleware, so a request nothing here serves
 * declines BEFORE authentication, same as a request outside the prefix.
 *
 * Identity is built over the claimed auth capability (terminal/identity.ts), not
 * re-implemented here: the seam runs BEFORE the auth middleware (app.ts mounts it there
 * on purpose, so a push can decide its own authentication), and the resolver wraps the
 * same AuthService the business routes authenticate with. Body limits and the
 * JSON-only rule for writes DO apply already: both middlewares sit above the seam.
 *
 * Split the way this server is built: JSON over HTTP for control, and a separate binary
 * WebSocket for the byte stream (the runtime's terminal/ws.ts hands the socket over; its
 * `/:id/stream` path is deliberately not a route here, so it declines).
 *
 *   GET    /api/terminals            list the caller's terminals
 *   POST   /api/terminals            create one (cwd defaults to the home directory)
 *   *      /api/terminals/commands   one command of a conversation instead of a shell (commands.ts)
 *   GET    /api/terminals/:id        one terminal's metadata
 *   PATCH  /api/terminals/:id        file it under another conversation (`sessionId`)
 *   DELETE /api/terminals/:id        kill it
 *   GET    /api/terminals/:id/capture   plain-text screen contents
 *   POST   /api/terminals/:id/keys      send text or key tokens
 *
 * `capture` and `keys` exist because a terminal should be readable and drivable by things
 * that are not a rendering client — the e2e check for reload fidelity uses them, and they
 * are the same two primitives an agent needs to run a command and read the result.
 *
 * Every terminal carries the conversation it was opened for (`sessionId`, null for none),
 * set on create and changed only by PATCH, when that conversation's id self-heals. It is a
 * grouping within the user’s shells. A non-null binding requires access to that Session.
 */
import {
  closeSessionResources,
  countSessionResources,
  type SessionResourceAccess,
} from "@prismshadow/penguin-library-session/resources";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import { readableSession } from "@prismshadow/penguin-library-session/access";
import { commandRoutes } from "./commands.js";
import type { SessionCommands } from "./commands.js";
import type { TerminalManager } from "./manager.js";
import type { Identity, TerminalEnv } from "./identity.js";

/**
 * Key tokens accepted by POST /keys, so a caller can send Enter or Ctrl-C without
 * hand-encoding control bytes.
 */
const KEY_TOKENS: Record<string, string> = {
  Enter: "\r",
  Tab: "\t",
  Escape: "\x1b",
  Backspace: "\x7f",
  Space: " ",
  Up: "\x1b[A",
  Down: "\x1b[B",
  Right: "\x1b[C",
  Left: "\x1b[D",
  Home: "\x1b[H",
  End: "\x1b[F",
  PageUp: "\x1b[5~",
  PageDown: "\x1b[6~",
  Delete: "\x1b[3~",
};

/** Resolves `keys` into bytes: literal text, or `Enter` / `C-c`-style tokens. */
export function resolveKeys(keys: string, literal: boolean): string {
  if (literal) return keys;
  if (keys in KEY_TOKENS) return KEY_TOKENS[keys] as string;
  const ctrl = /^C-([a-z@[\]\\^_])$/i.exec(keys);
  if (ctrl) {
    const ch = (ctrl[1] as string).toUpperCase();
    return String.fromCharCode(ch.charCodeAt(0) & 0x1f);
  }
  return keys;
}

function optionalInt(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value)) throw badRequest(`${field} must be an integer.`);
  return value as number;
}

/** A conversation id as a request names it: a non-empty string, or null / absent for none. */
function sessionIdOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest("sessionId must be a non-empty string or null.");
  }
  return value.trim();
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=UTF-8" },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    // A JSON `null` or scalar is no body to read fields from, the same as a malformed one.
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * The terminal route group, mounted into the platform's one Hono app beside the business
 * groups (see http/app.ts's HttpModule). Decline (unknown path/method) and error
 * shaping belong to the parent app; what stays here is the routes and their identity
 * gate. `identity` is the runtime's capability; a request it cannot attribute is 401
 * here rather than falling through, because falling through would hand an
 * unauthenticated caller whatever older handler sits behind the seam.
 */
export function terminalRoutes(
  manager: TerminalManager,
  identity: Identity,
  resourceAccess?: SessionResourceAccess,
  commands?: SessionCommands,
): Hono<TerminalEnv> {
  const app = new Hono<TerminalEnv>();

  const gate: MiddlewareHandler<TerminalEnv> = async (c, next) => {
    const user = await identity(c.req.raw);
    if (user === null) {
      return json({ error: { code: "unauthorized", message: "Not signed in." } }, 401);
    }
    c.set("user", user);
    await next();
  };

  const readable = (sessionId: string, userId: string) => {
    if (!resourceAccess) throw new HttpError(503, "unavailable", "Session access is unavailable.");
    return readableSession(
      resourceAccess.sessions.findById(sessionId),
      { userId },
      resourceAccess.access,
    );
  };
  const checkedSession = (value: unknown, userId: string): string | null => {
    const sessionId = sessionIdOf(value);
    return sessionId === null ? null : readable(sessionId, userId).sessionId;
  };

  if (resourceAccess) {
    const path = "/api/terminals/projects/:projectId/session-resources";
    app.get(path, gate, (c) => {
      const userId = c.var.user.userId;
      return json(
        countSessionResources(resourceAccess, userId, c.req.param("projectId"), () =>
          manager.listInfo(userId).filter((pty) => pty.alive),
        ),
      );
    });
    app.post(path + "/:sessionId/open", gate, async (c) => {
      const userId = c.var.user.userId;
      const session = readableSession(
        resourceAccess.sessions.findById(c.req.param("sessionId")!),
        { userId },
        resourceAccess.access,
      );
      if (session.projectId !== c.req.param("projectId")) {
        throw new HttpError(
          404,
          "session_not_found",
          "Session does not exist or you do not have access.",
        );
      }
      const options = { ownerUserId: userId, sessionId: session.sessionId, reuseSession: true };
      try {
        return json((await manager.create({ ...options, cwd: session.workspace })).info());
      } catch (error) {
        // A deleted Workspace still permits a shell in this machine's home directory.
        if (!(error instanceof HttpError) || !error.code.startsWith("cwd_not_")) throw error;
        return json((await manager.create({ ...options, cwd: "~" })).info());
      }
    });
    app.post(path + "/close", gate, async (c) => {
      const userId = c.var.user.userId;
      const body = await readBody(c.req.raw);
      return json(
        await closeSessionResources(
          resourceAccess,
          userId,
          c.req.param("projectId")!,
          body.sessionIds,
          () => manager.listInfo(userId).filter((pty) => pty.alive),
          (id, sessionId) => manager.closeInSession(id, userId, sessionId),
        ),
      );
    });
  }
  app.get("/api/terminals", gate, (c) => json({ terminals: manager.listInfo(c.var.user.userId) }));
  app.post("/api/terminals", gate, async (c) => {
    const body = await readBody(c.req.raw);
    const userId = c.var.user.userId;
    return json(await create(body, manager, userId, checkedSession(body.sessionId, userId)), 201);
  });
  if (commands) {
    commandRoutes(app, {
      gate,
      readable: (value, userId) => {
        const sessionId = sessionIdOf(value);
        if (sessionId === null) throw badRequest("sessionId is required.");
        return readable(sessionId, userId);
      },
      readBody,
      manager,
      commands,
    });
  }
  app.get("/api/terminals/:id", gate, (c) =>
    json(manager.require(c.req.param("id"), c.var.user.userId).info()),
  );
  app.patch("/api/terminals/:id", gate, async (c) => {
    const body = await readBody(c.req.raw);
    // Required, so an empty or mistyped body cannot silently file a shell under no one.
    if (body.sessionId === undefined) throw badRequest("sessionId is required (null for none).");
    manager.require(c.req.param("id"), c.var.user.userId);
    const sessionId = checkedSession(body.sessionId, c.var.user.userId);
    return json(manager.reown(c.req.param("id"), c.var.user.userId, sessionId).info());
  });
  app.delete("/api/terminals/:id", gate, (c) => {
    manager.kill(c.req.param("id"), c.var.user.userId);
    return new Response(null, { status: 204 });
  });
  app.get("/api/terminals/:id/capture", gate, (c) => {
    const session = manager.require(c.req.param("id"), c.var.user.userId);
    const start = c.req.query("start");
    const end = c.req.query("end");
    return json(
      session.capture({
        ...(start !== undefined ? { start: Number.parseInt(start, 10) } : {}),
        ...(end !== undefined ? { end: Number.parseInt(end, 10) } : {}),
      }),
    );
  });
  app.post("/api/terminals/:id/keys", gate, async (c) => {
    const session = manager.require(c.req.param("id"), c.var.user.userId);
    const body = await readBody(c.req.raw);
    if (typeof body.keys !== "string") throw badRequest("keys must be a string.");
    if (!session.alive) {
      throw new HttpError(409, "terminal_exited", "This terminal's shell has exited.");
    }
    session.write(resolveKeys(body.keys, body.literal === true));
    return json({ ok: true });
  });

  return app;
}

async function create(
  body: Record<string, unknown>,
  manager: TerminalManager,
  ownerUserId: string,
  sessionId: string | null,
) {
  const cwd = typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : "~";
  const name = typeof body.name === "string" ? body.name : undefined;
  // Optional shell override (default: the user's login shell). Not an escalation — the
  // terminal already runs arbitrary commands as the server's account.
  const shell = typeof body.shell === "string" && body.shell.trim() ? body.shell.trim() : undefined;
  const session = await manager.create({
    cwd,
    ownerUserId,
    sessionId,
    ...(name !== undefined ? { name } : {}),
    ...(shell !== undefined ? { shell } : {}),
    ...(optionalInt(body.cols, "cols") !== undefined ? { cols: body.cols as number } : {}),
    ...(optionalInt(body.rows, "rows") !== undefined ? { rows: body.rows as number } : {}),
  });
  return session.info();
}
