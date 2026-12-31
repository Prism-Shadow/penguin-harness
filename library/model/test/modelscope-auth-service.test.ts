/**
 * ModelScope key authorization, as the service speaks it: the harness starts a flow at the
 * Penguin bridge, polls it, and writes the delivered token to the ModelScope group; later it
 * refreshes that token.
 *
 * - The flow: the bridge's own authorize URL is passed through (never one a tab must not open),
 *   the delivered token is written, a failed write keeps the token for a retry without polling
 *   again, every terminal status maps onto the flow's own states and ends the
 *   polling, an unreachable bridge or a rejected start is an upstream failure, the bridge's
 *   rate limit surfaces with its Retry-After on start and backs a poll off, cancelling reaches
 *   the bridge and applies nothing, a flow is hidden from another Project or user and forgotten
 *   once expired, and a delivery is validated rather than trusted.
 * - Refresh: a token about to expire is refreshed silently, dropped if the stored refresh token
 *   changed meanwhile, kept usable when a proactive refresh fails, and re-authorization is asked
 *   for when an expired token cannot be refreshed or after three failures (a changed refresh
 *   token resets the count).
 *
 * The routes that drive this service (the owner gate, the group-key write, the refresh-token
 * repo) mount the full server app and stay with the server suite. No test here reaches the
 * network: the bridge is the suite's fetch fake, handed to the service.
 */
import { describe, expect, it, vi } from "vitest";
import { ModelScopeAuthService, modelscopeAccessToken } from "../src/modelscope-auth-service.js";
import type { ModelScopeAuthFlowStatusResponse } from "../src/platform-auth-flow.js";
import { fakeFetch, jsonResponse } from "./fixtures/fetch.js";

/** The production bridge address, path prefix included: the prefix must survive into every call. */
const BRIDGE = "https://go.penguin.ooo/modelscope";

function started(expiresInMs = 60_000): Response {
  return jsonResponse(
    {
      authorizeUrl: `${BRIDGE}/oauth/authorize?code=abc`,
      expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    },
    201,
  );
}

function pathOf(input: string | URL | Request): string {
  return new URL(typeof input === "string" || input instanceof URL ? input : input.url).pathname;
}

/** What the bridge answers once the user has finished ModelScope's own consent screen. */
const delivery = {
  status: "completed",
  token: {
    accessToken: "ms-token-0001",
    refreshToken: "ms-refresh-0001",
    tokenType: "Bearer",
    scope: "openid profile api-inference",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  },
  userinfo: { sub: "42", name: "ModelScope User" },
  api: {
    baseUrl: "https://api-inference.modelscope.cn/v1",
    defaultModel: "Qwen/Qwen3.8-Flash-Next",
    clientType: "openai-chat",
  },
};

const owner = { projectId: "p1", userId: "u1" };

describe("ModelScope key authorization service", () => {
  it("carries the bridge's own authorize URL through and writes the delivered token", async () => {
    const applied: { projectId: string; token: string }[] = [];
    let polls = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async (projectId, credential) => {
        applied.push({ projectId, token: credential.accessToken });
        return 1;
      },
      fetchImpl: fakeFetch(async ({ url: input, init }) => {
        if (pathOf(input) === "/modelscope/oauth/start") {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          expect(body.client).toEqual({ id: "penguin-harness" });
          // The bridge rejects anything that is not base64url decoding to 16+ bytes.
          expect(String(body.code)).toMatch(/^[A-Za-z0-9_-]{43}$/);
          expect(String(body.deviceSecret)).toMatch(/^[A-Za-z0-9_-]{43}$/);
          return started();
        }
        expect(init?.redirect).toBe("manual");
        polls += 1;
        return polls === 1 ? jsonResponse({ status: "pending" }) : jsonResponse(delivery);
      }).fetch,
    });

    const flow = await service.start(owner);
    // The bridge builds this URL itself — it knows the redirect URI and its own public prefix —
    // so the harness passes it through untouched.
    expect(flow.authorizeUrl).toBe(`${BRIDGE}/oauth/authorize?code=abc`);
    expect(JSON.stringify(flow)).not.toContain("deviceSecret");

    expect(await service.status({ ...owner, flowId: flow.flowId })).toEqual({ status: "pending" });
    expect(await service.status({ ...owner, flowId: flow.flowId })).toEqual({
      status: "completed",
      applied: 1,
      changed: true,
    });
    expect(applied).toEqual([{ projectId: "p1", token: "ms-token-0001" }]);
    expect(polls).toBe(2);
  });

  it("keeps the token on the flow after a failed write and retries it without polling again", async () => {
    let applies = 0;
    let polls = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => {
        applies += 1;
        if (applies === 1) throw new Error("disk busy");
        return 1;
      },
      fetchImpl: fakeFetch(async ({ url: input }) => {
        if (pathOf(input).endsWith("/start")) return started();
        polls += 1;
        return jsonResponse(delivery);
      }).fetch,
    });
    const flow = await service.start(owner);
    expect(await service.status({ ...owner, flowId: flow.flowId })).toMatchObject({
      status: "apply_failed",
      error: "apply_failed",
    });
    // The bridge clears its own copy on delivery, so this retry is the only way the token can
    // still reach the group.
    expect(await service.retryApply({ ...owner, flowId: flow.flowId })).toMatchObject({
      status: "completed",
      applied: 1,
      changed: true,
    });
    expect(polls).toBe(1);
    expect(applies).toBe(2);
  });

  it("maps every terminal status the bridge can report onto the flow's own states", async () => {
    // `delivered` is the one that matters most: it means somebody else already collected this
    // token, so the flow must end rather than keep polling for a token that is gone.
    const cases: Array<[string, ModelScopeAuthFlowStatusResponse]> = [
      ["expired", { status: "error", error: "expired" }],
      ["locked", { status: "error", error: "locked" }],
      ["delivered", { status: "error", error: "already_delivered" }],
      ["cancelled", { status: "cancelled" }],
      // A status this build has never heard of is an upstream change, not a reason to keep a
      // flow alive.
      ["something-else", { status: "error", error: "upstream_failed" }],
    ];
    for (const [reported, expected] of cases) {
      const service = new ModelScopeAuthService({
        bridgeUrl: BRIDGE,
        applyCredential: async () => 1,
        fetchImpl: fakeFetch(async ({ url: input }) =>
          pathOf(input).endsWith("/start") ? started() : jsonResponse({ status: reported }),
        ).fetch,
      });
      const flow = await service.start(owner);
      const result = await service.status({ ...owner, flowId: flow.flowId });
      expect(result, reported).toEqual(expected);
      // Nothing was applied, and a cancelled flow is what a second poll sees.
      expect(await service.status({ ...owner, flowId: flow.flowId }), reported).toEqual(expected);
    }
  });

  it("stops polling once the bridge reports a terminal status", async () => {
    let polls = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async ({ url: input }) => {
        if (pathOf(input).endsWith("/start")) return started();
        polls += 1;
        return jsonResponse({ status: "expired" });
      }).fetch,
    });
    const flow = await service.start(owner);
    await service.status({ ...owner, flowId: flow.flowId });
    await service.status({ ...owner, flowId: flow.flowId });
    expect(polls).toBe(1);
  });

  it("reports an unreachable bridge and a rejected start as upstream failures", async () => {
    const unreachable = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () => {
        throw new Error("ECONNREFUSED");
      }).fetch,
    });
    await expect(unreachable.start(owner)).rejects.toMatchObject({
      status: 502,
      code: "modelscope_unreachable",
    });

    const refused = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () => jsonResponse({ error: "flow_conflict" }, 409)).fetch,
    });
    await expect(refused.start(owner)).rejects.toMatchObject({
      status: 502,
      code: "modelscope_start_failed",
    });
  });

  it("refuses an authorize URL that is not an address a browser tab may be sent to", async () => {
    for (const authorizeUrl of ["javascript:alert(1)", "https://user:pw@token.penguin.ooo/x", ""]) {
      const service = new ModelScopeAuthService({
        bridgeUrl: BRIDGE,
        applyCredential: async () => 1,
        fetchImpl: fakeFetch(async () =>
          jsonResponse(
            {
              authorizeUrl,
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            },
            201,
          ),
        ).fetch,
      });
      await expect(service.start(owner)).rejects.toMatchObject({
        status: 502,
        code: "modelscope_start_failed",
      });
    }
  });

  it("surfaces the bridge's rate limit on start with its own Retry-After", async () => {
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () =>
        jsonResponse({ error: "rate_limited", retryAfterSeconds: 12 }, 429),
      ).fetch,
    });
    await expect(service.start(owner)).rejects.toMatchObject({
      status: 429,
      code: "modelscope_rate_limited",
      retryAfterSeconds: 12,
    });
  });

  it("keeps a rate-limited poll pending and retries it after the bridge's backoff", async () => {
    let now = 1_000;
    let polls = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async ({ url: input }) => {
        if (pathOf(input).endsWith("/start")) {
          return jsonResponse(
            {
              authorizeUrl: `${BRIDGE}/oauth/authorize?code=abc`,
              expiresAt: new Date(now + 60_000).toISOString(),
            },
            201,
          );
        }
        polls += 1;
        return polls === 1
          ? jsonResponse({ error: "rate_limited", retryAfterSeconds: 2 }, 429)
          : jsonResponse(delivery);
      }).fetch,
    });
    const flow = await service.start(owner);
    expect(await service.status({ ...owner, flowId: flow.flowId })).toEqual({ status: "pending" });
    now += 1_999;
    expect(await service.status({ ...owner, flowId: flow.flowId })).toEqual({ status: "pending" });
    expect(polls).toBe(1);
    now += 1;
    expect(await service.status({ ...owner, flowId: flow.flowId })).toMatchObject({
      status: "completed",
      applied: 1,
    });
    expect(polls).toBe(2);
  });

  it("silently refreshes a stored token that is about to expire", async () => {
    let now = 1_000;
    const applied: string[] = [];
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken: "old-refresh",
        accessTokenExpiresAt: new Date(now + 10_000).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
      }),
      applyCredential: async (_projectId, credential) => {
        applied.push(credential.accessToken);
        expect(credential.refreshToken).toBe("new-refresh");
        return 3;
      },
      fetchImpl: fakeFetch(async ({ url: input, init }) => {
        expect(pathOf(input)).toBe("/modelscope/oauth/refresh");
        expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: "old-refresh" });
        return jsonResponse({
          token: {
            accessToken: "new-access",
            refreshToken: "new-refresh",
            expiresAt: new Date(now + 3_600_000).toISOString(),
          },
        });
      }).fetch,
    });
    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: true },
    );
    expect(applied).toEqual(["new-access"]);
  });

  it("drops a refreshed token when the stored refresh token changed before apply", async () => {
    let now = 1_000;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken: "old-refresh",
        accessTokenExpiresAt: new Date(now + 10_000).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
      }),
      applyCredential: async (_projectId, credential, options) => {
        expect(credential.accessToken).toBe("new-access");
        expect(options).toEqual({ expectedRefreshToken: "old-refresh" });
        return 0;
      },
      fetchImpl: fakeFetch(async () =>
        jsonResponse({
          token: {
            accessToken: "new-access",
            refreshToken: "new-refresh",
            expiresAt: new Date(now + 3_600_000).toISOString(),
          },
        }),
      ).fetch,
    });
    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: false },
    );
  });

  it("keeps a nearly expired token usable when a proactive refresh fails", async () => {
    let now = 1_000;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken: "old-refresh",
        accessTokenExpiresAt: new Date(now + 10_000).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
      }),
      applyCredential: async () => {
        throw new Error("must not apply");
      },
      fetchImpl: fakeFetch(async () => jsonResponse({ error: "bridge_down" }, 502)).fetch,
    });
    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: false },
    );
  });

  it("asks for re-authorization when an expired token cannot be refreshed", async () => {
    let now = 1_000;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken: "old-refresh",
        accessTokenExpiresAt: new Date(now - 1).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
      }),
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () => jsonResponse({ error: "invalid_grant" }, 401)).fetch,
    });
    await expect(
      service.ensureFresh({ projectId: "p1", provider: "modelscope" }),
    ).rejects.toMatchObject({ status: 409, code: "modelscope_refresh_failed" });
  });

  it("prompts for re-authorization after three proactive refresh failures", async () => {
    let now = 1_000;
    let attempts = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken: "old-refresh",
        accessTokenExpiresAt: new Date(241_000).toISOString(),
        updatedAt: new Date(0).toISOString(),
      }),
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () => {
        attempts += 1;
        return jsonResponse({ error: "bridge_down" }, 502);
      }).fetch,
    });

    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: false },
    );
    now += 30_000;
    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: false },
    );
    now += 60_000;
    await expect(
      service.ensureFresh({ projectId: "p1", provider: "modelscope" }),
    ).rejects.toMatchObject({ status: 409, code: "modelscope_refresh_failed" });
    await expect(
      service.ensureFresh({ projectId: "p1", provider: "modelscope" }),
    ).rejects.toMatchObject({ status: 409, code: "modelscope_refresh_failed" });
    expect(attempts).toBe(3);
  });

  it("forgets an old failure ceiling after the stored refresh token changes", async () => {
    let now = 1_000;
    let refreshToken = "old-refresh";
    let attempts = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      readStoredCredential: () => ({
        provider: "modelscope",
        refreshToken,
        accessTokenExpiresAt: new Date(now + 10_000).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
      }),
      applyCredential: async () => 3,
      fetchImpl: fakeFetch(async () => {
        attempts += 1;
        if (refreshToken === "old-refresh") return jsonResponse({ error: "bridge_down" }, 502);
        return jsonResponse({
          token: {
            accessToken: "reauthorized-access",
            refreshToken,
            expiresAt: new Date(now + 3_600_000).toISOString(),
          },
        });
      }).fetch,
    });

    await service.ensureFresh({ projectId: "p1", provider: "modelscope" });
    now += 30_000;
    await service.ensureFresh({ projectId: "p1", provider: "modelscope" });
    now += 60_000;
    await expect(
      service.ensureFresh({ projectId: "p1", provider: "modelscope" }),
    ).rejects.toMatchObject({ status: 409, code: "modelscope_refresh_failed" });

    refreshToken = "reauthorized-refresh";
    await expect(service.ensureFresh({ projectId: "p1", provider: "modelscope" })).resolves.toEqual(
      { changed: true },
    );
    expect(attempts).toBe(4);
  });

  it("cancels at the bridge as well as locally, and never applies the token", async () => {
    let cancelled = 0;
    let applied = 0;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      applyCredential: async () => {
        applied += 1;
        return 1;
      },
      fetchImpl: fakeFetch(async ({ url: input }) => {
        if (pathOf(input).endsWith("/start")) return started();
        if (pathOf(input).endsWith("/cancel")) {
          cancelled += 1;
          return jsonResponse({ ok: true });
        }
        return jsonResponse(delivery);
      }).fetch,
    });
    const flow = await service.start(owner);
    service.cancel({ ...owner, flowId: flow.flowId });
    // The local state is what the next status call reads; the bridge call is best effort.
    expect(await service.status({ ...owner, flowId: flow.flowId })).toEqual({
      status: "cancelled",
    });
    expect(applied).toBe(0);
    await vi.waitFor(() => expect(cancelled).toBe(1));
  });

  it("hides a flow from another Project or user, and forgets an expired one", async () => {
    let now = 1_000;
    const service = new ModelScopeAuthService({
      bridgeUrl: BRIDGE,
      clock: { now: () => new Date(now) },
      applyCredential: async () => 1,
      fetchImpl: fakeFetch(async () => started(600_000)).fetch,
    });
    const flow = await service.start(owner);
    const gone = { status: 404, code: "modelscope_auth_flow_not_found" };
    await expect(
      service.status({ ...owner, flowId: flow.flowId, userId: "u2" }),
    ).rejects.toMatchObject(gone);
    await expect(
      service.status({ ...owner, flowId: flow.flowId, projectId: "p2" }),
    ).rejects.toMatchObject(gone);
    await expect(service.status({ ...owner, flowId: "nope" })).rejects.toMatchObject(gone);
    now += 10 * 60 * 1000 + 1;
    await expect(service.status({ ...owner, flowId: flow.flowId })).rejects.toMatchObject(gone);
  });

  it("validates the delivery rather than trusting it", () => {
    expect(modelscopeAccessToken(delivery)).toBe("ms-token-0001");
    expect(() => modelscopeAccessToken({ ...delivery, status: "pending" })).toThrow(
      "another status",
    );
    expect(() => modelscopeAccessToken({ status: "completed", token: {} })).toThrow(
      "invalid access token",
    );
    expect(() =>
      modelscopeAccessToken({ status: "completed", token: { accessToken: 42 } }),
    ).toThrow("invalid access token");
  });
});
