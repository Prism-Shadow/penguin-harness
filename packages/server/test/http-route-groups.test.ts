/**
 * What a route group's `auth` flag means, wherever the group lands (http/app.ts), and what a
 * web contribution's data may not overwrite (http/routes/contributions.ts). Both modules are
 * wired by hand: the point is the assembly, not the tree around it.
 *
 * The auth stub here is the whole story of the {@link Authenticator} contract: the
 * four members the gates ask for are all the HTTP core needs — a fat Auth is nowhere in sight.
 * The error sink and the access probe arrive as contributions too, so the same harness proves
 * the slot inversion: an error is recorded attributed through them, and answered — though not
 * recorded — with no sink at all.
 *
 * - Given a token-only group, missing or wrong Bearer credentials are refused.
 * - Given nested protected groups, one valid Bearer authenticates the request once.
 * - Given a Remote cookie already authenticated by an outer user group, a nested token-only
 *   group still requires the actual Bearer credential.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Contributed } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { LOCAL_API_TOKEN_VERIFIER_ID } from "@prismshadow/penguin-library-auth";
import type { Authenticator, Authorizer, UserFinder } from "@prismshadow/penguin-library-auth";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import { HttpModule, HttpErrorSink } from "../src/http/app.js";
import { HttpError, handleError } from "@prismshadow/penguin-library-http/errors";
import { hmrRoutes } from "../src/hmr/routes.js";
import { healthRoutes } from "../src/http/routes/health.js";
import { WebModule } from "../src/http/routes/contributions.js";
import {
  DEFAULT_ATTACHMENT_MAX_MB,
  DEFAULT_ATTACHMENT_TOTAL_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";

const TOKEN = "good-token";
const USER: UserRow = {
  userId: "u1",
  isAdmin: false,
  passwordHash: "",
  passwordIsInitial: false,
  displayName: null,
  avatar: null,
  createdAt: "",
};

/** Minimal Authenticator stub for HTTP gate tests. */
function authenticatorStub(
  asks: { apiTokens: string[]; cookies: string[]; principalId?: string },
  onBearer?: () => void,
): Authenticator {
  const principalId = asks.principalId ?? USER.userId;
  return {
    sessionTtlMs: 1000,
    verifyRequest: (creds) => {
      if (creds.bearer !== undefined && creds.bearer !== null) {
        onBearer?.();
        if (creds.verifierId !== undefined && creds.verifierId !== LOCAL_API_TOKEN_VERIFIER_ID) {
          return null;
        }
        return asks.apiTokens.includes(creds.bearer)
          ? {
              principalId,
              amr: ["token"],
              authTime: "",
              verifierId: LOCAL_API_TOKEN_VERIFIER_ID,
              via: "token",
              renewed: false,
            }
          : null;
      }
      if (creds.verifierId !== undefined) return null;
      for (const cookie of creds.cookies ?? []) {
        if (asks.cookies.includes(cookie.token)) {
          return {
            principalId,
            amr: ["remote"],
            authTime: "",
            via: "remote",
            renewed: false,
            matchedCookie: cookie,
          };
        }
      }
      return null;
    },
    sessionIsLive: (token) => asks.cookies.includes(token),
    sessionIdIsLive: () => false,
    onSessionRevoked: () => () => {},
    authenticate: () => Promise.reject(new Error("unused")),
    continueChallenge: () => Promise.reject(new Error("unused")),
    logout: () => {},
    resetThrottle: () => {},
  };
}

interface Group {
  id: string;
  prefix: string;
  auth: "user" | "token" | "none";
  order: number;
  /** The one path this group serves; every path under its prefix when omitted. */
  only?: string;
}

/** A group that answers with the user the gate put on the context, or "anonymous". */
function group({ only, ...g }: Group): Contributed {
  const app = new Hono<AppEnv>();
  app.all(only ?? "*", (c) =>
    c.json({ group: g.id, user: (c.var.user as UserRow | undefined)?.userId ?? "anonymous" }),
  );
  const { id, ...data } = g;
  return { id, from: "test", data, code: app };
}

/** The same shape, but its handler throws: the core's onError is what answers it. */
function throwingGroup({ only, ...g }: Group): Contributed {
  const app = new Hono<AppEnv>();
  app.all(only ?? "*", () => {
    throw new Error("broken group");
  });
  const { id, ...data } = g;
  return { id, from: "test", data, code: app };
}

function assemble(
  groups: Group[],
  extra: { contributions?: ClassCtx["contributions"]; userFinder?: UserFinder } = {},
): {
  fetch(path: string, token?: string, cookie?: string): Promise<Response>;
  authentications(): number;
} {
  let authentications = 0;
  const http = wire(HttpModule, {
    config: { trustProxy: false },
    log: { line: () => {} },
    authenticator: authenticatorStub({ apiTokens: [TOKEN], cookies: ["remote-cookie"] }, () => {
      authentications += 1;
    }),
    userFinder: extra.userFinder ?? {
      findById: (id: string) => (id === USER.userId ? USER : null),
    },
  });
  http.setup({
    contributions: {
      routes: groups.map(group),
      // The first contributions in: the sink records (attributed through the probe).
      errorSink: [{ id: "test.errorSink", from: "test", data: {}, code: { record: () => {} } }],
      accessProbe: [{ id: "test.accessProbe", from: "test", data: {}, code: {} }],
      ...extra.contributions,
    },
  } as unknown as ClassCtx);
  return {
    fetch: (path, token, cookie) =>
      http.http.fetch(
        new Request(`http://localhost${path}`, {
          headers: {
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
            ...(cookie === undefined ? {} : { cookie: `penguin_session=${cookie}` }),
          },
        }),
      ),
    authentications: () => authentications,
  };
}

describe("a route group's auth flag", () => {
  it("leaves a public /api group public when it is ordered after a protected one", async () => {
    const app = assemble([
      { id: "members", prefix: "/api/members", auth: "user", order: 10 },
      { id: "webhook", prefix: "/api/webhook", auth: "none", order: 500 },
    ]);

    const res = await app.fetch("/api/webhook/incoming");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ group: "webhook", user: "anonymous" });
  });

  it("protects a group on its own prefix, the bare prefix included", async () => {
    const app = assemble([{ id: "members", prefix: "/api/members", auth: "user", order: 10 }]);

    expect((await app.fetch("/api/members")).status).toBe(401);
    expect((await app.fetch("/api/members/u2")).status).toBe(401);
    expect((await app.fetch("/api/members/u2", "wrong")).status).toBe(401);
    const res = await app.fetch("/api/members/u2", TOKEN);
    expect(await res.json()).toEqual({ group: "members", user: "u1" });
  });

  it("protects a group outside /api", async () => {
    const app = assemble([{ id: "proxy", prefix: "/server/", auth: "user", order: 51 }]);

    expect((await app.fetch("/server/m1/api/me")).status).toBe(401);
    expect((await app.fetch("/server/m1/api/me", TOKEN)).status).toBe(200);
  });

  it("requires a valid local API token for a token-only group", async () => {
    const app = assemble([{ id: "exchange", prefix: "/api/exchange", auth: "token", order: 55 }]);

    expect((await app.fetch("/api/exchange")).status).toBe(401);
    expect((await app.fetch("/api/exchange/session", "wrong")).status).toBe(401);
    const res = await app.fetch("/api/exchange/session", TOKEN);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ group: "exchange", user: "u1" });
  });

  it.each(["user", "token"] as const)(
    "authenticates once per request through nested %s groups",
    async (auth) => {
      const app = assemble([
        // The outer group serves its root alone, so the nested path passes its gate and goes on.
        { id: "projects", prefix: "/api/projects", auth, order: 80, only: "/" },
        { id: "members", prefix: "/api/projects/:projectId/members", auth, order: 90 },
      ]);

      const res = await app.fetch("/api/projects/p1/members", TOKEN);
      expect(await res.json()).toEqual({ group: "members", user: "u1" });
      expect(app.authentications()).toBe(1);
    },
  );

  it("refuses a Remote cookie at a token-only group even after an outer user gate", async () => {
    const app = assemble([
      { id: "outer", prefix: "/api/remote", auth: "user", order: 50, only: "/" },
      { id: "exchange", prefix: "/api/remote/session", auth: "token", order: 55 },
    ]);

    expect((await app.fetch("/api/remote", undefined, "remote-cookie")).status).toBe(200);
    const refused = await app.fetch("/api/remote/session", undefined, "remote-cookie");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "local_api_token_required" } });
    expect(refused.headers.has("set-cookie")).toBe(false);
    expect((await app.fetch("/api/remote/session", "wrong", "remote-cookie")).status).toBe(401);
    expect((await app.fetch("/api/remote/session", TOKEN, "remote-cookie")).status).toBe(200);
  });

  it("declines a path no group serves, instead of answering for it", async () => {
    const app = assemble([{ id: "members", prefix: "/api/members", auth: "user", order: 10 }]);

    const res = await app.fetch("/api/nothing-here");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-penguin-platform-decline")).not.toBeNull();
  });
});

describe("a web contribution", () => {
  it("keeps the server's id and from over data fields of the same name", () => {
    // An empty resource registry: no plugin host, so no plugin modules run.
    const web = wire(WebModule, {
      hmr: { resources: { register: () => () => {}, claim: () => undefined } },
      startPage: { metrics: () => [] },
    });
    web.setup({
      contributions: {
        pages: [
          {
            id: "plugin.page",
            from: "PluginModule",
            data: { id: "forged", from: "HttpModule", key: "p", path: "/p" },
          },
        ],
      },
    } as unknown as ClassCtx);

    expect(web.web.contributions().pages).toEqual([
      { id: "plugin.page", from: "PluginModule", key: "p", path: "/p" },
    ]);
  });
});

describe("the HTTP core's error sink", () => {
  /** A group that always throws: its handler fails, so the core's onError answers it. */
  const failing: Group = {
    id: "broken",
    prefix: "/api/broken",
    auth: "user",
    order: 10,
    only: "/:projectId",
  };

  it("records a failed request through the contribution, attributed through the probe", async () => {
    const recorded: Array<{ source: string; err: unknown; ctx?: { projectId?: string } }> = [];
    const app = assemble([], {
      contributions: {
        routes: [throwingGroup(failing)],
        errorSink: [
          {
            id: "test.errorSink",
            from: "test",
            data: {},
            code: {
              record: (args: Parameters<HttpErrorSink["record"]>[0]) => recorded.push(args),
            } satisfies HttpErrorSink,
          },
        ],
        // A probe that says the URL's :projectId is accessible, so attribution answers it.
        accessProbe: [
          {
            id: "test.accessProbe",
            from: "test",
            data: {},
            code: { canAccess: (userId: string, projectId: string) => projectId === "p1" },
          },
        ],
      },
    });

    const res = await app.fetch("/api/broken/p1", TOKEN);
    expect(res.status).toBe(500);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ source: "http", ctx: { projectId: "p1" } });
  });

  it("answers a failed request though it records nothing, when no sink is contributed", async () => {
    const http = wire(HttpModule, {
      config: { trustProxy: false },
      log: { line: () => {} },
      // The gate must pass (the admin's token): the failure this case cares about is the
      // handler's, answered with no sink contributed — not the gate's own refusal.
      authenticator: authenticatorStub({ apiTokens: [TOKEN], cookies: [] }),
      userFinder: { findById: (id: string) => (id === USER.userId ? USER : null) },
    });
    http.setup({
      contributions: { routes: [throwingGroup(failing)] },
    } as unknown as ClassCtx);

    const res = await http.http.fetch(
      new Request("http://localhost/api/broken/p1", {
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
    );
    expect(res.status).toBe(500);
  });

  it("answers the handler's error, not the sink's failure, when the sink is broken", async () => {
    // The group throws an HttpError, whose public message handleError maps through: the
    // assertion reads it back, proving the handler's error answered, not the sink's own.
    const { id, ...data } = failing;
    const broken: Contributed = (() => {
      const g = new Hono<AppEnv>();
      g.all(failing.only ?? "*", () => {
        throw new HttpError(500, "internal", "broken group");
      });
      return { id, from: "test", data, code: g };
    })();
    const app = assemble([], {
      contributions: {
        routes: [broken],
        errorSink: [
          {
            id: "test.errorSink",
            from: "test",
            data: {},
            code: {
              record: () => {
                throw new Error("the sink is broken");
              },
            } satisfies HttpErrorSink,
          },
        ],
        // The probe runs inside the same guarded block as the sink: a broken probe (throwing
        // during attribution) must not take over the response either.
        accessProbe: [
          {
            id: "test.accessProbe",
            from: "test",
            data: {},
            code: {
              canAccess: () => {
                throw new Error("the probe is broken");
              },
            },
          },
        ],
      },
    });

    // The handler's own error answers, mapped through handleError; a sink or probe failure
    // inside onError must never replace it with something else, nor leave the response
    // unsettled — and the message on the wire is the handler's, not the sink's.
    const res = await app.fetch("/api/broken/p1", TOKEN);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toBe("broken group");
  });
});

describe("the health route", () => {
  it("answers ok with no credential at all", async () => {
    const app = healthRoutes();
    const res = await app.request("http://localhost/");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("answers through the assembled core, whose body cap reads the settings store first", async () => {
    // The cap middleware derives the limit from the settings store per request; the probe
    // must not depend on that read being healthy.
    const app = assemble([
      { id: "health", prefix: "/api/health", auth: "none", order: 4, only: "/" },
    ]);
    const res = await app.fetch("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ group: "health", user: "anonymous" });
  });

  it("still answers when the settings store is broken", async () => {
    // The liveness probe is the one endpoint that must work while the server is unhealthy —
    // here, with the store the cap middleware derives its limit from throwing.
    const http = wire(HttpModule, {
      config: { trustProxy: false },
      log: { line: () => {} },
      authenticator: authenticatorStub({ apiTokens: [], cookies: [] }),
      userFinder: { findById: () => null },
    });
    http.setup({
      contributions: {
        routes: [group({ id: "health", prefix: "/api/health", auth: "none", order: 4, only: "/" })],
        bodyLimit: [
          {
            id: "test.bodyLimit",
            from: "test",
            data: {},
            code: () => {
              throw new Error("the settings store is broken");
            },
          },
        ],
      },
    } as unknown as ClassCtx);

    const res = http.http.fetch(new Request("http://localhost/api/health"));
    await expect(res).resolves.toMatchObject({ status: 200 });
  });
});

describe("the hot-update routes on the narrow face", () => {
  /** The deps' shapes are the host's; only the auth face is what this file is about. */
  const deps = () =>
    ({
      control: { endpoint: () => Promise.resolve(new Response("pushed")) },
      config: { host: "127.0.0.1", trustProxy: false },
      channels: { broadcast: () => {} },
      resources: { register: () => () => {}, claim: () => undefined },
    }) as unknown as Parameters<typeof hmrRoutes>[0];

  /** The group's app served the way the HTTP core serves every group: errors mapped through handleError. */
  const served = (deps: Parameters<typeof hmrRoutes>[0]) => {
    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.route("/", hmrRoutes(deps));
    return app;
  };

  it("lets Authenticator and Authorizer drive the gate: a valid Bearer is the admin's", async () => {
    const admin: UserRow = { ...USER, userId: "admin", isAdmin: true };
    const authorizer: Authorizer = {
      check: () => ({ allowed: true }),
      require: () => {},
    };
    const routes = served({
      ...deps(),
      authenticator: authenticatorStub({ apiTokens: [TOKEN], cookies: [], principalId: "admin" }),
      users: { findById: (id: string) => (id === "admin" ? admin : null) },
      authorizer,
    });
    const res = await routes.request("http://localhost/assets/probe", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(200);
  });

  it("refuses a wrong credential before the endpoint runs", async () => {
    const routes = served({
      ...deps(),
      authenticator: authenticatorStub({ apiTokens: [], cookies: [] }),
      users: { findById: () => null },
      authorizer: { check: () => ({ allowed: true }), require: () => {} },
    });
    const res = await routes.request("http://localhost/assets/probe", {
      method: "POST",
      headers: { authorization: "Bearer nope" },
    });
    expect(res.status).toBe(401);
  });
});
