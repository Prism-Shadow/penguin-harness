/**
 * The Agent API's management surface: the API tab's routes
 * (`/api/projects/:projectId/agents/:agentId/api`), the Agent list's mark, the deletion
 * cascades, and the admin's switch.
 *
 * Scenarios:
 * - Given a stored concurrency limit, only a positive integer from the owner changes it; invalid
 *   or member writes change no fields, and unrelated edits preserve it.
 * - Given an owner, model/thinking/workspace choices round-trip, survive partial updates and
 *   clear to defaults — the thinking level to the Agent's own, written out, never to "unset";
 *   invalid values and non-owner writes change none of the stored settings. A level the API's
 *   model does not list is stored as the level it runs as there.
 * - Given a Project member, the settings read back (off, keyed, allow-all, no keys for an Agent
 *   never configured); changing them — the switch, keyless access, the approval mode, a key —
 *   is the owner's alone, and a PUT with one invalid field changes nothing.
 * - Given a created key, its secret is in the create response only: the listing shows its
 *   prefix, name, creator and when it was last used — stamped by a run that authenticated
 *   with it — and never the secret; a name outside 1-64 characters is refused, and deleting a
 *   key the Agent does not have is 404.
 * - Given the Agent list, only the Agent whose switch is on carries the API mark, and a newly
 *   created Agent carries none.
 * - Given an exposed Agent deleted and created again under the same id, it starts off with no
 *   keys, and the old key opens nothing.
 * - Given a Project with keys whose owner is deleted, the deletion goes through.
 * - Given the admin, the Agent API switch reads on by default and round-trips through
 *   GET/PUT /api/admin/settings; a non-admin cannot change it.
 * - Given the admin's switch off, a Project owner who cannot read the admin settings learns it
 *   from the API tab's settings, on a read and on a write alike.
 * - Given the local API token as a Bearer: it reads an Agent's settings and keys, but turning
 *   the API on, creating a key, deleting one and Try it are each 403 `human_required` and change
 *   nothing, run nothing and create no Session; the owner's sign-in then does each of them.
 * - Given that Bearer on the admin settings: it changes every setting but `agentApiEnabled`; a
 *   body carrying that is 403 `human_required` alone, and none of its other fields is written.
 * - Given a Penguin Remote session exchanged from that token: it is the person's sign-in, and
 *   turns an Agent's API on and the admin switch off.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AgentApiKeyCreateResponse,
  AgentApiResponse,
  AgentConfigResponse,
  AgentsResponse,
  ServerSettingsResponse,
} from "../src/api/types.js";
import {
  adminBearerToken,
  apiClient,
  createTestApp,
  loginAdmin,
  provisionUser,
  remoteSessionCookie,
  tokenClient,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";

type Client = ReturnType<typeof apiClient>;

describe("Agent API settings", () => {
  let t: TestApp;
  let admin: Client;
  let owner: Client;
  let member: Client;
  let projectId: string;
  const tab = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/api`;
  const read = async (client: Client, agentId: string) =>
    ((await (await client.get(tab(agentId))).json()) as AgentApiResponse).api;

  beforeAll(async () => {
    t = await createTestApp();
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    owner = apiClient(t.app, (await provisionUser(t.app, "api_owner")).cookie);
    member = apiClient(t.app, (await provisionUser(t.app, "api_member")).cookie);
    projectId = "api_owner-default_project";
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "api_member" })).status,
    ).toBe(201);
    for (const agentId of ["keyed_agent", "quiet_agent"]) {
      expect((await owner.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
    }
  });
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
  });

  it("a member reads the settings, only the owner changes them (enabled, open, approval mode)", async () => {
    expect(await read(member, "default_agent")).toEqual({
      enabled: false,
      open: false,
      approvalMode: "allow-all",
      model: null,
      thinkingLevel: null,
      workspace: null,
      maxConcurrentRuns: 4,
      keys: [],
    });
    for (const res of [
      await member.put(tab("default_agent"), { enabled: true }),
      await member.post(`${tab("default_agent")}/keys`, { name: "mine" }),
    ]) {
      expect(res.status).toBe(403);
    }
    const put = await owner.put(tab("default_agent"), {
      enabled: true,
      open: true,
      approvalMode: "read-only",
    });
    expect(put.status).toBe(200);
    expect(((await put.json()) as AgentApiResponse).api).toMatchObject({
      enabled: true,
      open: true,
      approvalMode: "read-only",
    });
    // One invalid field and nothing is written.
    const bad = await owner.put(tab("default_agent"), {
      enabled: false,
      approvalMode: "sometimes",
    });
    expect(bad.status).toBe(400);
    expect(await read(member, "default_agent")).toMatchObject({
      enabled: true,
      open: true,
      approvalMode: "read-only",
    });
    // Omitted fields keep their value.
    await owner.put(tab("default_agent"), { open: false });
    expect(await read(owner, "default_agent")).toMatchObject({ enabled: true, open: false });
    // Someone outside the Project learns nothing.
    const stranger = apiClient(t.app, (await provisionUser(t.app, "api_stranger")).cookie);
    expect((await stranger.get(tab("default_agent"))).status).toBe(404);
    // An Agent that does not exist has no settings to read.
    expect((await owner.get(tab("ghost_agent"))).status).toBe(404);
  });

  it("owner session defaults round-trip and clear; invalid or unauthorized patches change nothing", async () => {
    const path = tab("quiet_agent");
    const model = { provider: "custom", modelId: "api-test-model" };
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          models: [
            { ...model, apiKey: "test-key", baseUrl: "http://localhost:1", contextWindow: 32000 },
          ],
        })
      ).status,
    ).toBe(200);
    const workspace = await import("node:fs/promises").then((fs) => fs.realpath(t.root));
    const defaults = { model, thinkingLevel: "high", workspace };
    expect((await owner.put(path, defaults)).status).toBe(200);
    expect(await read(member, "quiet_agent")).toMatchObject(defaults);
    expect((await member.put(path, { thinkingLevel: "low" })).status).toBe(403);
    for (const patch of [
      { model: "invalid" },
      { model: [] },
      { model: { provider: "custom" } },
      { model: { provider: "custom", modelId: "missing-model" } },
      { thinkingLevel: "sometimes" },
      { workspace: 123 },
      { workspace: "" },
      { workspace: `${t.root}/missing-directory` },
    ]) {
      expect((await owner.put(path, { enabled: true, ...patch })).status).toBe(400);
      expect(await read(owner, "quiet_agent")).toMatchObject({ enabled: false, ...defaults });
    }
    await owner.put(path, { approvalMode: "read-only" });
    expect(await read(owner, "quiet_agent")).toMatchObject(defaults);
    // A level is never cleared to "unset": null writes out the level a run starts from, the
    // Agent's own (this Project has no default model to convert it on).
    await owner.put(path, { model: null, thinkingLevel: null, workspace: null });
    const agentLevel = (
      (await (
        await owner.get(`/api/projects/${projectId}/agents/quiet_agent/config`)
      ).json()) as AgentConfigResponse
    ).config.model?.thinkingLevel;
    expect(agentLevel).toBeDefined();
    expect(await read(member, "quiet_agent")).toMatchObject({
      approvalMode: "read-only",
      model: null,
      thinkingLevel: agentLevel,
      workspace: null,
    });
  });

  // The level stored is the one API runs send: a level the API's model does not list is stored
  // as the level it runs as, on a write that names it and on one that changes the model.
  it("stores the thinking level as it applies on the API's model", async () => {
    expect(
      (await owner.post(`/api/projects/${projectId}/agents`, { agentId: "level_agent" })).status,
    ).toBe(201);
    const path = tab("level_agent");
    const custom = { provider: "custom", modelId: "api-test-model" };
    const deepseek = { provider: "deepseek", modelId: "deepseek-v4-pro" };
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          models: [
            {
              ...custom,
              apiKey: "test-key",
              baseUrl: "http://localhost:1",
              contextWindow: 32000,
            },
            deepseek,
          ],
        })
      ).status,
    ).toBe(200);
    await owner.put(path, { model: custom, thinkingLevel: "medium" });
    expect(await read(owner, "level_agent")).toMatchObject({ thinkingLevel: "medium" });
    // DeepSeek V4 Pro lists none / low / high / max: medium runs as high there.
    await owner.put(path, { model: deepseek });
    expect(await read(owner, "level_agent")).toMatchObject({
      model: deepseek,
      thinkingLevel: "high",
    });
    await owner.put(path, { thinkingLevel: "medium" });
    expect(await read(owner, "level_agent")).toMatchObject({ thinkingLevel: "high" });
  });

  it("saves the owner's concurrency limit without changing other fields, and refuses invalid or member writes", async () => {
    const path = tab("concurrency_agent");
    expect(
      (await owner.post(`/api/projects/${projectId}/agents`, { agentId: "concurrency_agent" }))
        .status,
    ).toBe(201);
    expect((await owner.put(path, { maxConcurrentRuns: 12 })).status).toBe(200);
    expect(await read(member, "concurrency_agent")).toMatchObject({
      maxConcurrentRuns: 12,
      approvalMode: "allow-all",
    });
    await owner.put(path, { open: false });
    for (const value of [0, -1, 1.5, "2", null, Number.MAX_SAFE_INTEGER + 1]) {
      expect((await owner.put(path, { enabled: true, maxConcurrentRuns: value })).status).toBe(400);
      expect(await read(owner, "concurrency_agent")).toMatchObject({
        enabled: false,
        maxConcurrentRuns: 12,
      });
    }
    expect((await member.put(path, { maxConcurrentRuns: 1 })).status).toBe(403);
    expect(await read(owner, "concurrency_agent")).toMatchObject({ maxConcurrentRuns: 12 });
  });

  it("creating a key returns the secret once; the listing shows the prefix and never the secret", async () => {
    await owner.put(tab("keyed_agent"), { enabled: true });
    const res = await owner.post(`${tab("keyed_agent")}/keys`, { name: "ci runner" });
    expect(res.status).toBe(201);
    const { key, secret } = (await res.json()) as AgentApiKeyCreateResponse;
    expect(secret).toMatch(/^penguin_[A-Za-z0-9_-]{43}$/);
    expect(key).toMatchObject({
      name: "ci runner",
      prefix: secret.slice(0, 16),
      createdBy: "api_owner",
      lastUsedAt: null,
    });
    const listing = await member.get(tab("keyed_agent"));
    const text = await listing.text();
    expect(text).not.toContain(secret);
    expect((JSON.parse(text) as AgentApiResponse).api.keys).toEqual([key]);

    // A run that authenticated with the key stamps it.
    const sessionId = uniqueSessionId();
    adoptSession(t.deps, fakeSession(sessionId), {
      projectId,
      agentId: "keyed_agent",
      client: "api",
    });
    const run = await t.app.request(`/api/amsp/v1/agents/${projectId}/keyed_agent/runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, input: "hi" }),
    });
    expect(run.status).toBe(200);
    await run.text();
    const [used] = (await read(owner, "keyed_agent")).keys;
    expect(Number.isNaN(Date.parse(used!.lastUsedAt ?? ""))).toBe(false);

    for (const name of ["", "   ", "x".repeat(65)]) {
      expect((await owner.post(`${tab("keyed_agent")}/keys`, { name })).status).toBe(400);
    }
    const missing = await owner.delete(`${tab("keyed_agent")}/keys/not-a-key`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe(
      "key_not_found",
    );
    expect((await read(owner, "keyed_agent")).keys).toHaveLength(1);
  });

  it("the Agent list marks an enabled Agent and nothing else", async () => {
    await owner.put(tab("quiet_agent"), { enabled: true });
    await owner.put(tab("quiet_agent"), { enabled: false });
    const created = await owner.post(`/api/projects/${projectId}/agents`, { agentId: "fresh_one" });
    expect(((await created.json()) as { agent: { apiEnabled: boolean } }).agent.apiEnabled).toBe(
      false,
    );
    const { agents } = (await (
      await member.get(`/api/projects/${projectId}/agents`)
    ).json()) as AgentsResponse;
    const marked = Object.fromEntries(agents.map((a) => [a.agentId, a.apiEnabled]));
    expect(marked).toMatchObject({
      default_agent: true,
      keyed_agent: true,
      quiet_agent: false,
      fresh_one: false,
    });
  });

  it("deleting the Agent removes its switch and keys", async () => {
    await owner.post(`/api/projects/${projectId}/agents`, { agentId: "short_lived" });
    await owner.put(tab("short_lived"), { enabled: true, open: true, approvalMode: "deny-all" });
    const { secret } = (await (
      await owner.post(`${tab("short_lived")}/keys`, { name: "k" })
    ).json()) as AgentApiKeyCreateResponse;
    expect((await owner.delete(`/api/projects/${projectId}/agents/short_lived`)).status).toBe(202);

    await owner.post(`/api/projects/${projectId}/agents`, { agentId: "short_lived" });
    expect(await read(owner, "short_lived")).toEqual({
      enabled: false,
      open: false,
      approvalMode: "allow-all",
      model: null,
      thinkingLevel: null,
      workspace: null,
      maxConcurrentRuns: 4,
      keys: [],
    });
    await owner.put(tab("short_lived"), { enabled: true });
    const old = await t.app.request(`/api/amsp/v1/agents/${projectId}/short_lived`, {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(old.status).toBe(401);
  });

  it("a Project's switches and keys go with it, so its owner's account can be deleted", async () => {
    const doomed = apiClient(t.app, (await provisionUser(t.app, "api_doomed")).cookie);
    const base = `/api/projects/api_doomed-default_project/agents/default_agent/api`;
    expect((await doomed.put(base, { enabled: true })).status).toBe(200);
    expect((await doomed.post(`${base}/keys`, { name: "k" })).status).toBe(201);
    expect((await admin.delete("/api/admin/users/api_doomed")).status).toBe(204);
    expect(
      t.deps.db
        .prepare("SELECT COUNT(*) AS n FROM agent_api_keys WHERE project_id = ?")
        .get("api_doomed-default_project"),
    ).toEqual({ n: 0 });
  });

  it("the API tab tells an owner who is no admin that the admin has the API off", async () => {
    expect((await owner.get("/api/admin/settings")).status).toBe(403);
    expect(
      ((await (await owner.get(tab("default_agent"))).json()) as AgentApiResponse).serverEnabled,
    ).toBe(true);
    await admin.put("/api/admin/settings", { agentApiEnabled: false });
    try {
      const read = (await (await member.get(tab("default_agent"))).json()) as AgentApiResponse;
      expect(read.serverEnabled).toBe(false);
      // The Agent's own switch is kept, and a write answers the same way.
      expect(read.api.enabled).toBe(true);
      const write = await owner.put(tab("default_agent"), { open: false });
      expect(((await write.json()) as AgentApiResponse).serverEnabled).toBe(false);
    } finally {
      await admin.put("/api/admin/settings", { agentApiEnabled: true });
    }
  });

  /** The answer is a refusal for want of a person's sign-in. */
  const humanRequired = async (res: Response) => {
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("human_required");
  };

  it("the local API token reads an Agent's API but cannot change it or try it; the owner's sign-in can", async () => {
    // The admin's own Project: the token authenticates as the admin, who owns it.
    const mine = "/api/projects/default_project/agents/default_agent/api";
    const token = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const readByToken = async () => {
      const res = await token.get(mine);
      expect(res.status).toBe(200);
      return ((await res.json()) as AgentApiResponse).api;
    };

    expect((await admin.put(mine, { enabled: false, open: false })).status).toBe(200);
    await humanRequired(
      await token.put(mine, { enabled: true, open: true, approvalMode: "read-only" }),
    );
    expect(await readByToken()).toMatchObject({ enabled: false, open: false });
    expect((await admin.put(mine, { enabled: true })).status).toBe(200);
    expect(await readByToken()).toMatchObject({ enabled: true, open: false });

    await humanRequired(await token.post(`${mine}/keys`, { name: "carried out" }));
    expect((await readByToken()).keys).toEqual([]);
    const created = await admin.post(`${mine}/keys`, { name: "ci" });
    expect(created.status).toBe(201);
    const { key } = (await created.json()) as AgentApiKeyCreateResponse;
    expect((await readByToken()).keys).toEqual([key]);

    await humanRequired(await token.delete(`${mine}/keys/${key.keyId}`));
    expect((await readByToken()).keys).toEqual([key]);
    expect((await admin.delete(`${mine}/keys/${key.keyId}`)).status).toBe(204);
    expect((await readByToken()).keys).toEqual([]);

    // Try it: refused before anything runs or is created, on a new conversation and an old one.
    let runs = 0;
    const sessionId = uniqueSessionId();
    adoptSession(
      t.deps,
      fakeSession(sessionId, {
        async *run() {
          runs += 1;
        },
      }),
      { projectId: "default_project", agentId: "default_agent", client: "api" },
    );
    const sessions = t.deps.sessionsRepo.listByAgent("default_project", "default_agent").length;
    await humanRequired(await token.post(`${mine}/try`, { input: "hi" }));
    await humanRequired(await token.post(`${mine}/try`, { session_id: sessionId, input: "hi" }));
    expect(runs).toBe(0);
    expect(t.deps.sessionsRepo.listByAgent("default_project", "default_agent")).toHaveLength(
      sessions,
    );
    const tried = await admin.post(`${mine}/try`, { session_id: sessionId, input: "hi" });
    expect(tried.status).toBe(200);
    await tried.text();
    expect(runs).toBe(1);
  });

  it("the local API token changes every admin setting but agentApiEnabled, which is refused with the rest of its body", async () => {
    const token = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const read = async () =>
      ((await (await token.get("/api/admin/settings")).json()) as ServerSettingsResponse).settings;
    const before = await read();
    const flipped = {
      proxyForAgent: !before.proxyForAgent,
      browserExtensionsEnabled: !before.browserExtensionsEnabled,
    };
    try {
      expect((await token.put("/api/admin/settings", flipped)).status).toBe(200);
      expect(await read()).toEqual({ ...before, ...flipped });

      await humanRequired(
        await token.put("/api/admin/settings", {
          agentApiEnabled: !before.agentApiEnabled,
          proxyForAgent: before.proxyForAgent,
          browserExtensionsEnabled: before.browserExtensionsEnabled,
        }),
      );
      expect(await read()).toEqual({ ...before, ...flipped });
    } finally {
      await token.put("/api/admin/settings", {
        proxyForAgent: before.proxyForAgent,
        browserExtensionsEnabled: before.browserExtensionsEnabled,
      });
    }
  });

  it("a Remote session is the person's sign-in: it turns an Agent's API on and the admin switch off", async () => {
    const mine = "/api/projects/default_project/agents/default_agent/api";
    const remote = apiClient(
      t.app,
      await remoteSessionCookie(t.app, t.deps.authService.localApiToken()!),
    );
    expect((await admin.put(mine, { enabled: false })).status).toBe(200);
    const enabled = await remote.put(mine, { enabled: true });
    expect(enabled.status).toBe(200);
    expect(((await enabled.json()) as AgentApiResponse).api.enabled).toBe(true);
    try {
      const off = await remote.put("/api/admin/settings", { agentApiEnabled: false });
      expect(off.status).toBe(200);
      expect(((await off.json()) as ServerSettingsResponse).settings.agentApiEnabled).toBe(false);
    } finally {
      await admin.put("/api/admin/settings", { agentApiEnabled: true });
    }
  });

  it("a real admin sign-in carried as Bearer passes the human gate, unlike the boot token", async () => {
    const signedIn = tokenClient(t.app, await adminBearerToken(t.app));
    const settings = "/api/admin/settings";
    const before = ((await (await admin.get(settings)).json()) as ServerSettingsResponse).settings;
    try {
      const res = await signedIn.put(settings, { agentApiEnabled: !before.agentApiEnabled });
      expect(res.status).toBe(200);
      expect(((await res.json()) as ServerSettingsResponse).settings.agentApiEnabled).toBe(
        !before.agentApiEnabled,
      );
      await humanRequired(
        await tokenClient(t.app, t.deps.authService.localApiToken()!).put(settings, {
          agentApiEnabled: before.agentApiEnabled,
        }),
      );
    } finally {
      await admin.put(settings, { agentApiEnabled: before.agentApiEnabled });
    }
  });

  it("the admin switch round-trips through GET/PUT /api/admin/settings", async () => {
    const get = async () =>
      ((await (await admin.get("/api/admin/settings")).json()) as ServerSettingsResponse).settings;
    expect((await get()).agentApiEnabled).toBe(true);
    const off = await admin.put("/api/admin/settings", { agentApiEnabled: false });
    expect(((await off.json()) as ServerSettingsResponse).settings.agentApiEnabled).toBe(false);
    expect((await get()).agentApiEnabled).toBe(false);
    expect((await admin.put("/api/admin/settings", { agentApiEnabled: "no" })).status).toBe(400);
    expect((await owner.put("/api/admin/settings", { agentApiEnabled: true })).status).toBe(403);
    expect((await get()).agentApiEnabled).toBe(false);
    await admin.put("/api/admin/settings", { agentApiEnabled: true });
    expect((await get()).agentApiEnabled).toBe(true);
  });
});
