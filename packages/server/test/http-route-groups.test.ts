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
import { wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Contributed } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Authenticator, Authorizer } from "@prismshadow/penguin-library-auth";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import { HttpModule, type HttpErrorSink } from "../src/http/app.js";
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

function throwingGroup(
  { only, ...g }: Group,
  makeError: () => Error = () => new Error("broken group"),
): Contributed {
  const app = new Hono<AppEnv>();
  app.all(only ?? "*", () => {
    throw makeError();
  });
  const { id, ...data } = g;
  return { id, from: "test", data, code: app };
}

function assemble(
  groups: Group[],
  extra: {
    contributions?: ClassCtx["contributions"];
    authenticator?: Authenticator;
    settings?: { getAttachmentLimitsMb(): { attachmentMaxMb: number; attachmentTotalMb: number } };
  } = {},
): {
  fetch(path: string, token?: string, cookie?: string): Promise<Response>;
  authentications(): number;
} {
  let authentications = 0;
  const http = wire(HttpModule, {
    config: { trustProxy: false },
    log: { line: () => {} },
    authenticator:
      extra.authenticator ??
      authenticatorStub({ apiTokens: [TOKEN], cookies: ["remote-cookie"] }, () => {
        authentications += 1;
      }),
    users: { findById: (id: string) => (id === USER.userId ? USER : null) } as never,
    settings: extra.settings ?? {
      getAttachmentLimitsMb: () => ({
        attachmentMaxMb: DEFAULT_ATTACHMENT_MAX_MB,
        attachmentTotalMb: DEFAULT_ATTACHMENT_TOTAL_MB,
      }),
    },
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
  const failing: Group = {
    id: "broken",
    prefix: "/api/broken",
    auth: "user",
    order: 10,
    only: "/:projectId",
  };

  it("attributes concurrent multi-project failures to each owner without cross-request leakage", async () => {
    const USER_B: UserRow = { ...USER, userId: "u2" };
    const TOKEN_B = "token-b";
    const recorded: Array<{ source: string; err: unknown; ctx?: { projectId?: string } }> = [];
    const { id, ...data } = failing;
    const g = new Hono<AppEnv>();
    g.all("/:projectId", async (c) => {
      const pid = c.req.param("projectId");
      await new Promise((r) => setTimeout(r, pid === "p1" ? 15 : 5));
      throw new Error(`boom:${pid}:${c.var.user.userId}`);
    });
    const app = assemble([], {
      authenticator: authenticatorStub({
        apiTokens: [],
        cookies: [],
        tokenUsers: { [TOKEN]: USER, [TOKEN_B]: USER_B },
      }),
      contributions: {
        routes: [{ id, from: "test", data, code: g }],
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
        accessProbe: [
          {
            id: "test.accessProbe",
            from: "test",
            data: {},
            code: {
              canAccess: (userId: string, projectId: string) =>
                (userId === "u1" && projectId === "p1") || (userId === "u2" && projectId === "p2"),
            },
          },
        ],
      },
    });

    const [resA, resB, resDenied] = await Promise.all([
      app.fetch("/api/broken/p1", TOKEN),
      app.fetch("/api/broken/p2", TOKEN_B),
      app.fetch("/api/broken/p2", TOKEN),
    ]);
    expect([resA.status, resB.status, resDenied.status]).toEqual([500, 500, 500]);
    expect(recorded).toHaveLength(3);
    const byMsg = (msg: string) =>
      recorded.filter((r) => r.err instanceof Error && r.err.message === msg);
    expect(byMsg("boom:p1:u1").map((r) => r.ctx)).toEqual([{ projectId: "p1" }]);
    expect(byMsg("boom:p2:u2").map((r) => r.ctx)).toEqual([{ projectId: "p2" }]);
    expect(byMsg("boom:p2:u1").map((r) => r.ctx)).toEqual([undefined]);
  });

  it("answers a failed request without a sink and preserves the handler's error if sink or probe throws", async () => {
    const noSink = assemble([], {
      contributions: { routes: [throwingGroup(failing)], errorSink: [], accessProbe: [] },
    });
    expect((await noSink.fetch("/api/broken/p1", TOKEN)).status).toBe(500);

    const brokenSink = assemble([], {
      contributions: {
        routes: [throwingGroup(failing, () => new HttpError(500, "internal", "broken group"))],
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
    const res = await brokenSink.fetch("/api/broken/p1", TOKEN);
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: { message: string } }).error.message).toBe(
      "broken group",
    );
  });
});

describe("the health route", () => {
  it("answers ok anonymously through the assembled core even when the settings store throws", async () => {
    const app = assemble([], {
      settings: {
        getAttachmentLimitsMb: () => {
          throw new Error("the settings store is broken");
        },
      },
      contributions: {
        routes: [
          {
            id: "HealthRoutes.routes",
            from: "test",
            data: { prefix: "/api/health", auth: "none", order: 4 },
            code: healthRoutes(),
          },
        ],
      },
    });
    const res = await app.fetch("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("the hot-update routes on Authenticator and Authorizer", () => {
  it("allows a valid admin Bearer and rejects a wrong Bearer with 401", async () => {
    const admin: UserRow = { ...USER, userId: "admin", isAdmin: true };
    const authorizer: Authorizer = { check: () => ({ allowed: true }), require: () => {} };
    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.route(
      "/",
      hmrRoutes({
        control: { endpoint: () => Promise.resolve(new Response("pushed")) },
        config: { host: "127.0.0.1", trustProxy: false },
        channels: { broadcast: () => {} },
        resources: { register: () => () => {}, claim: () => undefined },
        authenticator: authenticatorStub({
          apiTokens: [],
          cookies: [],
          tokenUsers: { [TOKEN]: admin },
        }),
        authorizer,
      } as unknown as Parameters<typeof hmrRoutes>[0]),
    );
    const ok = await app.request("http://localhost/assets/probe", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(ok.status).toBe(200);
    const denied = await app.request("http://localhost/assets/probe", {
      method: "POST",
      headers: { authorization: "Bearer nope" },
    });
    expect(denied.status).toBe(401);
  });
});
