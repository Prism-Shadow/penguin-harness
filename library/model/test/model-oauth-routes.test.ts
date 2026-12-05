/**
 * The provider key-minting routes (src/model-oauth-routes.ts) as plain factories: the routes
 * are mounted behind a stub of the auth middleware where they need one, and the OAuth
 * mechanism is a fake that satisfies its interface.
 *
 * - The redirect receiver answers a person: a bad link or a refused deposit is a failure
 *   page, a deposit is a receipt page, and a HEAD never spends the flow's single deposit.
 * - The owner-only routes check the owner before anything: a malformed flow id is the same
 *   404 as an unknown one, a code the grammar refuses is a 400, and a redemption or a
 *   redeeming poll runs the credentials follow-up exactly once.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { modelOAuthCallbackRoutes, modelOAuthRoutes } from "../src/model-oauth-routes.js";
import type { ModelOauthRouteDeps } from "../src/model-oauth-routes.js";
import type { ModelsRouteDeps } from "../src/models-routes.js";
import type { ModelOAuth } from "../src/model.js";
import { FakeChannels, fakeSessions, RecordingAccess, USER_ID } from "./routes-helpers.js";

const PROJECT = "default_project";

/** A ModelOAuth double: deposit records, poll and complete answer the script. */
function fakeModelOAuth(): ModelOAuth & {
  calls: { method: string; args: Record<string, unknown> }[];
} {
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    start: (input: Record<string, unknown>) => {
      calls.push({ method: "start", args: input });
      return { flowId: "f1", authorizeUrl: "https://provider.example/authorize", mode: "manual" };
    },
    deposit: (input: Record<string, unknown>) => {
      calls.push({ method: "deposit", args: input });
    },
    poll: async (input: Record<string, unknown>) => {
      calls.push({ method: "poll", args: input });
      return {
        status: "done" as const,
        provider: "tokendance",
        applied: 3,
        defaultOffer: {
          model: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
          current: { provider: "deepseek", modelId: "deepseek-chat" },
        },
      };
    },
    complete: async (input: Record<string, unknown>) => {
      calls.push({ method: "complete", args: input });
      return { ok: true as const, applied: 3 };
    },
  };
}

function assemble() {
  const modelOAuth = fakeModelOAuth();
  const channels = new FakeChannels(["s1"]);
  const invalidated: string[] = [];
  const synced: string[] = [];
  const deps: ModelOauthRouteDeps = {
    config: { trustProxy: false },
    machines: { syncConfigEverywhere: async (projectId: string) => void synced.push(projectId) },
    channels,
    manager: {
      invalidateProjectRuntimes: (projectId: string) => void invalidated.push(projectId),
    },
    projectConfigService: {
      getModels: async () => ({ models: [], providers: {} }),
    } as unknown as ModelsRouteDeps["projectConfigService"],
    access: new RecordingAccess(),
    sessionsRepo: fakeSessions(["s1"]),
    modelOAuth,
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", { userId: USER_ID } as never);
    await next();
  });
  app.route("/api/projects/:projectId/model-oauth", modelOAuthRoutes(deps));
  const callback = new Hono<AppEnv>();
  callback.route("/api/projects/:projectId/model-oauth/callback", modelOAuthCallbackRoutes(deps));
  return { app, callback, modelOAuth, channels, invalidated, synced, deps };
}

describe("the model OAuth callback route", () => {
  it("answers a failure page to an incomplete link, without depositing", async () => {
    const { callback, modelOAuth } = assemble();
    const res = await callback.request(
      `/api/projects/${PROJECT}/model-oauth/callback?flow=..&code=x`,
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("Authorization failed");
    expect(modelOAuth.calls).toEqual([]);
  });

  it("deposits the code a well-formed link carries and answers a receipt page", async () => {
    const { callback, modelOAuth } = assemble();
    const res = await callback.request(
      `/api/projects/${PROJECT}/model-oauth/callback?flow=abcDEF123_-&code=one-time-code`,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Authorization received");
    expect(modelOAuth.calls).toEqual([
      {
        method: "deposit",
        args: { flowId: "abcDEF123_-", projectId: PROJECT, code: "one-time-code" },
      },
    ]);
  });

  it("refuses a HEAD, so a safe method never spends the deposit", async () => {
    const { callback, modelOAuth } = assemble();
    const res = await callback.request(
      `/api/projects/${PROJECT}/model-oauth/callback?flow=abcDEF123_-&code=one-time-code`,
      { method: "HEAD" },
    );
    expect(res.status).toBe(405);
    expect(modelOAuth.calls).toEqual([]);
  });

  it("answers the service's own refusal sentence as the failure page", async () => {
    const { callback, modelOAuth } = assemble();
    modelOAuth.deposit = () => {
      throw new HttpError(409, "code_rejected", "That authorization already completed.");
    };
    const res = await callback.request(
      `/api/projects/${PROJECT}/model-oauth/callback?flow=abcDEF123_-&code=one-time-code`,
    );
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("That authorization already completed.");
  });
});

describe("the model OAuth routes", () => {
  it("opens a flow for the owner, answering the flow handle and page", async () => {
    const { app, modelOAuth } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "tokendance" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      flowId: "f1",
      authorizeUrl: "https://provider.example/authorize",
      mode: "manual",
    });
    expect(modelOAuth.calls[0]!.args.userId).toBe(USER_ID);
    expect(modelOAuth.calls[0]!.args.projectId).toBe(PROJECT);
  });

  it("refuses a start whose mode is neither callback nor manual", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "tokendance", mode: "telepathy" }),
    });
    expect(res.status).toBe(400);
  });

  it("answers a malformed flow id as the same 404 as an unknown one, on every owner route", async () => {
    const { app, modelOAuth } = assemble();
    const code = await app.request(`/api/projects/${PROJECT}/model-oauth/not!a@flow/code`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "one-time-code" }),
    });
    expect(code.status).toBe(404);
    const poll = await app.request(`/api/projects/${PROJECT}/model-oauth/not!a@flow`);
    expect(poll.status).toBe(404);
    expect(modelOAuth.calls).toEqual([]);
  });

  it("redeems a pasted code and runs the credentials follow-up once", async () => {
    const { app, channels, invalidated, synced } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/abcDEF123_-/code`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "  one-time-code " }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, applied: 3 });
    expect(invalidated).toEqual([PROJECT]);
    expect(synced).toEqual([PROJECT]);
    expect(channels.published).toEqual([
      { sessionId: "s1", event: { type: "credentials_updated" }, stream: "server_event" },
    ]);
  });

  it("refuses a code the grammar does not take, without completing the flow", async () => {
    const { app, modelOAuth } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/abcDEF123_-/code`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "spaces are not allowed" }),
    });
    expect(res.status).toBe(400);
    expect(modelOAuth.calls).toEqual([]);
  });

  it("reports a rejection as a body, with no follow-up", async () => {
    const assembled = assemble();
    const { app, invalidated } = assembled;
    assembled.modelOAuth.complete = async () => ({ ok: false as const, error: "code_rejected" });
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/abcDEF123_-/code`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "one-time-code" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, error: "code_rejected" });
    expect(invalidated).toEqual([]);
  });

  it("answers a poll with the flow's state, and runs the follow-up on a redemption", async () => {
    const { app, channels, invalidated } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/model-oauth/abcDEF123_-`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "done",
      provider: "tokendance",
      applied: 3,
      defaultOffer: {
        model: { provider: "tokendance", modelId: "deepseek-v4.1-flash" },
        current: { provider: "deepseek", modelId: "deepseek-chat" },
      },
    });
    // The redemption follow-up ran for the poll, exactly once.
    expect(invalidated).toEqual([PROJECT]);
    expect(channels.published.length).toBe(1);
  });
});
