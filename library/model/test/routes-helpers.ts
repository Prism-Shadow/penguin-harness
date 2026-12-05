/**
 * The fakes the model routes' tests stand in for the server's mechanisms with. Every fake
 * satisfies the port the route declares — nothing here knows a server type.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";

/** The user the auth middleware would inject (each test mounts this middleware itself). */
export const USER_ID = "user123";

/**
 * Mounts routes the way the server does behind its auth middleware: the middleware's shape
 * only, `c.var.user` set for every request. No server import — the routes under test are
 * plain factories taking their deps.
 */
export function behindAuth(routes: Hono<AppEnv>): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("user", { userId: USER_ID } as never);
    await next();
  });
  app.route("/", routes);
  return app;
}

/** One published channel event, as the channels port recorded it. */
export interface PublishedEvent {
  sessionId: string;
  event: unknown;
  stream: string | undefined;
}

/** A channels port double: every publish lands in `published`. */
export class FakeChannels {
  readonly published: PublishedEvent[] = [];

  constructor(sessions: string[] = []) {
    this.sessions = new Set(sessions);
  }

  private readonly sessions: Set<string>;

  peek(sessionId: string) {
    if (!this.sessions.has(sessionId)) return undefined;
    return {
      publish: (event: unknown, stream?: string) => {
        this.published.push({ sessionId, event, stream });
      },
    };
  }
}

/** A sessions port double: the rows listByProject answers. */
export function fakeSessions(sessionIds: string[]) {
  return {
    listByProject: () => sessionIds.map((sessionId) => ({ sessionId })),
  };
}

/** Records which access decision a route asked for, and with what arguments. */
export class RecordingAccess {
  readonly checks: string[] = [];

  constructor(private readonly throws?: (kind: string) => Error | null) {}

  requireProjectAccess(userId: string, projectId: string): unknown {
    this.checks.push(`access:${userId}:${projectId}`);
    return this.fail("access");
  }

  requireProjectOwner(userId: string, projectId: string): unknown {
    this.checks.push(`owner:${userId}:${projectId}`);
    return this.fail("owner");
  }

  private fail(kind: string): unknown {
    const err = this.throws?.(kind) ?? null;
    if (err !== null) throw err;
    return {};
  }
}
