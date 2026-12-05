/**
 * The model & credential config routes (src/models-routes.ts) as plain factories: every case
 * mounts the group behind a stub of the auth middleware and reads the answer off the wire.
 * The deps are fakes that satisfy the ports, so no server type appears here.
 *
 * - GET serves any member the store's table; PUT is owner-only and a shape error is a 400
 *   before the store is reached, while a good save publishes credentials_updated to the
 *   Project's live session channels, invalidates its cached runtimes and syncs its machines.
 * - The group connection route takes only a built-in group or a user-group name
 *   (`400 invalid_provider` otherwise) and refuses a base URL that is not absolute http(s).
 * - The narrow default switch answers `{ defaultModel }` and syncs the machines only (no
 *   credential event: nothing about credentials changed); sync-presets, the connectivity
 *   test, the protocol probes and the vision probe each reject their own bad shapes, and a
 *   plugin binding's test request backs the connectivity test when one is handed in.
 * - A non-boolean fastMode or vision annotation, a /list without a clientType or with a
 *   non-string key are each refused before the store; the whole group is owner-gated (an
 *   access refusal answers 403 and reaches no store method), and /list answers in the
 *   store's DTO shape verbatim.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { modelsRoutes } from "../src/models-routes.js";
import type { ModelsRouteDeps } from "../src/models-routes.js";
import type { ModelRouteConfigStore } from "../src/ports.js";
import {
  behindAuth,
  FakeChannels,
  fakeSessions,
  RecordingAccess,
  testUser,
} from "./routes-helpers.js";

const PROJECT = "default_project";

/** A config store double: every method answers a typed value and records the call. */
function fakeConfigStore(overrides: Partial<ModelRouteConfigStore> = {}) {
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
    getGroupBalanceKey: async (...args) => {
      calls.push({ method: "getGroupBalanceKey", args });
      return overrides.getGroupBalanceKey ? overrides.getGroupBalanceKey(...args) : "stored-key";
    },
  };
  return { store, calls };
}

/** One route group behind the auth stub, with spies for every side effect. */
function assemble(
  overrides: Partial<ModelsRouteDeps> = {},
  configAnswers: Partial<{ [K in keyof ModelRouteConfigStore]: unknown }> = {},
) {
  const config = fakeConfigStore(configAnswers);
  const channels = new FakeChannels(["s1", "s2"]);
  const invalidated: string[] = [];
  const synced: string[] = [];
  const deps: ModelsRouteDeps = {
    machines: { syncConfigEverywhere: async (projectId: string) => void synced.push(projectId) },
    channels,
    manager: { invalidateProjectRuntimes: (projectId: string) => void invalidated.push(projectId) },
    projectConfigService: config.store,
    access: new RecordingAccess(),
    sessionsRepo: fakeSessions(["s1", "s2"]),
    ...overrides,
  };
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", testUser("u-test"));
    await next();
  });
  app.route("/api/projects/:projectId/models", modelsRoutes(deps));
  return { app, deps, config, channels, invalidated, synced };
}

const jsonRequest = (path: string, method: string, body?: unknown) =>
  new Request(`http://x${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("the models routes", () => {
  it("serves the table to a member, reading the store once", async () => {
    const { app, config } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ models: [], providers: {} });
    expect(config.calls).toEqual([{ method: "getModels", args: [PROJECT] }]);
  });

  it("refuses a whole-table PUT whose models is not an array, before the store", async () => {
    const { app, config, invalidated } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ models: "nope" }),
    });
    expect(res.status).toBe(400);
    expect(config.calls).toEqual([]);
    expect(invalidated).toEqual([]);
  });

  it("on a good PUT: saves, invalidates runtimes, publishes to the Project's channels, syncs machines", async () => {
    const { app, config, channels, invalidated, synced } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ models: [{ provider: "openai", modelId: "gpt-x" }] }),
    });
    expect(res.status).toBe(200);
    expect(config.calls[0]).toEqual({
      method: "updateModels",
      args: [PROJECT, { models: [{ provider: "openai", modelId: "gpt-x" }] }],
    });
    expect(invalidated).toEqual([PROJECT]);
    expect(synced).toEqual([PROJECT]);
    // The credentials_updated event reaches every existing channel, on the server_event stream.
    expect(channels.published).toEqual([
      { sessionId: "s1", event: { type: "credentials_updated" }, stream: "server_event" },
      { sessionId: "s2", event: { type: "credentials_updated" }, stream: "server_event" },
    ]);
  });

  it("takes only a built-in group or a user-group name on the group route", async () => {
    const { app, config } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/providers/Not%20A%20Group`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("invalid_provider");
    expect(config.calls).toEqual([]);
  });

  it("refuses a group base URL that is not absolute http(s)", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/providers/openai`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "ftp://nope" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toContain("absolute http(s) URL");
  });

  it("answers the narrow default switch with the pair and syncs machines only", async () => {
    const { app, config, channels, invalidated, synced } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/default`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "deepseek", modelId: "deepseek-chat" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      defaultModel: { provider: "deepseek", modelId: "deepseek-chat" },
    });
    expect(config.calls[0]).toEqual({
      method: "setDefaultModelRef",
      args: [PROJECT, { provider: "deepseek", modelId: "deepseek-chat" }],
    });
    expect(synced).toEqual([PROJECT]);
    // No credential changed: no runtime invalidation and no channel event.
    expect(invalidated).toEqual([]);
    expect(channels.published).toEqual([]);
  });

  it("refuses a balance read without a provider", async () => {
    const { app } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/balance`);
    expect(res.status).toBe(400);
  });

  it("refuses a preset sync whose mode is neither add nor restore", async () => {
    const { app, config } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/sync-presets`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "explode" }),
    });
    expect(res.status).toBe(400);
    expect(config.calls).toEqual([]);
  });

  it("sends the connectivity test's draft to the store, with the plugin binding's request", async () => {
    const testRequests: unknown[] = [];
    const { app, config } = assemble({
      toolModelBindings: {
        testRequest: (model: unknown) => {
          testRequests.push(model);
          return { messages: [], config: {}, idleTimeoutMs: 1 };
        },
      },
    });
    const res = await app.request(`/api/projects/${PROJECT}/models/test`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "openai", modelId: "whisper-1", apiKey: "sk-x" }),
    });
    expect(res.status).toBe(200);
    expect(config.calls[0]).toEqual({
      method: "testModel",
      args: [
        PROJECT,
        { provider: "openai", modelId: "whisper-1", apiKey: "sk-x" },
        expect.any(Function),
      ],
    });
    // The store's third argument is the binding-backed request builder; the draft reaches it.
    const buildTestRequest = config.calls[0]!.args[2] as (m: unknown) => unknown;
    const request = buildTestRequest({ provider: "openai", modelId: "whisper-1" });
    expect(request).toEqual({ messages: [], config: {}, idleTimeoutMs: 1 });
    expect(testRequests).toEqual([{ provider: "openai", modelId: "whisper-1" }]);
  });

  it("refuses a /detect or /list base URL that is not absolute http(s)", async () => {
    const { app, config } = assemble();
    const detect = await app.request(`/api/projects/${PROJECT}/models/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "localhost:8080" }),
    });
    expect(detect.status).toBe(400);
    const list = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "/relative", clientType: "openai-chat" }),
    });
    expect(list.status).toBe(400);
    expect(config.calls).toEqual([]);
  });

  it("probes the protocol and lists the endpoint when the base URL is absolute", async () => {
    const { app, config } = assemble();
    const detect = await app.request(`/api/projects/${PROJECT}/models/detect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "https://api.example.com/v1" }),
    });
    expect(detect.status).toBe(200);
    const list = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "https://api.example.com/v1", clientType: "openai-chat" }),
    });
    expect(list.status).toBe(200);
    expect(config.calls.map((c) => c.method)).toEqual(["detectProtocol", "listEndpointModels"]);
  });

  it("runs the vision probe with the paired reference", async () => {
    const { app, config } = assemble();
    const res = await app.request(`/api/projects/${PROJECT}/models/detect-vision`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider: "openai",
        modelId: "gpt-4o",
        baseUrl: null,
        clientType: "openai-responses",
      }),
    });
    expect(res.status).toBe(200);
    expect(config.calls[0]).toEqual({
      method: "detectVision",
      args: [
        PROJECT,
        {
          provider: "openai",
          modelId: "gpt-4o",
          baseUrl: null,
          clientType: "openai-responses",
        },
      ],
    });
  });

  it("refuses a non-boolean fastMode or vision annotation before the store", async () => {
    const { app, config } = assemble();
    const fast = await app.request(`/api/projects/${PROJECT}/models`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ models: [{ provider: "custom", modelId: "m-1", fastMode: "yes" }] }),
    });
    expect(fast.status).toBe(400);
    const vision = await app.request(`/api/projects/${PROJECT}/models`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ models: [{ provider: "custom", modelId: "m-1", vision: "no" }] }),
    });
    expect(vision.status).toBe(400);
    expect(config.calls).toEqual([]);
  });

  it("refuses a /list without a clientType, or with a non-string key, before anything is fetched", async () => {
    const { app, config } = assemble();
    const noType = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ baseUrl: "https://gw.example/v1" }),
    });
    expect(noType.status).toBe(400);
    const badKey = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: "https://gw.example/v1",
        clientType: "openai-chat",
        apiKey: 42,
      }),
    });
    expect(badKey.status).toBe(400);
    expect(config.calls).toEqual([]);
  });

  it("answers /list in the store's DTO shape verbatim", async () => {
    const { app, config } = assemble(
      {},
      { listEndpointModels: { ok: true, models: ["m-1", "m-2"] } },
    );
    const res = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: "https://gw.example/v1",
        clientType: "openai-chat",
        apiKey: "sk-route-1",
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, models: ["m-1", "m-2"] });
    expect(config.calls).toEqual([
      {
        method: "listEndpointModels",
        args: [
          { baseUrl: "https://gw.example/v1", clientType: "openai-chat", apiKey: "sk-route-1" },
        ],
      },
    ]);
  });

  it("is owner-gated: an access refusal answers 403 and reaches no store method", async () => {
    const { app, config, channels, invalidated } = assemble({
      access: new RecordingAccess((kind) =>
        kind === "owner"
          ? new HttpError(403, "not_owner", "Only the owner may change models.")
          : null,
      ),
    });
    const res = await app.request(`/api/projects/${PROJECT}/models`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ models: [{ provider: "custom", modelId: "m-1" }] }),
    });
    expect(res.status).toBe(403);
    expect(config.calls).toEqual([]);
    expect(channels.published).toEqual([]);
    expect(invalidated).toEqual([]);
  });

  it("POST /models/list is owner-gated: an access refusal answers 403 and never calls listEndpointModels", async () => {
    const { app, config } = assemble({
      access: new RecordingAccess((kind) =>
        kind === "owner"
          ? new HttpError(403, "not_owner", "Only the owner may list endpoint models.")
          : null,
      ),
    });
    const res = await app.request(`/api/projects/${PROJECT}/models/list`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        baseUrl: "https://gw.example/v1",
        clientType: "openai-chat",
      }),
    });
    expect(res.status).toBe(403);
    expect(config.calls).toEqual([]);
  });
});
