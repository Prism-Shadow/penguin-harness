/**
 * Signing an Agent in to an MCP server on the assembled server: what the MCP package's own suite
 * (library/mcp/test) can't show, because it is the assembly's doing.
 *
 * - Given an entry saved through the config route, whose address holds a vault reference, the owner
 *   signs in; the way back is open to a browser without a session, and stores nothing by itself.
 * - Moving the entry to another address, removing the server, deleting the Agent and deleting the
 *   Project each drop the credential.
 * - An entry removed in the file by hand and added again, by whomever, starts signed out.
 * - The token an Agent's commands hold signs nobody in or out.
 */
import fs from "node:fs/promises";
import { systemConfigPath } from "@prismshadow/penguin-core";
import { parseDocument } from "yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeAuthorizationServer, FakeMcpServer } from "../../../library/mcp/test/fakes.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";

let t: TestApp;
let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let owner: ReturnType<typeof apiClient>;
let ownerCookie: string;
let projectId: string;
let made = 0;

beforeAll(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  t = await createTestApp();
  ownerCookie = (await provisionUser(t.app, "owner_o")).cookie;
  owner = apiClient(t.app, ownerCookie);
}, 60_000);
afterAll(async () => {
  await t.cleanup();
  await Promise.all([as.close(), mcp.close()]);
});

const agent = () => `/api/projects/${projectId}/agents/worker`;
const rows = () =>
  t.deps.db.prepare("SELECT * FROM mcp_credentials WHERE project_id = ?").all(projectId).length;
const saveServers = (url: string) =>
  owner.put(`${agent()}/config`, {
    config: { mcpServers: [{ name: "mail", config: { url } }] },
  });

beforeEach(async () => {
  projectId = `owner_o-oauth${++made}`;
  const project = await owner.post("/api/projects", { projectId, name: projectId });
  expect(project.status, await project.clone().text()).toBe(201);
  const created = await owner.post(`/api/projects/${projectId}/agents`, { agentId: "worker" });
  expect(created.status).toBe(201);
  expect((await saveServers(mcp.url)).status).toBe(200);
});

async function signIn(): Promise<string> {
  const res = await owner.post(`${agent()}/mcp-oauth/servers/mail/start`, {});
  const started = (await res.json()) as { flowId: string; authorizeUrl: string };
  expect(res.status, JSON.stringify(started)).toBe(200);
  // A browser that has no session here, as the system browser beside the desktop app.
  const page = await t.app.request(as.approve(started.authorizeUrl), {
    headers: { "accept-language": "zh-CN,zh;q=0.9" },
  });
  expect(page.status).toBe(200);
  expect(await page.text()).toContain(`用于 Project ${projectId} 中的 Agent worker`);
  expect(rows()).toBe(0);
  const polled = await owner.get(`${agent()}/mcp-oauth/flows/${started.flowId}`);
  return ((await polled.json()) as { status: string }).status;
}

describe("an Agent's MCP sign-in on the assembled server", () => {
  it("connects, and goes with the entry's address", async () => {
    await owner.put(`${agent()}/vault`, { entries: [{ key: "PATH_KEY", value: "mcp" }] });
    await saveServers(`${mcp.origin}/\${PATH_KEY}`);
    mcp.resourceMetadata = { resource: mcp.origin };
    expect(await signIn()).toBe("done");
    mcp.resourceMetadata = {};
    expect(rows()).toBe(1);
    await saveServers(`${mcp.origin}/\${PATH_KEY}`);
    expect(rows()).toBe(1);
    await saveServers(`${mcp.origin}/mcp/other`);
    expect(rows()).toBe(0);
  });

  it("goes when the server is removed, once the servers are looked at", async () => {
    expect(await signIn()).toBe("done");
    expect((await owner.delete(`${agent()}/mcp-servers/mail`)).status).toBe(204);
    expect(await (await owner.get(`${agent()}/mcp-oauth`)).json()).toEqual({ servers: [] });
    expect(rows()).toBe(0);
  });

  it("isn't taken over by whoever adds a server again that was removed by hand", async () => {
    const userId = `member_${made}`;
    const member = apiClient(t.app, (await provisionUser(t.app, userId)).cookie);
    const joined = await owner.post(`/api/projects/${projectId}/members`, { userId });
    expect(joined.status).toBeLessThan(300);
    expect(await signIn()).toBe("done");
    const file = systemConfigPath(t.root, projectId, "worker");
    const doc = parseDocument(await fs.readFile(file, "utf8"));
    doc.setIn(["tools", "mcpServers"], [null]);
    await fs.writeFile(file, doc.toString());
    expect(rows()).toBe(1);
    const mail = { name: "mail", config: { url: mcp.url } };
    const added = await member.put(`${agent()}/config`, { config: { mcpServers: [mail] } });
    expect(added.status).toBe(200);
    expect(rows()).toBe(0);
    const tested = await member.post(`${agent()}/config/mcp-test`, mail);
    expect(await tested.json()).toMatchObject({ ok: false, signInRequired: true });
  });

  it("goes with the Agent, and with the Project", async () => {
    expect(await signIn()).toBe("done");
    expect((await owner.delete(agent())).status).toBe(202);
    expect(rows()).toBe(0);
    await owner.post(`/api/projects/${projectId}/agents`, { agentId: "worker" });
    await saveServers(mcp.url);
    expect(await signIn()).toBe("done");
    expect((await owner.delete(`/api/projects/${projectId}`)).status).toBeLessThan(300);
    expect(rows()).toBe(0);
  });

  it("the token that an Agent's commands hold signs nobody in or out", async () => {
    await loginAdmin(t.app);
    const client = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const path = `/api/projects/default_project/agents/default_agent/mcp-oauth/servers/mail`;
    for (const res of [await client.post(`${path}/start`, {}), await client.delete(path)]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "human_required" } });
    }
  });
});
