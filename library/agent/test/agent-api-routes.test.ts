/**
 * The Agent API's management surface, as this package's routes carry it
 * (`/api/projects/:projectId/agents/:agentId/api` and the Agent list's mark): who reads and
 * who writes an Agent's exposure, what round-trips, what a key shows, and the person's
 * sign-in a write needs.
 *
 * Scenarios:
 * - Given a stored concurrency limit, only a positive integer from the owner changes it; invalid
 *   or member writes change no fields, and unrelated edits preserve it.
 * - Given an owner, model/thinking/workspace choices round-trip, survive partial updates and
 *   clear to defaults; invalid values and non-owner writes change none of the stored settings.
 * - Given a Project member, the settings read back (off, keyed, allow-all, no keys for an Agent
 *   never configured); changing them — the switch, keyless access, the approval mode, a key —
 *   is the owner's alone, and a PUT with one invalid field changes nothing.
 * - Given a created key, its secret is in the create response only: the listing shows its
 *   prefix, name, creator and when it was last used, and never the secret; a name outside
 *   1-64 characters is refused, and deleting a key the Agent does not have is 404.
 * - Given the Agent list, only the Agent whose switch is on carries the API mark, and a newly
 *   created Agent carries none.
 * - Given an exposed Agent deleted and created again under the same id, it starts off with no
 *   keys.
 * - Given the local API token as the caller's session: it reads an Agent's settings and keys,
 *   but turning the API on, creating a key and deleting one are each 403 `human_required` and
 *   change nothing; the owner's sign-in then does each of them.
 *
 * What the server adds around these routes — the AMSP run that stamps a key's lastUsedAt, the
 * admin settings routes, the account-deletion cascade — belongs to the host or another domain
 * and is covered in the server's own tests.
 */
import fs from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentApiKeyCreateResponse, AgentApiResponse, AgentsResponse } from "../src/types.js";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";
import type { AgentWorldOpts } from "./helpers.js";

describe("Agent API routes", () => {
  let world: AgentWorld;
  let owner: ReturnType<AgentWorld["client"]>;
  let member: ReturnType<AgentWorld["client"]>;
  let projectId: string;
  /** The API tab's path for one Agent. */
  const tab = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/api`;
  const read = async (client: ReturnType<AgentWorld["client"]>, agentId: string) =>
    ((await (await client.get(tab(agentId))).json()) as AgentApiResponse).api;

  beforeAll(async () => {
    const root = await makeTempRoot();
    world = new AgentWorld(root, {
      access: new TestAccess({ api_owner: "owner", api_member: "member" }),
      // The model the owner's settings resolve against, as a Project config carries it.
      // Only loadConfig is reached, so a slice cast to the store's shape is the whole world.
      projectConfig: {
        loadConfig: async () => ({ models: [{ provider: "custom", model_id: "api-test-model" }] }),
      } as unknown as AgentWorldOpts["projectConfig"],
    });
    owner = world.client("api_owner");
    member = world.client("api_member");
    projectId = "owner_project";
    await world.createAgent(projectId, "keyed_agent");
    await world.createAgent(projectId, "quiet_agent");
  });
  afterAll(async () => {
    world.close();
    await removeTempRoot(world.root);
  });

  it("a member reads the settings, only the owner changes them (enabled, open, approval mode)", async () => {
    expect(await read(member, "keyed_agent")).toEqual({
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
      await member.put(tab("keyed_agent"), { enabled: true }),
      await member.post(`${tab("keyed_agent")}/keys`, { name: "mine" }),
    ]) {
      expect(res.status).toBe(403);
    }
    const put = await owner.put(tab("keyed_agent"), {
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
    const bad = await owner.put(tab("keyed_agent"), {
      enabled: false,
      approvalMode: "sometimes",
    });
    expect(bad.status).toBe(400);
    expect(await read(member, "keyed_agent")).toMatchObject({
      enabled: true,
      open: true,
      approvalMode: "read-only",
    });
    // Omitted fields keep their value.
    await owner.put(tab("keyed_agent"), { open: false });
    expect(await read(owner, "keyed_agent")).toMatchObject({ enabled: true, open: false });
    // Someone outside the Project learns nothing.
    const stranger = world.client("api_stranger");
    expect((await stranger.get(tab("keyed_agent"))).status).toBe(404);
    // An Agent that does not exist has no settings to read.
    expect((await owner.get(tab("ghost_agent"))).status).toBe(404);
  });

  it("owner session defaults round-trip and clear; invalid or unauthorized patches change nothing", async () => {
    const agentTab = tab("quiet_agent");
    const model = { provider: "custom", modelId: "api-test-model" };
    const workspace = await fs.realpath(world.root);
    const defaults = { model, thinkingLevel: "high", workspace };
    expect((await owner.put(agentTab, defaults)).status).toBe(200);
    expect(await read(member, "quiet_agent")).toMatchObject(defaults);
    expect((await member.put(agentTab, { thinkingLevel: "low" })).status).toBe(403);
    for (const patch of [
      { model: "invalid" },
      { model: [] },
      { model: { provider: "custom" } },
      { model: { provider: "custom", modelId: "missing-model" } },
      { thinkingLevel: "sometimes" },
      { workspace: 123 },
      { workspace: "" },
      { workspace: `${world.root}/missing-directory` },
    ]) {
      expect((await owner.put(agentTab, { enabled: true, ...patch })).status).toBe(400);
      expect(await read(owner, "quiet_agent")).toMatchObject({ enabled: false, ...defaults });
    }
    await owner.put(agentTab, { approvalMode: "read-only" });
    expect(await read(owner, "quiet_agent")).toMatchObject(defaults);
    await owner.put(agentTab, { model: null, thinkingLevel: null, workspace: null });
    expect(await read(member, "quiet_agent")).toMatchObject({
      approvalMode: "read-only",
      model: null,
      thinkingLevel: null,
      workspace: null,
    });
  });

  it("saves the owner's concurrency limit without changing other fields, and refuses invalid or member writes", async () => {
    await world.createAgent(projectId, "concurrency_agent");
    expect((await owner.put(tab("concurrency_agent"), { maxConcurrentRuns: 12 })).status).toBe(200);
    expect(await read(member, "concurrency_agent")).toMatchObject({
      maxConcurrentRuns: 12,
      approvalMode: "allow-all",
    });
    await owner.put(tab("concurrency_agent"), { open: false });
    for (const value of [0, -1, 1.5, "2", null, Number.MAX_SAFE_INTEGER + 1]) {
      expect(
        (await owner.put(tab("concurrency_agent"), { enabled: true, maxConcurrentRuns: value }))
          .status,
      ).toBe(400);
      expect(await read(owner, "concurrency_agent")).toMatchObject({
        enabled: false,
        maxConcurrentRuns: 12,
      });
    }
    expect((await member.put(tab("concurrency_agent"), { maxConcurrentRuns: 1 })).status).toBe(403);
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
    const created = await owner.post(`/api/projects/${projectId}/agents`, {
      agentId: "fresh_one",
    });
    expect(((await created.json()) as { agent: { apiEnabled: boolean } }).agent.apiEnabled).toBe(
      false,
    );
    const { agents } = (await (
      await member.get(`/api/projects/${projectId}/agents`)
    ).json()) as AgentsResponse;
    const marked = Object.fromEntries(agents.map((a) => [a.agentId, a.apiEnabled]));
    expect(marked).toMatchObject({
      keyed_agent: true,
      quiet_agent: false,
      fresh_one: false,
    });
  });

  it("deleting the Agent removes its switch and keys, so a new one under the id starts off", async () => {
    await world.createAgent(projectId, "short_lived");
    await owner.put(tab("short_lived"), { enabled: true, open: true, approvalMode: "deny-all" });
    await owner.post(`${tab("short_lived")}/keys`, { name: "k" });
    expect((await owner.delete(`/api/projects/${projectId}/agents/short_lived`)).status).toBe(202);

    await world.createAgent(projectId, "short_lived");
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
  });

  it("the local API token reads an Agent's API but cannot change it; the owner's sign-in can", async () => {
    await world.createAgent(projectId, "token_checked_agent");
    const mine = tab("token_checked_agent");
    const token = world.client("api_owner", "token");
    const readByToken = async () => {
      const res = await token.get(mine);
      expect(res.status).toBe(200);
      return ((await res.json()) as AgentApiResponse).api;
    };

    await owner.put(mine, { enabled: false, open: false });
    const humanRequired = async (res: Response) => {
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("human_required");
    };
    await humanRequired(await token.put(mine, { enabled: true, open: true }));
    expect(await readByToken()).toMatchObject({ enabled: false, open: false });

    await humanRequired(await token.post(`${mine}/keys`, { name: "carried out" }));
    expect((await readByToken()).keys).toEqual([]);
    const created = await owner.post(`${mine}/keys`, { name: "ci" });
    expect(created.status).toBe(201);
    const { key } = (await created.json()) as AgentApiKeyCreateResponse;
    expect((await readByToken()).keys).toEqual([key]);

    await humanRequired(await token.delete(`${mine}/keys/${key.keyId}`));
    expect((await readByToken()).keys).toEqual([key]);
    expect((await owner.delete(`${mine}/keys/${key.keyId}`)).status).toBe(204);
    expect((await readByToken()).keys).toEqual([]);
  });
});
