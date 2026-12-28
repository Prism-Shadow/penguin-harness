/**
 * One turn of a Session through the built Session plugin (dist/app-plugins), on an Agent that is signed in to an MCP
 * server which repeats the token it is sent.
 *
 * - The model is offered the server's tools, and a call goes through with the credential the
 *   server keeps.
 * - No access token, refresh token, authorization code or PKCE verifier is anywhere outside the
 *   database: not in what the model is sent (prompt, tools, results), not in the environment of a
 *   command, not in the messages the API answers, and in no file of the data root, the Trace
 *   included.
 * - read_file on the database is refused.
 * - On demand, one model context goes from "the owner has to sign in" to a search and a call that
 *   work, with the same tool list in every request; the approval shows the call without the
 *   credential; a call that lacks a scope fails alone and is offered on the server's row; and after
 *   the sign-out neither this Session nor a new one finds the tools.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FakeAuthorizationServer, FakeMcpServer } from "../../../library/mcp/test/fakes.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspReply, MmspServer } from "./fixtures/mmsp-server.js";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const AGENT = "/api/projects/default_project/agents/default_agent";
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: text(4),
  cached_tokens: text(0),
  response_tokens: text(4),
  thoughts_tokens: text(0),
};

let t: TestApp;
let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let model: MmspServer;

/** What the model does, one call per turn of the loop; then it says that it is done. */
const script: { name: string; args: Record<string, unknown> }[] = [];

function toolCall(index: number, call: (typeof script)[number]): MmspReply {
  const item = {
    type: "tool_call.done",
    name: call.name,
    tool_call_id: `call-${index}`,
    arguments: JSON.stringify(call.args),
  };
  const event = { role: "assistant", usage_metadata: null, finish_reason: null };
  return {
    events: [
      { ...event, event_type: "delta", content_items: [item] },
      {
        ...event,
        event_type: "stop",
        content_items: [],
        usage_metadata: usage,
        finish_reason: "tool_call",
      },
    ],
  };
}

beforeAll(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  let turn = 0;
  model = await startMmspServer((request) => {
    if (!request.config.tools || turn >= script.length) return textReply("done", usage);
    return toolCall(turn, script[turn++]!);
  });
  t = await createTestApp({ durableDatabase: true });
}, 60_000);
afterAll(async () => {
  await t.cleanup();
  await Promise.all([as.close(), mcp.close(), model.close()]);
});

/** Every file under `dir`, with its bytes as text. */
async function filesOf(dir: string): Promise<{ file: string; bytes: string }[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  const read = await Promise.all(
    entries
      .filter((e) => e.isFile())
      .map(async (e) => {
        const file = path.join(e.parentPath, e.name);
        // The server is running: a file it writes beside another and renames may be gone by now.
        const bytes = await fs.readFile(file, "latin1").catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return null;
          throw err;
        });
        return bytes === null ? [] : [{ file, bytes }];
      }),
  );
  return read.flat();
}

async function signIn(client: ReturnType<typeof apiClient>): Promise<void> {
  const started = (await (
    await client.post(`${AGENT}/mcp-oauth/servers/mail/start`, {})
  ).json()) as { flowId: string; authorizeUrl: string };
  await t.app.request(as.approve(started.authorizeUrl));
  await client.get(`${AGENT}/mcp-oauth/flows/${started.flowId}`);
}

it("a Session works with a signed-in server and never shows its credential", async () => {
  const client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const entry = { provider: "custom", modelId: "scripted", contextWindow: 100_000 };
  const configured = await client.put("/api/projects/default_project/models", {
    providers: { custom: { clientType: "mmsp", baseUrl: model.baseUrl, apiKey: "fixture" } },
    models: [entry],
    defaultModel: entry,
  });
  expect(configured.status, await configured.clone().text()).toBe(200);
  await client.put(`${AGENT}/config`, {
    config: { mcpServers: [{ name: "mail", config: { url: mcp.url } }] },
  });

  const tested = () =>
    client.post(`${AGENT}/config/mcp-test`, { name: "mail", config: { url: mcp.url } });
  expect(await (await tested()).json()).toMatchObject({ ok: false, signInRequired: true });
  const started = (await (
    await client.post(`${AGENT}/mcp-oauth/servers/mail/start`, {})
  ).json()) as { flowId: string; authorizeUrl: string };
  await t.app.request(as.approve(started.authorizeUrl));
  await client.get(`${AGENT}/mcp-oauth/flows/${started.flowId}`);
  expect(await (await tested()).json()).toMatchObject({ ok: true, tools: ["mcp__mail__echo"] });

  script.push(
    { name: "mcp__mail__echo", args: {} },
    { name: "exec_command", args: { cmd: "env", command: "env" } },
    { name: "read_file", args: { file_path: path.join(t.root, "web.db") } },
  );
  const created = await client.post(`${AGENT}/sessions`, { approvalMode: "allow-all" });
  const { session } = (await created.json()) as { session: { sessionId: string } };
  const url = `/api/sessions/${session.sessionId}`;
  const posted = await client.post(`${url}/tasks`, { input: [{ type: "text", text: "Go." }] });
  expect(posted.status, await posted.clone().text()).toBeLessThan(300);
  await expect
    .poll(
      () => [model.requests.length > script.length, t.deps.manager.statusOf(session.sessionId)],
      {
        timeout: 20_000,
      },
    )
    .toEqual([true, "idle"]);

  const sent = JSON.stringify(model.requests);
  // Asked as booleans: a failure would print the machine's own environment.
  expect(sent.includes("ok, you are [access token]")).toBe(true);
  expect(sent.includes("PENGUIN_SESSION_ID=")).toBe(true);
  expect(sent.includes("Refusing to read")).toBe(true);
  const row = t.deps.db
    .prepare("SELECT access_token, refresh_token FROM mcp_credentials")
    .get() as {
    access_token: string;
    refresh_token: string;
  };
  expect(mcp.bearers()).toContain(row.access_token);
  const exchange = as.tokenRequests("authorization_code")[0]!;
  const secrets = [
    row.access_token,
    row.refresh_token,
    exchange.get("code")!,
    exchange.get("code_verifier")!,
  ];
  const messages = await (await client.get(`${url}/messages`)).text();
  const files = (await filesOf(t.root)).filter((f) => !path.basename(f.file).startsWith("web.db"));
  expect(files.some((f) => f.bytes.includes("[access token]"))).toBe(true);
  for (const secret of secrets) {
    expect(sent.includes(secret)).toBe(false);
    expect(messages.includes(secret)).toBe(false);
    expect(files.filter((f) => f.bytes.includes(secret)).map((f) => f.file)).toEqual([]);
  }
}, 40_000);

it("an on-demand server serves the running Session from the next call after the sign-in", async () => {
  const client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  await client.delete(`${AGENT}/mcp-oauth/servers/mail`);
  mcp.toolScopes.set("send", "mail.send");
  const config = { url: mcp.url, exposure: "on-demand" };
  await client.put(`${AGENT}/config`, { config: { mcpServers: [{ name: "mail", config }] } });
  const { manager } = t.deps;
  const newSession = async () => {
    const created = await client.post(`${AGENT}/sessions`, { approvalMode: "read-only" });
    return ((await created.json()) as { session: { sessionId: string } }).session.sessionId;
  };
  /** One Task that makes these calls, each allowed when it asks; the last request it led to. */
  const task = async (id: string, ...calls: typeof script) => {
    script.push(...calls);
    const from = model.requests.length;
    await client.post(`/api/sessions/${id}/tasks`, { input: [{ type: "text", text: "Go." }] });
    const asked: string[] = [];
    await expect
      .poll(
        () => {
          for (const { toolCall } of manager.pendingApprovals(id)) {
            asked.push(JSON.stringify(toolCall));
            manager.decideApproval(id, toolCall.payload.tool_call_id, "allow");
          }
          return [model.requests.length - from > calls.length, manager.statusOf(id)];
        },
        { timeout: 20_000 },
      )
      .toEqual([true, "idle"]);
    const requests = model.requests.slice(from).filter((request) => request.config.tools);
    return { asked, requests, said: JSON.stringify(requests.at(-1)) };
  };
  const search = { name: "mcp_search", args: { query: "echo send" } };
  const call = (tool: string) => ({
    name: "mcp_call",
    args: { server: "mail", tool, arguments: {} },
  });
  const wait = "the Project owner has to sign in to this server";

  const id = await newSession();
  const before = await task(id, search, call("echo"));
  expect(before.said.split(wait).length - 1).toBe(2);
  await signIn(client);
  const after = await task(id, call("echo"), search, call("send"));
  expect(after.said).toContain("ok, you are [access token]");
  expect(after.said).toContain("tool: echo");
  const lists = [...before.requests, ...after.requests].map(({ config }) =>
    JSON.stringify(config.tools),
  );
  expect(new Set(lists).size).toBe(1);

  const { servers } = (await (await client.get(`${AGENT}/mcp-oauth`)).json()) as {
    servers: { wantedScopes?: string[] }[];
  };
  expect(servers).toMatchObject([{ name: "mail", state: "connected" }]);
  expect(servers[0]!.wantedScopes).toContain("mail.send");

  const row = t.deps.db
    .prepare("SELECT access_token, refresh_token FROM mcp_credentials")
    .get() as { access_token: string; refresh_token: string };
  expect(after.asked.length).toBeGreaterThan(0);
  for (const secret of [row.access_token, row.refresh_token]) {
    expect(after.asked.some((card) => card.includes(secret))).toBe(false);
    expect(after.said.includes(secret)).toBe(false);
  }

  await client.delete(`${AGENT}/mcp-oauth/servers/mail`);
  for (const session of [id, await newSession()]) {
    const { said } = await task(session, search);
    const last = said.slice(said.lastIndexOf("Not searched"));
    expect(last).toContain(wait);
    expect(last).not.toContain("tool: echo");
  }
}, 60_000);
