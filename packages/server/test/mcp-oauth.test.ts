/**
 * Signing an Agent in to an MCP server on the assembled server: what the MCP package's own suite
 * (library/mcp/test) can't show, because it is the assembly's doing.
 *
 * - Given an entry saved through the config route, whose address holds a vault reference, the owner
 *   signs in; the way back is open to a browser without a session, and stores nothing by itself.
 * - The administrator's proxy settings carry the requests.
 * - The Agent's server list marks an entry with an `oauth` block as waiting only until then.
 * - Removing the server, moving the entry to another address, deleting the Agent and deleting the Project each drop the
 *   credential.
 * - The token an Agent's commands hold signs nobody in or out.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeAuthorizationServer, FakeMcpServer } from "../../../library/mcp/test/fakes.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, tokenClient } from "./helpers.js";
import type { TestApp } from "./helpers.js";

let t: TestApp;
let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let owner: ReturnType<typeof apiClient>;
let projectId: string;
let made = 0;

beforeAll(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  t = await createTestApp();
  owner = apiClient(t.app, (await provisionUser(t.app, "owner_o")).cookie);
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

  it("clears the mark in the Agent's server list, and goes when the server is removed", async () => {
    const waits = async () => {
      const res = await owner.get(`${agent()}/mcp-servers`);
      return ((await res.json()) as { servers: { signIn: boolean }[] }).servers[0]!.signIn;
    };
    await owner.put(`${agent()}/config`, {
      config: { mcpServers: [{ name: "mail", config: { url: mcp.url, oauth: {} } }] },
    });
    expect(await waits()).toBe(true);
    expect(await signIn()).toBe("done");
    expect(await waits()).toBe(false);
    expect((await owner.delete(`${agent()}/mcp-servers/mail`)).status).toBe(204);
    expect(rows()).toBe(0);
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

  it("goes through the proxy the administrator set", async () => {
    const asked: string[] = [];
    const proxy = http.createServer();
    proxy.on("connect", (req, socket) => {
      asked.push(req.url!);
      socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    });
    await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
    const settings = t.deps.serverSettingsRepo;
    settings.setProxyUrl(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
    try {
      await saveServers("https://mcp.invalid/mcp");
      const res = await owner.post(`${agent()}/mcp-oauth/servers/mail/start`, {});
      expect(res.status).toBe(502);
      expect(asked).toEqual(["mcp.invalid:443"]);
    } finally {
      settings.setProxyUrl(null);
      proxy.closeAllConnections();
      await new Promise((done) => proxy.close(done));
    }
  });
});
