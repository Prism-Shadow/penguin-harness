/**
 * Signing an Agent in to an MCP server on the assembled server: what the MCP package's own suite
 * (library/mcp/test) can't show, because it is the assembly's doing.
 *
 * - Given an entry saved through the config route, whose address holds a vault reference, the owner
 *   signs in; the way back is open to a browser without a session, and stores nothing by itself.
 * - The administrator's proxy settings carry the requests.
 * - The Agent's server list marks an entry with an `oauth` block as waiting only until then.
 * - Removing the server, moving the entry to another address, a reset, an import over the Agent, taking its plugin off
 *   the server, deleting the Agent and deleting the Project each drop the credential. An update of its plugin and an
 *   edit of another server don't. An empty entry in the file is in nobody's way.
 * - While the database takes no writes, removing the server still answers that it is done; the credential that is left
 *   isn't for a server added later.
 * - An entry removed in the file by hand and added again, by whomever, starts signed out.
 * - A server added in the settings while another is uninstalled: both happen, or the settings are told.
 * - The token an Agent's commands hold signs nobody in or out.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs/promises";
import {
  inSystemConfigTurn,
  systemConfigPath,
  uninstallPluginMcpServers,
} from "@prismshadow/penguin-core";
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

  const mail = () => ({ name: "mail", config: { url: mcp.url } });
  const other = (name = "other") => ({ name, config: { url: `https://${name}.example/mcp` } });
  const put = (mcpServers: unknown[], expected?: unknown[], who = owner) =>
    who.put(`${agent()}/config`, {
      config: { mcpServers },
      ...(expected && { expected: { mcpServers: expected } }),
    });
  /** Another list of servers in the file, as an editor saves it. */
  const byHand = async (mcpServers: unknown[]) => {
    const file = systemConfigPath(t.root, projectId, "worker");
    const doc = parseDocument(await fs.readFile(file, "utf8"));
    doc.setIn(["tools", "mcpServers"], mcpServers);
    await fs.writeFile(file, doc.toString());
  };

  it("isn't taken over by whoever adds a server again that was removed by hand", async () => {
    const userId = `member_${made}`;
    const member = apiClient(t.app, (await provisionUser(t.app, userId)).cookie);
    const joined = await owner.post(`/api/projects/${projectId}/members`, { userId });
    expect(joined.status).toBeLessThan(300);
    expect(await signIn()).toBe("done");
    await byHand([]);
    expect((await put([other()], [])).status).toBe(200);
    expect(rows()).toBe(1);
    expect((await put([other(), mail()], [other()], member)).status).toBe(200);
    expect(rows()).toBe(0);
    const tested = await member.post(`${agent()}/config/mcp-test`, mail());
    expect(await tested.json()).not.toMatchObject({ ok: true });
  });

  it("goes with a reset and with a removal, also in a file with an empty entry", async () => {
    expect(await signIn()).toBe("done");
    await byHand([null, mail()]);
    expect((await owner.delete(`${agent()}/mcp-servers/mail`)).status).toBe(204);
    expect(rows()).toBe(0);
    await put([mail()]);
    expect(await signIn()).toBe("done");
    await byHand([null, mail()]);
    expect((await owner.post(`${agent()}/config/reset`, {})).status).toBe(200);
    expect(rows()).toBe(0);
  });

  it("isn't taken over later when the database refused to drop it", async () => {
    expect(await signIn()).toBe("done");
    t.deps.db.exec("PRAGMA query_only = ON");
    try {
      expect((await owner.delete(`${agent()}/mcp-servers/mail`)).status).toBe(204);
    } finally {
      t.deps.db.exec("PRAGMA query_only = OFF");
    }
    expect(rows()).toBe(1);
    expect((await put([mail()], [])).status).toBe(200);
    expect(rows()).toBe(0);
  });

  it("goes when an import over the Agent doesn't bring the server", async () => {
    const exported = async () => {
      const res = await owner.get(`${agent()}/archive`);
      expect(res.status).toBe(200);
      return res.arrayBuffer();
    };
    const importOver = async (body: ArrayBuffer) => {
      const query = "agentId=worker&overwrite=1";
      const res = await t.app.request(`/api/projects/${projectId}/agents/import?${query}`, {
        method: "POST",
        headers: { cookie: ownerCookie, "content-type": "application/gzip" },
        body,
      });
      expect(res.status, await res.clone().text()).toBe(201);
    };
    await byHand([null, other()]);
    const without = await exported();
    await put([mail()]);
    const having = await exported();
    expect(await signIn()).toBe("done");
    await importOver(having);
    expect(rows()).toBe(1);
    await importOver(without);
    expect(rows()).toBe(0);
  });

  it("stays through an update of its plugin, and goes when the plugin is uninstalled", async () => {
    const entry = { ...mail(), plugin: "mailer" };
    await put([entry]);
    expect(await signIn()).toBe("done");
    // As the plugin's writer does it: the entry written anew.
    await inSystemConfigTurn(t.root, projectId, "worker", async (config) => {
      const doc = parseDocument(await config.read());
      doc.setIn(["tools", "mcpServers"], [{ ...entry, config: { ...entry.config, timeoutMs: 9 } }]);
      await config.write(doc.toString());
    });
    expect(rows()).toBe(1);
    expect(await uninstallPluginMcpServers(t.root, projectId, "worker", "mailer")).toEqual([
      "mail",
    ]);
    expect(rows()).toBe(0);
  });

  it("the settings and an uninstall at the same moment lose nothing of each other", async () => {
    const was = [other("a"), other("b")];
    for (let round = 0; round < 10; round++) {
      await put(was);
      const [saved, removed] = await Promise.all([
        put([...was, other("c")], was),
        owner.delete(`${agent()}/mcp-servers/a`),
      ]);
      expect(removed.status).toBe(204);
      const res = await owner.get(`${agent()}/config`);
      const { config } = (await res.json()) as { config: { mcpServers: { name: string }[] } };
      expect([saved.status, config.mcpServers.map((server) => server.name).join()]).toEqual(
        saved.status === 200 ? [200, "b,c"] : [409, "b"],
      );
    }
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
