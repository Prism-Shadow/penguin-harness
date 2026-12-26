/**
 * The fakes the model routes' tests stand in for the server's mechanisms with. Every fake
 * satisfies the port the route declares — nothing here knows a server type.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type {
  CredentialsUpdatedEvent,
  ModelChannelEvent,
  ModelProjectAccess,
  ModelProjectRow,
  ModelRouteAccess,
  ModelRouteChannels,
  ModelRouteConfigStore,
} from "../src/ports.js";

/** The user the auth middleware would inject (each test mounts this middleware itself). */
export const USER_ID = "user123";

/** Complete UserRow fixture for auth middleware injection (zero casts). */
export function testUser(userId = USER_ID): AppEnv["Variables"]["user"] {
  return {
    userId,
    passwordHash: "",
    isAdmin: false,
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

/**
 * Mounts routes the way the server does behind its auth middleware: the middleware's shape
 * only, `c.var.user` set for every request. No server import — the routes under test are
 * plain factories taking their deps.
 */
export function behindAuth(routes: Hono<AppEnv>): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("user", testUser());
    await next();
  });
  app.route("/", routes);
  return app;
}

/** One published channel event, as the channels port recorded it. */
export interface PublishedEvent {
  sessionId: string;
  event: CredentialsUpdatedEvent;
  stream: string | undefined;
}

/** A channels port double: every publish lands in `published`. */
export class FakeChannels implements ModelRouteChannels {
  readonly published: PublishedEvent[] = [];

  constructor(sessions: string[] = []) {
    this.sessions = new Set(sessions);
  }

  private readonly sessions: Set<string>;
  private seq = 0;

  peek(sessionId: string) {
    if (!this.sessions.has(sessionId)) return undefined;
    return {
      publish: (event: CredentialsUpdatedEvent, stream?: string): ModelChannelEvent => {
        this.published.push({ sessionId, event, stream });
        this.seq += 1;
        return {
          id: `fake-${this.seq}`,
          event: stream,
          data: JSON.stringify(event),
        };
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
export class RecordingAccess implements ModelRouteAccess {
  readonly checks: string[] = [];

  constructor(private readonly throws?: (kind: string) => Error | null) {}

  requireProjectAccess(userId: string, projectId: string): ModelProjectAccess {
    this.checks.push(`access:${userId}:${projectId}`);
    this.fail("access");
    return {
      projectId,
      ownerUserId: userId,
      createdAt: "2026-01-01T00:00:00Z",
      role: "owner",
    };
  }

  requireProjectOwner(userId: string, projectId: string): ModelProjectRow {
    this.checks.push(`owner:${userId}:${projectId}`);
    this.fail("owner");
    return {
      projectId,
      ownerUserId: userId,
      createdAt: "2026-01-01T00:00:00Z",
    };
  }

  private fail(kind: string): void {
    const err = this.throws?.(kind) ?? null;
    if (err !== null) throw err;
  }
}

/** A config store double: every method answers a typed value and records the call. */
export function fakeConfigStore(overrides: Partial<ModelRouteConfigStore> = {}) {
  const calls: { method: keyof ModelRouteConfigStore; args: unknown[] }[] = [];
  const store: ModelRouteConfigStore = {
    getModels: async (...args) => {
      calls.push({ method: "getModels", args });
      return overrides.getModels ? overrides.getModels(...args) : { models: [], providers: {} };
    },
    updateModels: async (...args) => {
      calls.push({ method: "updateModels", args });
      return overrides.updateModels
        ? overrides.updateModels(...args)
        : { models: [], providers: {} };
    },
    patchModels: async (...args) => {
      calls.push({ method: "patchModels", args });
      return overrides.patchModels ? overrides.patchModels(...args) : { models: [], providers: {} };
    },
    setProviderConnection: async (...args) => {
      calls.push({ method: "setProviderConnection", args });
      return overrides.setProviderConnection
        ? overrides.setProviderConnection(...args)
        : { models: [], providers: {} };
    },
    syncPresets: async (...args) => {
      calls.push({ method: "syncPresets", args });
      return overrides.syncPresets
        ? overrides.syncPresets(...args)
        : { models: [], providers: {}, added: 0, restored: 0 };
    },
    setDefaultModelRef: async (...args) => {
      calls.push({ method: "setDefaultModelRef", args });
      return overrides.setDefaultModelRef ? overrides.setDefaultModelRef(...args) : args[1];
    },
    testModel: async (...args) => {
      calls.push({ method: "testModel", args });
      return overrides.testModel ? overrides.testModel(...args) : { ok: true };
    },
    detectProtocol: async (...args) => {
      calls.push({ method: "detectProtocol", args });
      return overrides.detectProtocol ? overrides.detectProtocol(...args) : { probes: [] };
    },
    listEndpointModels: async (...args) => {
      calls.push({ method: "listEndpointModels", args });
      return overrides.listEndpointModels
        ? overrides.listEndpointModels(...args)
        : { ok: true, models: [] };
    },
    detectVision: async (...args) => {
      calls.push({ method: "detectVision", args });
      return overrides.detectVision ? overrides.detectVision(...args) : { outcome: "unsupported" };
    },
    detectAudio: async (...args) => {
      calls.push({ method: "detectAudio", args });
      return overrides.detectAudio ? overrides.detectAudio(...args) : { outcome: "unsupported" };
    },
    getGroupBalanceKey: async (...args) => {
      calls.push({ method: "getGroupBalanceKey", args });
      return overrides.getGroupBalanceKey ? overrides.getGroupBalanceKey(...args) : "stored-key";
    },
  };
  return { store, calls };
}
