/**
 * On-demand MCP servers through the built Session plugin, which carries its own copy of core: the
 * server's memory of what a server offers, and the approval of a call, cross that boundary.
 *
 * - Given two Sessions one after the other that search the same server, its process is started
 *   for the first one only.
 * - Given the read-only mode, a search runs by itself, and a call of a tool that may write waits
 *   for a person, who is shown the call; the server gets it once it is allowed.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { saveProjectConfig, systemConfigPath, userText } from "@prismshadow/penguin-core";
import type { SystemConfig } from "@prismshadow/penguin-core";
import { createTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
const SERVER = fileURLToPath(
  new URL("../../core/test/fixtures/mcp-odd-server.mjs", import.meta.url),
);

let app: TestApp;
let model: MockLLM;
let replies: MockReply[];
let log: string;

beforeEach(async () => {
  replies = [];
  model = await startMockLLM((n) =>
    // A new Session asks for its title too, before or after the Task's own requests.
    JSON.stringify(model.requests[n - 1]).includes("title generator")
      ? "a title"
      : (replies.shift() ?? "done"),
  );
  app = await createTestApp();
  log = path.join(app.root, "odd.log");
  await saveProjectConfig(app.root, PROJECT, {
    default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
    models: [
      { provider: "custom", model_id: MOCK_MODEL_ID, api_key: "sk-mock", base_url: model.url },
    ],
  });
  const file = systemConfigPath(app.root, PROJECT, AGENT);
  const config = parse(await fs.readFile(file, "utf8")) as SystemConfig;
  config.tools!.mcpServers = [
    {
      name: "odd",
      config: {
        command: process.execPath,
        args: [SERVER],
        env: { ODD_LOG: log },
        exposure: "on-demand",
      },
    },
  ];
  await fs.writeFile(file, stringify(config));
});
afterEach(async () => {
  await app.cleanup();
  await model.close();
});

const use = (id: string, name: string, input: Record<string, unknown>): MockReply => ({
  toolUse: { id, name, input },
});
const logged = async (word: string) =>
  (await fs.readFile(log, "utf8")).split("\n").filter((line) => line.startsWith(word)).length;

/** Starts a Session whose model gives these answers to its first Task. */
async function start(name: string, ...answers: MockReply[]): Promise<string> {
  const { manager, sessionService } = app.deps;
  const workspace = path.join(app.root, name);
  await fs.mkdir(workspace);
  const { sessionId } = await sessionService.createSession({
    projectId: PROJECT,
    agentId: AGENT,
    workspace,
    approvalMode: "read-only",
  });
  replies = answers;
  await manager.startTask(sessionId, [userText("go")]);
  return sessionId;
}
const idle = (sessionId: string) =>
  waitFor(() => app.deps.manager.statusOf(sessionId) === "idle", 20_000);

it("starts a server for the first Session that searches it, and not for the next one", async () => {
  for (const name of ["one", "two"]) {
    await idle(await start(name, use("t1", "mcp_search", { query: "pid" })));
    expect(JSON.stringify(model.requests.splice(0))).toContain("tool: pid");
    expect(await logged("start")).toBe(1);
  }
}, 40_000);

it("asks a person about a call that may write before the server gets it", async () => {
  const { manager } = app.deps;
  const sessionId = await start(
    "one",
    use("t1", "mcp_search", { query: "pid" }),
    use("t2", "mcp_call", { server: "odd", tool: "pid", arguments: {} }),
  );
  await waitFor(() => manager.pendingApprovals(sessionId).length === 1, 20_000);
  const { payload } = manager.pendingApprovals(sessionId)[0]!.toolCall;
  expect(payload.name).toBe("mcp_call");
  expect(JSON.parse(payload.arguments)).toMatchObject({ server: "odd", tool: "pid" });
  expect(await logged("call")).toBe(0);
  manager.decideApproval(sessionId, payload.tool_call_id, "allow");
  await idle(sessionId);
  expect(await logged("call pid")).toBe(1);
}, 40_000);
