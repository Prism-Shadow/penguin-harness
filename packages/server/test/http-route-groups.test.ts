/**
 * What a route group's `auth` flag means, wherever the group lands (http/app.ts), and what a
 * web contribution's data may not overwrite (http/routes/contributions.ts). Both modules are
 * wired by hand: the point is the assembly, not the tree around it.
 *
 * - Given a token-only group, missing or wrong Bearer credentials are refused.
 * - Given nested protected groups, one valid Bearer authenticates the request once.
 * - Given a Remote cookie already authenticated by an outer user group, a nested token-only
 *   group still requires the actual Bearer credential.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { sinkLog } from "@prismshadow/penguin-library-log";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Contributed } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import type { Authenticator } from "@prismshadow/penguin-library-auth";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import { HttpModule, type HttpErrorSink } from "../src/http/app.js";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { WebModule } from "../src/http/routes/contributions.js";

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

function authenticatorStub(
  asks: { apiTokens: string[]; cookies: string[]; tokenUsers?: Record<string, UserRow> },
  onBearer?: () => void,
): Authenticator {
  return {
    verifyRequest: (creds) => {
      if (creds.bearer !== undefined && creds.bearer !== null) {
        onBearer?.();
        const user =
          asks.tokenUsers?.[creds.bearer] ?? (asks.apiTokens.includes(creds.bearer) ? USER : null);
        return user !== null
          ? {
              user,
              context: { principalId: user.userId, isAdmin: user.isAdmin, amr: ["token"] },
              via: "token",
            }
          : null;
      }
      if (creds.apiTokenOnly) return null;
      const hit = creds.cookies?.some((c) => asks.cookies.includes(c.token));
      return hit
        ? {
            user: USER,
            context: { principalId: USER.userId, isAdmin: false, amr: ["remote"] },
            via: "remote",
          }
        : null;
    },
    authenticate: () => Promise.reject(new Error("unused")),
    logout: () => {},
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

function assemble(
  groups: Group[],
  extra: { contributions?: ClassCtx["contributions"]; authenticator?: Authenticator } = {},
): {
  fetch(path: string, token?: string, cookie?: string, init?: RequestInit): Promise<Response>;
  fetchAs(userId: string, path: string): Promise<Response>;
  authentications(): number;
} {
  let authentications = 0;
  const http = wire(HttpModule, {
    config: { trustProxy: false },
    log: sinkLog(() => {}),
    authenticator:
      extra.authenticator ??
      authenticatorStub({ apiTokens: [TOKEN], cookies: ["remote-cookie"] }, () => {
        authentications += 1;
      }),
    users: { findById: (id: string) => (id === USER.userId ? USER : null) },
  });
  http.setup({
    contributions: {
      routes: groups.map(group),
      errorSink: [{ id: "test.errorSink", from: "test", data: {}, code: { record: () => {} } }],
      accessProbe: [{ id: "test.accessProbe", from: "test", data: {}, code: {} }],
      ...extra.contributions,
    },
  } as unknown as ClassCtx);
  return {
    fetch: (path, token, cookie, init) =>
      http.http.fetch(
        new Request(`http://localhost${path}`, {
          ...init,
          headers: {
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
            ...(cookie === undefined ? {} : { cookie: `penguin_session=${cookie}` }),
            ...(init?.headers as Record<string, string> | undefined),
          },
        }),
      ),
    fetchAs: (userId, path) => http.http.fetchAs(userId, new Request(`http://localhost${path}`)),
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

  it("populates Amr, array authContext.amr, and legacy runtime sessionVia on HTTP and fetchAs", async () => {
    const inspect = new Hono<AppEnv>();
    inspect.get("/", (c) =>
      c.json({
        amrValues: c.var.amr?.values ?? null,
        isToken: c.var.amr?.isToken ?? null,
        isHuman: c.var.amr?.isHuman ?? null,
        ctxAmr: c.var.authContext?.amr ?? null,
        ctxAmrIsArray: Array.isArray(c.var.authContext?.amr),
        ctxFrozen: Object.isFrozen(c.var.authContext),
        ctxAmrFrozen: Object.isFrozen(c.var.authContext?.amr),
        sessionVia: (c.var as { sessionVia?: string }).sessionVia ?? null,
      }),
    );
    const app = assemble([], {
      contributions: {
        routes: [
          {
            id: "inspect",
            from: "test",
            data: { prefix: "/api/inspect", auth: "user", order: 10 },
            code: inspect,
          },
        ],
      },
    });

    const tokenRes = await app.fetch("/api/inspect", TOKEN);
    expect(tokenRes.status).toBe(200);
    expect(await tokenRes.json()).toEqual({
      amrValues: ["token"],
      isToken: true,
      isHuman: false,
      ctxAmr: ["token"],
      ctxAmrIsArray: true,
      ctxFrozen: true,
      ctxAmrFrozen: true,
      sessionVia: "token",
    });

    const remoteRes = await app.fetch("/api/inspect", undefined, "remote-cookie");
    expect(remoteRes.status).toBe(200);
    expect(await remoteRes.json()).toEqual({
      amrValues: ["remote"],
      isToken: false,
      isHuman: true,
      ctxAmr: ["remote"],
      ctxAmrIsArray: true,
      ctxFrozen: true,
      ctxAmrFrozen: true,
      sessionVia: "remote",
    });

    const socketRes = await app.fetchAs(USER.userId, "/api/inspect");
    expect(socketRes.status).toBe(200);
    expect(await socketRes.json()).toEqual({
      amrValues: ["human"],
      isToken: false,
      isHuman: true,
      ctxAmr: ["human"],
      ctxAmrIsArray: true,
      ctxFrozen: true,
      ctxAmrFrozen: true,
      sessionVia: "password",
    });
  });

  it("rejects empty, invalid, or via-mismatched verifier output before renewing cookies or reaching handlers", async () => {
    for (const bad of [
      { amr: [] as string[], via: "password" as const },
      { amr: ["remote", "setup"], via: "remote" as const },
      { amr: ["token"], via: "password" as const },
    ]) {
      let handlerCalled = false;
      const g = new Hono<AppEnv>();
      g.get("/", (c) => {
        handlerCalled = true;
        return c.json({ ok: true });
      });
      const app = assemble([], {
        authenticator: {
          verifyRequest: () => ({
            user: USER,
            context: { principalId: USER.userId, isAdmin: false, amr: bad.amr },
            via: bad.via,
            renewed: { cookie: { name: "penguin_session", token: "tok" }, ttlMs: 60_000 },
          }),
          authenticate: () => Promise.reject(new Error("unused")),
          logout: () => {},
        },
        contributions: {
          routes: [
            {
              id: "strict",
              from: "test",
              data: { prefix: "/api/strict", auth: "user", order: 10 },
              code: g,
            },
          ],
        },
      });
      const res = await app.fetch("/api/strict", undefined, "remote-cookie");
      expect(res.status).toBe(401);
      expect(res.headers.has("set-cookie")).toBe(false);
      expect(handlerCalled).toBe(false);
    }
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

describe("the HTTP core's error sink and access probe slots", () => {
  const brokenRoute = (
    fn: (c: {
      req: { param(k: string): string };
      var: { user: UserRow };
    }) => Promise<never> | never,
  ): Contributed => {
    const g = new Hono<AppEnv>();
    g.all("/:projectId", (c) => fn(c));
    return {
      id: "broken",
      from: "test",
      data: { prefix: "/api/broken", auth: "user", order: 10 },
      code: g,
    };
  };
  const slot = <T>(id: string, code: T): Contributed[] => [{ id, from: "test", data: {}, code }];

  it("attributes concurrent multi-project failures without cross-request leakage", async () => {
    const USER_B: UserRow = { ...USER, userId: "u2" };
    const recorded: Array<{ source: string; err: unknown; ctx?: { projectId?: string } }> = [];
    const app = assemble([], {
      authenticator: authenticatorStub({
        apiTokens: [],
        cookies: [],
        tokenUsers: { [TOKEN]: USER, "token-b": USER_B },
      }),
      contributions: {
        routes: [
          brokenRoute(async (c) => {
            const pid = c.req.param("projectId");
            await new Promise((r) => setTimeout(r, pid === "p1" ? 15 : 5));
            throw new Error(`boom:${pid}:${c.var.user.userId}`);
          }),
        ],
        errorSink: slot<HttpErrorSink>("s", { record: (args) => recorded.push(args) }),
        accessProbe: slot("p", {
          canAccess: (u: string, p: string) =>
            (u === "u1" && p === "p1") || (u === "u2" && p === "p2"),
        }),
      },
    });

    const res = await Promise.all([
      app.fetch("/api/broken/p1", TOKEN),
      app.fetch("/api/broken/p2", "token-b"),
      app.fetch("/api/broken/p2", TOKEN),
    ]);
    expect(res.map((r) => r.status)).toEqual([500, 500, 500]);
    const ctxFor = (msg: string) =>
      recorded.filter((r) => r.err instanceof Error && r.err.message === msg).map((r) => r.ctx);
    expect(ctxFor("boom:p1:u1")).toEqual([{ projectId: "p1" }]);
    expect(ctxFor("boom:p2:u2")).toEqual([{ projectId: "p2" }]);
    expect(ctxFor("boom:p2:u1")).toEqual([undefined]);
  });

  it("answers cleanly with no sink and preserves the handler error if sink or probe throws", async () => {
    const route = brokenRoute(() => {
      throw new HttpError(500, "internal", "broken group");
    });
    const noSink = assemble([], {
      contributions: { routes: [route], errorSink: [], accessProbe: [] },
    });
    expect((await noSink.fetch("/api/broken/p1", TOKEN)).status).toBe(500);

    const broken = assemble([], {
      contributions: {
        routes: [route],
        errorSink: slot<HttpErrorSink>("s", {
          record: () => {
            throw new Error("sink boom");
          },
        }),
        accessProbe: slot("p", {
          canAccess: () => {
            throw new Error("probe boom");
          },
        }),
      },
    });
    const res = await broken.fetch("/api/broken/p1", TOKEN);
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      "broken group",
    );
  });
});

describe("the HTTP core's body limit slot", () => {
  it("falls back to the default cap with no contribution and enforces a contributed cap", async () => {
    const fallback = assemble([{ id: "echo", prefix: "/api/echo", auth: "none", order: 10 }]);
    const ok = await fallback.fetch("/api/echo", undefined, undefined, {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(ok.status).toBe(200);

    const capped = assemble([{ id: "echo", prefix: "/api/echo", auth: "none", order: 10 }], {
      contributions: {
        bodyLimit: [{ id: "test.bodyLimit", from: "test", data: {}, code: () => 16 }],
      },
    });
    const rejected = await capped.fetch("/api/echo", undefined, undefined, {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify({ message: "this payload exceeds sixteen bytes" }),
    });
    expect(rejected.status).toBe(413);
    expect(await rejected.json()).toMatchObject({ error: { code: "payload_too_large" } });
  });
});
