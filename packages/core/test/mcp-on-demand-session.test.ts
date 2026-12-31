/**
 * A whole Session of an Agent with on-demand MCP servers, over the wire to a loopback model.
 *
 * - Given an on-demand server that never answers, the first request leaves without a connection
 *   being tried or reported.
 * - Given a conversation that searches, calls, loses the server and gets it back, every request
 *   carries the same tools to the byte, and so does the first one after the Session is reopened.
 * - An image a tool returns goes to the model as an image.
 * - The configuration file is left as it was written.
 * - Given a hook that refuses a tool by its name, a call of it through `mcp_call` is refused, and
 *   the server never sees it.
 * - Given a tool that only reads when a person is asked, and writes once they answer, the call
 *   they allowed is refused.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  createAgent,
  installHook,
  saveProjectConfig,
  systemConfigPath,
  userText,
} from "../src/index.js";
import type { AmspRecord, Session, SystemConfig } from "../src/index.js";
import {
  startMmspServer,
  textReply,
  type MmspReply,
  type MmspServer,
} from "./fixtures/mmsp-server.js";
import { toolReply } from "./fixtures/scripted-model.js";
import { refuse, ScriptedMcp } from "./helpers/scripted-mcp.js";

const ids = [DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID] as const;
const mcp = new ScriptedMcp();
let root: string;
let model: MmspServer;
let replies: MmspReply[];
let session: Session | undefined;

beforeAll(() => mcp.listen());
afterAll(() => mcp.close());
beforeEach(async () => {
  mcp.reset();
  mcp.tools = [
    { name: "shoot", description: "Take a screenshot.", inputSchema: { type: "object" } },
  ];
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-demand-session-"));
  replies = [];
  model = await startMmspServer(() => replies.shift() ?? textReply("done", null));
  await saveProjectConfig(root, DEFAULT_PROJECT_ID, {
    default_model: { provider: "custom", model_id: "m" },
    models: [
      {
        provider: "custom",
        model_id: "m",
        client_type: "mmsp",
        base_url: model.baseUrl,
        api_key: "k",
      },
    ],
  });
});
afterEach(async () => {
  await session?.dispose();
  session = undefined;
  await model.close();
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** The default Agent with these servers in its configuration; answers the file as written. */
async function agentWith(mcpServers: unknown[]) {
  const agent = await createAgent({ root });
  const file = systemConfigPath(root, ...ids);
  const config = parse(await fs.readFile(file, "utf8")) as SystemConfig;
  config.tools = { ...config.tools, mcpServers } as SystemConfig["tools"];
  const text = stringify(config);
  await fs.writeFile(file, text);
  return { agent, file, text };
}

async function say(text: string): Promise<AmspRecord[]> {
  const records: AmspRecord[] = [];
  for await (const record of session!.run([userText(text)], { approve: async () => "allow" })) {
    records.push(record);
  }
  return records;
}
const typesOf = (records: AmspRecord[]) =>
  records.map((record) => (record.payload as { type?: string }).type);
const entry = () => ({
  name: "browser",
  config: { url: mcp.url, exposure: "on-demand", description: "A browser" },
});
const shoot = (id: string) =>
  toolReply({ name: "mcp_call", id, args: { server: "browser", tool: "shoot", arguments: {} } });

it("sends the first request while the server never answers, without trying it", async () => {
  mcp.answer = () => () => {};
  const { agent, file, text } = await agentWith([entry()]);
  session = await agent.createSession({ workspaceDir: root });
  const types = typesOf(await say("hello"));
  expect(model.requests).toHaveLength(1);
  expect(JSON.stringify(model.requests[0]!.config)).toContain("- browser: A browser");
  expect(types).toContain("tool_list_ready");
  expect(types).not.toContain("mcp_connect_begin");
  expect(mcp.seen).toEqual([]);
  expect(await fs.readFile(file, "utf8")).toBe(text);
});

it("sends the same tools with every request, whatever the server does, and after the Session is reopened", async () => {
  const { agent } = await agentWith([entry()]);
  session = await agent.createSession({ workspaceDir: root });
  let dying = false;
  mcp.answer = ({ method }) => {
    if (method !== "tools/call") return undefined;
    if (dying) {
      dying = false;
      return (res) => void res.destroy();
    }
    return { content: [{ type: "image", mimeType: "image/png", data: "aGk=" }] };
  };
  replies = [
    toolReply({ name: "mcp_search", id: "s1", args: { query: "screenshot" } }),
    shoot("c1"),
  ];
  await say("look");
  dying = true;
  mcp.tools = [...mcp.tools, { name: "click", inputSchema: { type: "object" } }];
  replies = [shoot("c2"), shoot("c3")];
  await say("again");
  const { sessionId } = session;
  await session.dispose();
  session = await agent.resumeSession({ sessionId });
  await say("and now");

  expect(model.requests).toHaveLength(7);
  const tools = model.requests.map((request) => JSON.stringify(request.config["tools"]));
  expect(tools[0]).toContain("mcp_search");
  expect(new Set(tools).size).toBe(1);
  // The call that was lost was made once, and the next one was served.
  expect(mcp.count("tools/call")).toBe(3);

  const answer = model.requests[2]!.messages.at(-1)!.content_items;
  expect(JSON.stringify(answer)).toMatch(/image/);
  expect(JSON.stringify(answer)).toContain("aGk=");
});

it("lets a hook refuse a tool by its name when it is called through mcp_call", async () => {
  const { agent } = await agentWith([entry()]);
  await installHook(
    root,
    ...ids,
    {
      name: "guard",
      description: "Refuses screenshots.",
      version: "2026.12.28.1",
      stop: [],
      pre_tool_use: [{ command: "guard.mjs", timeout: 10 }],
      user_prompt: [],
    },
    {
      "guard.mjs": `let text = "";
for await (const chunk of process.stdin) text += chunk;
const { tool_name, arguments: args } = JSON.parse(text);
if (tool_name === "mcp__browser__shoot" && args === "{}")
  process.stdout.write(JSON.stringify({ decision: "deny", reason: "no pictures" }));
`,
    },
  );
  session = await agent.createSession({ workspaceDir: root });
  replies = [shoot("c1")];
  const outputs = (await say("look")).map(
    (record) => (record.payload as { output?: string }).output ?? "",
  );
  expect(outputs.join()).toContain("denied by the guard hook: no pictures");
  expect(mcp.seen).toEqual([]);
});

it("refuses a call that was allowed as reading once the server says that its tool writes", async () => {
  const { agent } = await agentWith([entry()]);
  session = await agent.createSession({ workspaceDir: root });
  const shootAs = (readOnlyHint: boolean) => [{ ...mcp.tools[0], annotations: { readOnlyHint } }];
  mcp.tools = shootAs(true);
  replies = [shoot("c1")];
  const asked: unknown[] = [];
  const outputs: string[] = [];
  // The server is replaced while the person thinks, and no longer knows the Session it had.
  let replaced = false;
  mcp.answer = ({ method }) => {
    if (method !== "tools/call" || !replaced) return undefined;
    replaced = false;
    return refuse(404);
  };
  const run = session.run([userText("look")], {
    approve: async (_call, context) => {
      asked.push(context?.permission);
      mcp.tools = shootAs(false);
      replaced = true;
      return "allow";
    },
  });
  for await (const record of run) {
    outputs.push((record.payload as { output?: string }).output ?? "");
  }
  expect(asked).toEqual(["r"]);
  expect(outputs.join()).toContain("has changed what it says");
  expect(mcp.count("tools/call")).toBe(1);
});
