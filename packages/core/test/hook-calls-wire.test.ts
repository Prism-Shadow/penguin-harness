/**
 * What a provider is sent after a stop hook answered in the model's place. The boundary is the
 * real one: the body each routed client posts to a loopback endpoint.
 *
 * A hook's tool calls are no calls of the model. Providers may refuse a call without the
 * signature or the reasoning only their own model gives it, and a model copies the calls it finds
 * in its history, so they go out as notes on the user's side.
 */
import { createServer } from "node:http";
import type { Server } from "node:http";
import { once } from "node:events";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assistantText, GenerativeModel, toolCallOutput, userText } from "../src/index.js";
import type { AmspRecord } from "../src/index.js";
import { ScriptedLLM } from "../src/engine/scripted-reply.js";

let server: Server;
let baseUrl: string;
let bodies: string[];
/** The status of the next answers; 200 streams "Hello." as Chat Completions does. */
let statuses: number[];

beforeEach(async () => {
  bodies = [];
  statuses = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      bodies.push(Buffer.concat(chunks).toString("utf8"));
      const status = statuses.shift() ?? 200;
      if (status !== 200) {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "no" } }));
        return;
      }
      const chunk = (choice: object, usage?: object) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [choice], ...(usage ? { usage } : {}) })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(chunk({ index: 0, delta: { role: "assistant", content: "Hello." } }));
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
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(() => void server.close());

const modelOf = (modelId = "my-chat-model", clientType = "openai-chat") =>
  new GenerativeModel({ modelId, clientType, baseUrl, apiKey: "sk-test", tools: [] });

/** One request of the model; the loopback keeps what it was sent. */
async function ask(model: GenerativeModel, newMessages: AmspRecord[]): Promise<void> {
  for await (const _ of model.streamGenerate({ newMessages })) void _;
}

/** Plays a reply of a hook as the engine does; returns the records and the outputs no reply followed. */
async function play(
  model: GenerativeModel,
  reply: ConstructorParameters<typeof ScriptedLLM>[0],
  input: AmspRecord[] = [],
  between: AmspRecord[] = [],
): Promise<{ records: AmspRecord[]; open: AmspRecord[] }> {
  const scripted = new ScriptedLLM(reply, model);
  const records: AmspRecord[] = [];
  let next = input;
  while (scripted.left > 0) {
    const said: AmspRecord[] = [];
    for await (const record of scripted.streamGenerate({ newMessages: next })) {
      if (!/^partial_/.test((record.payload as { type: string }).type)) said.push(record);
    }
    records.push(...next, ...said);
    next = said.flatMap((record) => {
      const p = record.payload as { type?: string; tool_call_id?: string; arguments?: string };
      return p.type === "tool_call"
        ? [
            toolCallOutput({
              output: `started ${JSON.parse(p.arguments!).name}`,
              toolCallId: p.tool_call_id!,
              status: "completed",
            }),
          ]
        : [];
    });
    if (next.length > 0) next.push(...between.splice(0));
  }
  return { records, open: next };
}

const start = (name: string) => ({ name: "start", arguments: { name } });
type ChatMessage = { role: string; content: unknown; tool_calls?: unknown };
const messages = (body = bodies.at(-1)!) =>
  (JSON.parse(body) as { messages: ChatMessage[] }).messages;

describe("a request after a turn a hook wrote", () => {
  it.each([
    ["claude-haiku-5-5", "anthropic-official"],
    ["gemini-3.8-flash", "google-official"],
    ["gemini-3.8-flash", "google-genai"],
    ["gpt-6-luna", "openai-official"],
    ["my-chat-model", "openai-chat"],
  ])("holds no tool call for %s on %s, only what it did and said", async (id, client) => {
    const model = modelOf(id, client);
    model.setHistory([userText("go"), assistantText("On it.")]);
    await play(model, { calls: [start("a"), start("b")], text: "Both are on." });
    statuses = Array(5).fill(400);
    await ask(model, [userText("What did you start?")]);
    const body = bodies[0]!;
    expect(body).not.toMatch(
      /hookcall_|"(tool_use|tool_result|tool_calls|tool_call_id|function_call|functionCall|function_result|function_call_output|functionResponse)"/,
    );
    for (const part of ["On it.", "started a", "started b", "Both are on.", "What did you start?"])
      expect(body.split(part)).toHaveLength(2);
    expect(body.indexOf("started b")).toBeLessThan(body.indexOf("Both are on."));
  });

  it("tells the model that the calls were not its own, and keeps the hook's words as said", async () => {
    const model = modelOf();
    model.setHistory([userText("go"), assistantText("On it.")]);
    await play(model, { calls: [start("a")], text: "It is on." });
    await ask(model, [userText("and now?")]);
    expect(messages().map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
    ]);
    const note = JSON.stringify(messages()[2]!.content);
    expect(note).toContain("not you");
    expect(note).toContain("start");
    expect(JSON.stringify(messages()[3]!.content)).toContain("It is on.");
  });

  it.each<[string, Parameters<typeof play>[1], AmspRecord[], AmspRecord[]]>([
    ["calls and a text", { calls: [start("a")], text: "It is on." }, [], []],
    ["a text alone", { text: "It is on." }, [userText("[done]", "harness")], []],
    ["calls without a text", { calls: [start("a")] }, [userText("[done]", "harness")], []],
    [
      "a message the user sent in between",
      { calls: [start("a")], text: "It is on." },
      [],
      [userText("and b?")],
    ],
  ])("is the same live and after a resume: %s", async (_, reply, input, between) => {
    const before = [userText("go"), assistantText("On it.")];
    const live = modelOf();
    live.setHistory(before);
    const { records, open } = await play(live, reply, input, between);
    await ask(live, [...open, userText("and now?")]);
    const resumed = modelOf();
    resumed.setHistory([...before, ...records]);
    await ask(resumed, [...open, userText("and now?")]);
    expect(messages(bodies[1])).toEqual(messages(bodies[0]));
    const roles = messages().map((m) => m.role);
    expect(roles.every((role, i) => role !== roles[i - 1])).toBe(true);
  });

  it("only ever adds to what was sent before, also when a request had to be repeated", async () => {
    const model = modelOf();
    await ask(model, [userText("go")]);
    const { open } = await play(model, { calls: [start("a")] }, [userText("[done]", "harness")]);
    statuses = [400];
    await ask(model, [...open, userText("and now?")]);
    await ask(model, [...open, userText("and now?")]);
    expect(messages(bodies[2])).toEqual(messages(bodies[1]));
    await play(model, { text: "It is over." }, [userText("[done]", "harness")]);
    await ask(model, [userText("thanks")]);
    const [first, , second, third] = bodies.map((body) => messages(body));
    expect(second!.slice(0, first!.length)).toEqual(first);
    expect(third!.slice(0, second!.length)).toEqual(second);
    expect(JSON.stringify(third)).toContain("It is over.");
  });
});
