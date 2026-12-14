/**
 * A row on an opt-in client (Chat Completions) sends no thinking level until it is opted in.
 *
 * Many Chat Completions endpoints reject `reasoning_effort`, so a level stored for such a row
 * before the client could send one — an Agent's, a Session's pin, a Project default, all ignored
 * on the wire until now — must not start going out. The boundary is the real one: the Chat
 * Completions request the routed client posts to a loopback endpoint.
 *
 * - Given an LLM built with `withholdThinking`, a default of `high` and a Session pin of `max`,
 *   when a request runs, then its body carries no thinking parameter and its `request_begin`
 *   records no level.
 * - Given the same row opted in (no `withholdThinking`), when MMSP can send a level on Chat
 *   Completions, then the body carries one — the first case is not vacuous.
 */
import { createServer } from "node:http";
import type { Server } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import * as mmsp from "@prismshadow/mmsp";
import {
  ContextEngine,
  Environment,
  GenerativeModel,
  userText,
  type AmspRecord,
} from "@prismshadow/penguin-core";

const THINKING_KEYS = ["reasoning_effort", "reasoning", "thinking", "enable_thinking"];

let server: Server;
let baseUrl: string;
let bodies: Record<string, unknown>[];
let workspace: string;

beforeEach(async () => {
  bodies = [];
  workspace = await mkdtemp(path.join(tmpdir(), "thinking-opt-in-"));
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
      const chunk = (choice: Record<string, unknown>, usage?: Record<string, number>) =>
        `data: ${JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          created: 0,
          model: "my-chat-model",
          choices: [choice],
          ...(usage ? { usage } : {}),
        })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        chunk({ index: 0, delta: { role: "assistant", content: "Hello." }, finish_reason: null }),
      );
      res.write(
        chunk(
          { index: 0, delta: {}, finish_reason: "stop" },
          { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        ),
      );
      res.end("data: [DONE]\n\n");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
});

afterEach(async () => {
  server.close();
  await rm(workspace, { recursive: true, force: true });
});

/** Runs one request on a Chat Completions row; returns what `request_begin` recorded. */
async function runOnce(withholdThinking: boolean): Promise<(string | null)[]> {
  const llm = new GenerativeModel({
    modelId: "my-chat-model",
    clientType: "openai-chat",
    baseUrl,
    apiKey: "sk-test",
    tools: [],
    thinkingLevel: "high",
    ...(withholdThinking ? { withholdThinking: true } : {}),
  });
  const environment = new Environment({
    workspaceDir: workspace,
    toolConfig: { customTools: [], mcpServers: [] },
  });
  const engine = new ContextEngine({ llm, environment, maxTurns: 1 });
  engine.setThinkingLevel("max");
  const records: AmspRecord[] = [];
  for await (const record of engine.run([userText("Hi")], { approve: async () => "allow" })) {
    records.push(record);
  }
  return records
    .filter((r) => (r.payload as { type?: string }).type === "request_begin")
    .map((r) => (r.payload as { thinking_level?: string }).thinking_level ?? null);
}

it("sends and records no thinking level on a row that is not opted in, whatever is stored", async () => {
  const recorded = await runOnce(true);
  expect(bodies).toHaveLength(1);
  expect(THINKING_KEYS.filter((key) => key in bodies[0]!)).toEqual([]);
  expect(recorded).toEqual([null]);
});

// MMSP before per-row Chat Completions levels sends nothing on this client at all.
const sendsOnChat =
  ((
    mmsp as unknown as {
      thinkingInfo?: (m: string, c: string) => { levels: string[] } | undefined;
    }
  ).thinkingInfo?.("my-chat-model", "openai-chat")?.levels.length ?? 0) > 0;

it.skipIf(!sendsOnChat)("sends the level once the row is opted in", async () => {
  const recorded = await runOnce(false);
  expect(THINKING_KEYS.filter((key) => key in bodies[0]!)).not.toEqual([]);
  expect(recorded).toEqual(["max"]);
});
