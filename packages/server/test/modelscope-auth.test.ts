/**
 * ModelScope key authorization, through the routes: the harness starts a flow at the Penguin
 * bridge, polls it, and writes the delivered token to the ModelScope group.
 *
 * - The routes: only the owner starts; the token lands once, as the group's key, which the
 *   group's preset rows use, and no account state is exposed; in a group where no model uses
 *   it yet (every one keyed on its own), it still lands and the flow completes with a count of
 *   0; Disconnect (clearing the group key) ends the authorization, its refresh token
 *   included, so nothing brings the key back; an unknown or foreign flow has its own
 *   not-found code.
 * - A request: a model on the group key refreshes a token about to expire, and the refreshed
 *   token lands on the group and goes out with that very request; a model with a key of its
 *   own sends it and asks for no refresh. Given a model on another address than the group's,
 *   stored there or only drafted for a test, the token is not sent to it, nor refreshed for it.
 *
 * No test reaches the network: the bridge is the suite's fetch fake, standing in for the global
 * fetch. The service's own flow (the start, the status mapping, the backoffs, the refresh
 * policy) is the model domain package's suite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presetModelEntries } from "../src/model-catalog/index.js";
import type {
  ModelScopeAuthFlowStatusResponse,
  ModelScopeAuthStartResponse,
  ModelsResponse,
  ProjectCreateResponse,
} from "../src/api/types.js";
import { jsonResponse, stubFetch } from "./fixtures/fetch.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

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

describe("ModelScope key authorization routes", () => {
  let t: TestApp;
  let ownerClient: ReturnType<typeof apiClient>;
  let memberClient: ReturnType<typeof apiClient>;
  let projectId: string;
  let pollCount: number;

  beforeEach(async () => {
    t = await createTestApp();
    const ownerUser = await provisionUser(t.app, "modelscope_api_owner");
    ownerClient = apiClient(t.app, ownerUser.cookie);
    const memberUser = await provisionUser(t.app, "modelscope_api_member");
    memberClient = apiClient(t.app, memberUser.cookie);
    projectId = (
      (await (
        await ownerClient.post("/api/projects", {
          projectId: "modelscope_api_owner-project",
          name: "ModelScope Project",
        })
      ).json()) as ProjectCreateResponse
    ).project.projectId;
    expect(
      (
        await ownerClient.post(`/api/projects/${projectId}/members`, {
          userId: "modelscope_api_member",
        })
      ).status,
    ).toBe(201);

    pollCount = 0;
    stubFetch(({ url, init }) => {
      const path = pathOf(url);
      // Every call carries the bridge's path prefix; a lost prefix is a 404 at the bridge.
      if (path === "/modelscope/oauth/start") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.client).toEqual({ id: "penguin-harness" });
        return started();
      }
      if (path === "/modelscope/oauth/poll") {
        pollCount += 1;
        return pollCount === 1 ? jsonResponse({ status: "pending" }) : jsonResponse(delivery);
      }
      throw new Error(`Unexpected bridge request: ${path}`);
    });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await t.cleanup();
  });

  it("writes the delivered token as the group's key, which the preset rows use, and exposes no account state", async () => {
    const base = `/api/projects/${projectId}/modelscope-auth`;
    const before = (await (
      await ownerClient.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const preset = before.models.filter((model) => model.provider === "modelscope");
    // The group's rows are the catalog's ModelScope presets.
    expect(preset).not.toEqual([]);
    expect(preset.map((model) => model.modelId).sort()).toEqual(
      presetModelEntries()
        .filter((entry) => entry.provider === "modelscope")
        .map((entry) => entry.model_id)
        .sort(),
    );
    expect(preset.every((model) => model.effective.clientType === "openai-responses")).toBe(true);
    expect(before.providers.modelscope?.apiKeyMasked).toBeUndefined();

    expect((await memberClient.post(`${base}/start`, {})).status).toBe(403);

    const startResponse = await ownerClient.post(`${base}/start`, {});
    expect(startResponse.status).toBe(201);
    const flow = (await startResponse.json()) as ModelScopeAuthStartResponse;
    expect(flow.authorizeUrl).toBe(`${BRIDGE}/oauth/authorize?code=abc`);
    expect(JSON.stringify(flow)).not.toContain("deviceSecret");

    const pending = (await (
      await ownerClient.get(`${base}/${flow.flowId}/status`)
    ).json()) as ModelScopeAuthFlowStatusResponse;
    expect(pending).toEqual({ status: "pending" });

    const done = (await (
      await ownerClient.get(`${base}/${flow.flowId}/status`)
    ).json()) as ModelScopeAuthFlowStatusResponse;
    expect(done).toEqual({ status: "completed", applied: 3 });
    expect(JSON.stringify(done)).not.toContain("ms-token");

    const after = (await (
      await ownerClient.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const authorized = after.models.filter((model) => model.provider === "modelscope");
    expect(authorized).toHaveLength(3);
    // The token is reported masked, never in the clear, and every preset row uses it.
    expect(after.providers.modelscope?.apiKeyMasked).toBeTruthy();
    expect(
      authorized.every(
        (model) =>
          model.effective.apiKeySource === "provider" &&
          model.effective.apiKeyMasked === after.providers.modelscope?.apiKeyMasked,
      ),
    ).toBe(true);

    // Stored once, as the group's key; no row holds a copy.
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect((raw.providers as Record<string, Record<string, unknown>>).modelscope?.api_key).toBe(
      "ms-token-0001",
    );
    const stored = raw.models as Record<string, unknown>[];
    expect(
      stored.filter((model) => model.provider === "modelscope" && model.api_key !== undefined),
    ).toEqual([]);
    const tokenRow = t.deps.db
      .prepare(
        `SELECT refresh_token, access_token_expires_at
         FROM model_provider_auth_tokens
         WHERE project_id = ? AND provider = ?`,
      )
      .get(projectId, "modelscope") as
      { refresh_token: string; access_token_expires_at: string } | undefined;
    expect(tokenRow).toMatchObject({ refresh_token: "ms-refresh-0001" });
    expect(Date.parse(tokenRow?.access_token_expires_at ?? "")).toBeGreaterThan(Date.now());
  });

  it("in a group where every model has its own key, the token still lands as the group key and the flow completes with 0", async () => {
    const base = `/api/projects/${projectId}/modelscope-auth`;
    const models = `/api/projects/${projectId}/models`;
    const own = presetModelEntries()
      .filter((entry) => entry.provider === "modelscope")
      .map((entry, i) => ({
        provider: "modelscope",
        modelId: entry.model_id,
        apiKey: `ms-own-key-000${i}`,
      }));
    expect((await ownerClient.put(models, { models: own })).status).toBe(200);

    const flow = (await (
      await ownerClient.post(`${base}/start`, {})
    ).json()) as ModelScopeAuthStartResponse;
    await ownerClient.get(`${base}/${flow.flowId}/status`);
    const done = (await (
      await ownerClient.get(`${base}/${flow.flowId}/status`)
    ).json()) as ModelScopeAuthFlowStatusResponse;
    expect(done).toEqual({ status: "completed", applied: 0 });

    const after = (await (await ownerClient.get(models)).json()) as ModelsResponse;
    expect(after.providers.modelscope?.apiKeyMasked).toBeTruthy();
    // Every model keeps the key it was given.
    expect(
      after.models
        .filter((model) => model.provider === "modelscope")
        .map((model) => model.effective.apiKeySource),
    ).toEqual(own.map(() => "model"));
  });

  it("a model on the group key sends the token refreshed into the group; a model with its own key sends that and asks for no refresh", async () => {
    const [following, owning] = presetModelEntries()
      .filter((entry) => entry.provider === "modelscope")
      .map((entry) => entry.model_id);
    const models = `/api/projects/${projectId}/models`;
    await ownerClient.put(models, {
      models: [
        { provider: "modelscope", modelId: following },
        { provider: "modelscope", modelId: owning, apiKey: "ms-own-row-key-0002" },
      ],
    });
    await ownerClient.put(`${models}/providers/modelscope`, { apiKey: "ms-old-access-0001" });
    // Authorized a while ago: the group's token expires within the refresh window.
    t.deps.db
      .prepare(
        `INSERT INTO model_provider_auth_tokens
           (project_id, provider, refresh_token, access_token_expires_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        projectId,
        "modelscope",
        "ms-refresh-0001",
        new Date(Date.now() + 60_000).toISOString(),
        new Date().toISOString(),
      );
    const network = stubFetch(({ url }) =>
      pathOf(url).endsWith("/oauth/refresh")
        ? jsonResponse({
            token: {
              accessToken: "ms-new-access-0003",
              refreshToken: "ms-refresh-0004",
              expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
            },
          })
        : jsonResponse({ error: { message: "Incorrect API key provided." } }, 401),
    );
    const refreshes = () => network.calls.filter((c) => pathOf(c.url).endsWith("/oauth/refresh"));
    const sentKeys = () =>
      network.calls
        .filter((c) => !pathOf(c.url).endsWith("/oauth/refresh"))
        .map((c) => c.headers.get("authorization"));

    await ownerClient.post(`${models}/test`, { provider: "modelscope", modelId: owning! });
    expect(refreshes()).toEqual([]);
    expect(new Set(sentKeys())).toEqual(new Set(["Bearer ms-own-row-key-0002"]));

    network.calls.length = 0;
    await ownerClient.post(`${models}/test`, { provider: "modelscope", modelId: following! });
    expect(refreshes()).toHaveLength(1);
    expect(new Set(sentKeys())).toEqual(new Set(["Bearer ms-new-access-0003"]));
    const raw = await t.deps.projectConfigService.readRaw(projectId);
    expect((raw.providers as Record<string, Record<string, unknown>>).modelscope?.api_key).toBe(
      "ms-new-access-0003",
    );
  });

  it("the group's token does not follow a model to an address of its own, stored or drafted", async () => {
    const [stored, drafted] = presetModelEntries()
      .filter((entry) => entry.provider === "modelscope")
      .map((entry) => entry.model_id);
    const models = `/api/projects/${projectId}/models`;
    // vLLM's client calls any address without a key, so the request goes out and shows its key.
    const elsewhere = {
      baseUrl: "https://gpu.corp.example/v1",
      clientType: "openai-chat-vllm-adapter",
    };
    await ownerClient.put(models, {
      models: [
        { provider: "modelscope", modelId: stored, ...elsewhere },
        { provider: "modelscope", modelId: drafted },
      ],
    });
    await ownerClient.put(`${models}/providers/modelscope`, { apiKey: "ms-group-token-0005" });
    const network = stubFetch(() => jsonResponse({ error: { message: "no" } }, 401));
    await ownerClient.post(`${models}/test`, { provider: "modelscope", modelId: stored! });
    await ownerClient.post(`${models}/test`, {
      provider: "modelscope",
      modelId: drafted!,
      ...elsewhere,
    });
    expect(new Set(network.calls.map((c) => new URL(c.url).host))).toEqual(
      new Set(["gpu.corp.example"]),
    );
    for (const call of network.calls) {
      expect(JSON.stringify([...call.headers])).not.toContain("ms-group-token-0005");
    }
  });

  it("a ModelScope group key typed by hand replaces the authorization: its refresh token goes with the old key", async () => {
    const tokens = () =>
      t.deps.db
        .prepare("SELECT refresh_token FROM model_provider_auth_tokens WHERE project_id = ?")
        .all(projectId);
    const insertToken = () =>
      t.deps.db
        .prepare(
          `INSERT INTO model_provider_auth_tokens
             (project_id, provider, refresh_token, access_token_expires_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(projectId, "modelscope", "ms-refresh-0005", null, new Date().toISOString());
    const group = `/api/projects/${projectId}/models/providers/modelscope`;
    insertToken();
    // The group's endpoint is not its key: the authorization stands.
    await ownerClient.put(group, { baseUrl: "https://ms-proxy.example/v1" });
    expect(tokens()).toHaveLength(1);
    await ownerClient.put(group, { apiKey: "ms-typed-key-0006" });
    expect(tokens()).toEqual([]);
    insertToken();
    await ownerClient.put(`/api/projects/${projectId}/models`, {
      providers: { modelscope: { clearApiKey: true } },
      models: [],
    });
    expect(tokens()).toEqual([]);
  });

  it("Disconnect ends the authorization: the group key and its refresh token both go, and a later request neither refreshes nor brings the key back", async () => {
    const base = `/api/projects/${projectId}/modelscope-auth`;
    const flow = (await (
      await ownerClient.post(`${base}/start`, {})
    ).json()) as ModelScopeAuthStartResponse;
    await ownerClient.get(`${base}/${flow.flowId}/status`);
    const done = (await (
      await ownerClient.get(`${base}/${flow.flowId}/status`)
    ).json()) as ModelScopeAuthFlowStatusResponse;
    expect(done.status).toBe("completed");
    const tokens = () =>
      t.deps.db
        .prepare("SELECT refresh_token FROM model_provider_auth_tokens WHERE project_id = ?")
        .all(projectId);
    expect(tokens()).toHaveLength(1);

    const res = await ownerClient.put(`/api/projects/${projectId}/models/providers/modelscope`, {
      clearApiKey: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelsResponse;
    expect(body.providers.modelscope?.apiKeyMasked).toBeUndefined();
    const rows = body.models.filter((model) => model.provider === "modelscope");
    expect(rows.every((model) => model.effective.apiKeySource === "none")).toBe(true);
    expect(tokens()).toEqual([]);

    const probe = (await (
      await ownerClient.post(`/api/projects/${projectId}/models/test`, {
        provider: "modelscope",
        modelId: rows[0]!.modelId,
      })
    ).json()) as { ok: boolean; message?: string };
    expect(probe.ok).toBe(false);
    expect(probe.message).toMatch(/has no API key/);
    expect(await t.deps.projectConfigService.getGroupApiKey(projectId, "modelscope")).toBe(
      undefined,
    );
  });

  it("answers an unknown or foreign flow with its own not-found code", async () => {
    const base = `/api/projects/${projectId}/modelscope-auth`;
    const missing = await ownerClient.get(`${base}/not-a-flow/status`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: { code: "modelscope_auth_flow_not_found" },
    });
    // A path-invalid id never reaches the service but reports the same way, so the dialog has
    // one condition to branch on.
    const invalid = await ownerClient.get(`${base}/has%2Fslash/status`);
    expect(invalid.status).toBe(404);
    expect(await invalid.json()).toMatchObject({
      error: { code: "modelscope_auth_flow_not_found" },
    });
  });
});
