/**
 * Concurrent creates and deletes through the HTTP API.
 * - Given a free Agent id, when two creates name it, then one returns 201, the other
 *   returns 409 `agent_exists`, and the Agent keeps the winning name and description.
 * - Given a valid Agent archive and a free id, when five imports name it, then one returns
 *   201 and four return 409 `agent_exists`.
 * - Given a free organization id in company mode, when two creates name it, then one
 *   returns 201, the other returns 409 `org_exists`, and only the winner's company and CEO remain.
 * - Given an existing organization, when five requests delete it, then one succeeds and
 *   four return 404.
 * - Given a free username, when an admin creates it twice at once, then one returns 201,
 *   the other returns 409 `user_exists`, and only the winning password and one Project remain.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  AdminUsersResponse,
  AgentConfigResponse,
  AgentsResponse,
  OrganizationDetail,
  OrgChartResponse,
  ProjectsResponse,
} from "../src/api/types.js";
import { stubFetch } from "./fixtures/fetch.js";
import { textReply } from "./fixtures/mmsp-server.js";
import { apiClient, createTestApp, loginAdmin, loginUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "/api/projects/default_project";
const AGENTS = `${PROJECT}/agents`;
const ORGANIZATIONS = `${PROJECT}/organizations`;
const USERS = "/api/admin/users";

describe("concurrent creates and deletes", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  // A retried scenario must still start with an unused id in the shared app.
  let sequence = 0;

  beforeAll(async () => {
    t = await createTestApp();
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    // Keep the CEO's initialization task offline until the app has drained at teardown.
    const reply = textReply("Ready.", null);
    const events = "events" in reply ? reply.events : [];
    const stream = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
    stubFetch(
      () =>
        new Response(`${stream}data: [DONE]\n\n`, {
          headers: { "content-type": "text/event-stream" },
        }),
    );
  });

  afterAll(async () => {
    try {
      await t?.deps.manager.shutdown();
      await t?.cleanup();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  async function race<T>(
    url: string,
    requests: readonly [T, T],
    conflict: { code: string; details?: Record<string, string> },
  ): Promise<T> {
    const [first, second] = await Promise.all([
      admin.post(url, requests[0]),
      admin.post(url, requests[1]),
    ]);
    const [winner, loser] = first.status === 201 ? [first, second] : [second, first];
    expect(winner.status, await winner.clone().text()).toBe(201);
    expect(loser.status, await loser.clone().text()).toBe(409);
    expect(await loser.json()).toMatchObject({ error: conflict });
    return requests[first.status === 201 ? 0 : 1];
  }

  async function getJson<T>(url: string, api = admin): Promise<T> {
    const res = await api.get(url);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as T;
  }

  it("creates an Agent once and keeps the winning request's config", async () => {
    const agentId = `race_agent_${++sequence}`;
    const winner = await race(
      AGENTS,
      [
        { agentId, name: "Editor", description: "Edit the draft" },
        { agentId, name: "Writer", description: "Write the draft" },
      ],
      { code: "agent_exists", details: { agentId } },
    );

    const { agents } = await getJson<AgentsResponse>(AGENTS);
    expect(agents.filter((agent) => agent.agentId === agentId)).toMatchObject([winner]);
    const { config } = await getJson<AgentConfigResponse>(`${AGENTS}/${agentId}/config`);
    expect(config).toMatchObject({ name: winner.name, description: winner.description });
    const duplicate = await admin.post(AGENTS, { agentId, name: "Duplicate" });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({
      error: { code: "agent_exists", details: { agentId } },
    });
  });

  it("imports an Agent once and rejects four duplicate imports with agent_exists", async () => {
    const agentId = `race_import_${++sequence}`;
    const exported = await admin.get(`${AGENTS}/default_agent/archive`);
    expect(exported.status).toBe(200);
    const archive = new Uint8Array(await exported.arrayBuffer());

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => admin.upload(`${AGENTS}/import?agentId=${agentId}`, archive)),
    );
    expect(responses.map((res) => res.status).sort()).toEqual([201, 409, 409, 409, 409]);
    for (const res of responses.filter((res) => res.status === 409)) {
      expect(await res.json()).toMatchObject({ error: { code: "agent_exists" } });
    }
  });

  async function enableCompanyMode() {
    expect((await admin.put("/api/admin/settings", { companyMode: true })).status).toBe(200);
    const model = { provider: "custom", modelId: "org-init" };
    const configured = await admin.put(`${PROJECT}/models`, {
      providers: {
        custom: { clientType: "mmsp", baseUrl: "https://model.test/v1", apiKey: "fixture" },
      },
      models: [model],
      defaultModel: model,
    });
    expect(configured.status, await configured.text()).toBe(200);
  }

  it("creates one organization and CEO, and rejects the loser with org_exists", async () => {
    await enableCompanyMode();
    const orgId = `race_org_${++sequence}`;
    const winner = await race(
      ORGANIZATIONS,
      [
        { orgId, name: "Publishing", mission: "Publish the guide", timezone: "UTC" },
        { orgId, name: "Research", mission: "Research the topic", timezone: "UTC" },
      ],
      { code: "org_exists" },
    );

    const detail = await getJson<OrganizationDetail>(`${ORGANIZATIONS}/${orgId}`);
    expect(detail).toMatchObject({ orgId, name: winner.name, mission: winner.mission });
    const chart = await getJson<OrgChartResponse>(`${ORGANIZATIONS}/${orgId}/chart`);
    expect(chart.employees).toMatchObject([
      { agentId: `${orgId}_ceo`, name: `${winner.name} CEO`, reportsTo: null },
    ]);
  });

  it("deletes an organization once and returns 404 for the four duplicate deletes", async () => {
    await enableCompanyMode();
    const orgId = `race_delete_${++sequence}`;
    const created = await admin.post(ORGANIZATIONS, { orgId, mission: "Publish the guide" });
    expect(created.status, await created.text()).toBe(201);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => admin.delete(`${ORGANIZATIONS}/${orgId}`)),
    );
    const [first, ...rest] = responses.map((res) => res.status).sort();
    expect([200, 204]).toContain(first);
    expect(rest).toEqual([404, 404, 404, 404]);
  });

  it("creates one account and one Project, with only the winning password", async () => {
    const userId = `race_user_${++sequence}`;
    const first = { userId, password: "first-password" };
    const second = { userId, password: "second-password" };
    const winner = await race(USERS, [first, second], { code: "user_exists" });
    const loser = winner === first ? second : first;

    const { users } = await getJson<AdminUsersResponse>(USERS);
    expect(users.filter((user) => user.userId === userId)).toMatchObject([{ userId }]);
    await expect(loginUser(t.app, userId, loser.password)).rejects.toThrow("Login failed: 401");
    const { cookie } = await loginUser(t.app, userId, winner.password);
    const { projects } = await getJson<ProjectsResponse>("/api/projects", apiClient(t.app, cookie));
    expect(projects).toMatchObject([
      { projectId: `${userId}-default_project`, ownerUserId: userId },
    ]);
  });
});
