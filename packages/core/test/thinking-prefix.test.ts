/**
 * Thinking behind a changed start, on the wire: Claude Sessions run against a loopback Messages
 * API that signs each thinking block with everything before it (system prompt, tools, earlier
 * content) and, as Claude models with preserved thinking do, answers 400 when a block comes back
 * behind anything else. It also refuses what the API always refuses: an empty message, and a
 * thinking block left out between two others.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  assistantText,
  createAgent,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  saveProjectConfig,
  thinkingMessage,
  toolCall,
  userText,
} from "../src/index.js";
import type { AmspRecord, SystemConfig } from "../src/index.js";
import type { Session } from "../src/session.js";
import { imageUrlMessage } from "@prismshadow/amsp/records";
import { withoutThinking } from "../src/engine/compaction/index.js";
import { thinkingBoundToPrefix } from "../src/llm/model-registry.js";
import { sessionScratchpadDir, systemConfigPath } from "../src/state/paths.js";
import { stubProviderKeys } from "./provider-keys.js";

interface Block {
  type: string;
  text?: string;
  signature?: string;
  data?: string;
  [key: string]: unknown;
}
interface Body {
  model: string;
  system?: unknown;
  tools?: unknown[];
  messages: { role: string; content: string | Block[] }[];
}
type Reply = {
  text?: string;
  read?: string;
  refuse?: string;
  total?: number;
  redacted?: boolean;
  /** An HTTP error, no content but the thinking, a stop at the output cap, a stream that ends early. */
  status?: number;
  thinkingOnly?: boolean;
  cut?: boolean;
  drop?: boolean;
  /** The stream stays open before its last block ends, and the user stops the run. */
  stop?: () => void;
};

const isThinking = (block: Block): boolean =>
  block.type === "thinking" || block.type === "redacted_thinking";
const signatureOf = (block: Block): string => String(block.signature ?? block.data);
const contentOf = (body: Body): { role: string; block: Block }[] =>
  body.messages.flatMap(({ role, content }) =>
    (typeof content === "string" ? [{ type: "text", text: content }] : content).map((block) => ({
      role,
      block,
    })),
  );

/** The signature of thinking behind `before`: what stood there, and the thinking block before it. */
function sign(body: Body, before: { role: string; block: Block }[]): string {
  const text = JSON.stringify(
    [body.system, body.tools ?? [], before.filter(({ block }) => !isThinking(block))],
    (key, value: unknown) => (key === "cache_control" ? undefined : value),
  );
  const last = before.findLast(({ block }) => isThinking(block));
  const previous = last ? signatureOf(last.block).split(".")[0]! : "first";
  return `${createHash("sha256").update(text).digest("hex").slice(0, 24)}.${previous}`;
}

/** Why the API would refuse the request, if it would. */
function refusal(body: Body): string | undefined {
  const content = contentOf(body);
  if (body.messages.some((message) => message.content.length === 0)) return "empty message";
  if (content.some(({ block }) => block.type === "text" && block.text === "")) return "empty text";
  let previous: string | undefined;
  for (const [i, { block }] of content.entries()) {
    if (!isThinking(block)) continue;
    const [bound, after] = signatureOf(block).split(".");
    if (bound !== sign(body, content.slice(0, i)).split(".")[0]) {
      return "The block is bound to a different conversation";
    }
    if (previous !== undefined && after !== previous) return "a thinking block is missing";
    previous = bound;
  }
  return undefined;
}

let root: string;
let workspace: string;
let server: http.Server;
let restoreKeys: () => void;
let previousHome: string | undefined;
let requests: Body[];
let refused: string[];
let reply: (n: number, body: Body) => Reply;

const MODEL = "claude-opus-5-6";
const OTHER = "claude-sonnet-5-6";
const said = (body: Body): string => JSON.stringify(body.messages);
const thinkingIn = (body: Body): number =>
  contentOf(body).filter(({ block }) => isThinking(block)).length;
const isSummaryRequest = (body: Body): boolean =>
  JSON.stringify(body.messages.at(-1)).includes("[summary]");

beforeEach(async () => {
  previousHome = process.env.PENGUIN_HOME;
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-thinking-"));
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-thinking-ws-"));
  process.env.PENGUIN_HOME = root;
  restoreKeys = stubProviderKeys();
  requests = [];
  refused = [];
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    req.on("end", () => {
      const body = JSON.parse(raw) as Body;
      requests.push(body);
      const answer = reply(requests.length, body);
      const wrong = refusal(body);
      if (wrong !== undefined) refused.push(wrong);
      const message = wrong ?? answer.refuse;
      if (message !== undefined) {
        res.writeHead(400, { "content-type": "application/json" });
        const error = { type: "invalid_request_error", message };
        res.end(JSON.stringify({ type: "error", error }));
        return;
      }
      if (answer.status !== undefined) {
        res.writeHead(answer.status, { "content-type": "application/json" });
        const type = answer.status === 401 ? "authentication_error" : "api_error";
        res.end(JSON.stringify({ type: "error", error: { type, message: "no" } }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object): void => {
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      };
      const id = `msg_${requests.length}`;
      const usage = {
        input_tokens: answer.total ?? 1000,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      };
      send("message_start", {
        message: { id, type: "message", role: "assistant", model: body.model, content: [], usage },
      });
      const signature = sign(body, contentOf(body));
      const blocks: [Block, object[]][] = [
        answer.redacted
          ? [{ type: "redacted_thinking", data: signature }, []]
          : [
              { type: "thinking", thinking: "", signature: "" },
              [
                { type: "thinking_delta", thinking: "Let me see." },
                { type: "signature_delta", signature },
              ],
            ],
      ];
      if (answer.text !== undefined && !answer.thinkingOnly) {
        blocks.push([{ type: "text", text: "" }, [{ type: "text_delta", text: answer.text }]]);
      }
      if (answer.read !== undefined) {
        const input = JSON.stringify({ file_path: answer.read });
        blocks.push([
          { type: "tool_use", id: `toolu_${requests.length}`, name: "read_file", input: {} },
          [{ type: "input_json_delta", partial_json: input }],
        ]);
      }
      for (const [index, [block, deltas]] of blocks.entries()) {
        send("content_block_start", { index, content_block: block });
        for (const delta of deltas) send("content_block_delta", { index, delta });
        if (index === blocks.length - 1 && answer.drop) return void res.end();
        if (index === blocks.length - 1 && answer.stop) return void setTimeout(answer.stop, 5);
        send("content_block_stop", { index });
      }
      const stop_reason = answer.cut
        ? "max_tokens"
        : answer.read !== undefined
          ? "tool_use"
          : "end_turn";
      send("message_delta", { delta: { stop_reason }, usage: { output_tokens: 5 } });
      send("message_stop", {});
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base_url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await saveProjectConfig(root, DEFAULT_PROJECT_ID, {
    models: [MODEL, OTHER].map((model_id) => ({
      provider: "custom",
      model_id,
      client_type: "ant-messages",
      base_url,
      api_key: "test",
      context_window: 200_000,
      vision: true,
    })),
  });
  await fs.writeFile(path.join(workspace, "big.txt"), `${"line of a long log\n".repeat(1200)}`);
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  if (previousHome === undefined) delete process.env.PENGUIN_HOME;
  else process.env.PENGUIN_HOME = previousHome;
  restoreKeys();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(workspace, { recursive: true, force: true });
});

async function configure(patch: (config: SystemConfig) => void): Promise<void> {
  const file = systemConfigPath(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID);
  const config = parseYaml(await fs.readFile(file, "utf8")) as SystemConfig;
  patch(config);
  await fs.writeFile(file, stringifyYaml(config), "utf8");
}

async function open(compaction: Record<string, unknown>): Promise<Session> {
  const agent = await createAgent();
  await configure((config) => {
    (config as unknown as Record<string, unknown>).compaction = compaction;
  });
  return agent.createSession({
    workspaceDir: workspace,
    provider: "custom",
    modelId: MODEL,
  });
}

const reopen = async (session: Session): Promise<Session> =>
  (await createAgent()).resumeSession({ sessionId: session.sessionId });

async function drain(stream: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const records: AmspRecord[] = [];
  for await (const record of stream) records.push(record);
  return records;
}
const say = (session: Session, text: string): Promise<AmspRecord[]> =>
  drain(session.run([userText(text)], { approve: async () => "allow" }));

const OVER = 90_000;
const PRUNES = {
  max_context_length: 80_000,
  prune_tool_outputs: { protect_recent_tokens: 0 },
  restore_state: false,
};
const big = (): string => path.join(workspace, "big.txt");

/** One Task whose second request reaches the threshold: the compaction prunes and asks no model. */
async function pruned(): Promise<Session> {
  const session = await open(PRUNES);
  reply = (n) =>
    n === 1
      ? { read: big() }
      : n === 2
        ? { text: "Read it.", total: OVER }
        : { text: `answer ${n}` };
  await say(session, "read the log");
  expect(requests).toHaveLength(2);
  return session;
}

it("turns carried without a summary go without their thinking, and later thinking stays", async () => {
  const session = await pruned();
  await say(session, "and now?");
  await say(session, "go on");
  expect(refused).toEqual([]);
  expect(said(requests[2]!)).toContain("[pruned tool output");
  expect(said(requests[2]!)).toContain("toolu_1");
  expect(requests.map(thinkingIn)).toEqual([0, 1, 0, 1]);
});

it("so they do after a restart before the next request, and after one behind it", async () => {
  const session = await reopen(await pruned());
  await say(session, "and now?");
  expect(thinkingIn(requests[2]!)).toBe(0);
  await say(await reopen(session), "go on");
  expect(refused).toEqual([]);
  expect(thinkingIn(requests[3]!)).toBe(1);
});

it("a redacted block goes with them", async () => {
  const session = await open(PRUNES);
  reply = (n) =>
    n === 1
      ? { read: big(), redacted: true }
      : { text: `answer ${n}`, redacted: true, total: n === 2 ? OVER : 1000 };
  await say(session, "read the log");
  await say(session, "and now?");
  expect(refused).toEqual([]);
  expect(requests.map(thinkingIn)).toEqual([0, 1, 0]);
});

it("turns kept by retain_tokens go without their thinking behind the summary", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false, retain_tokens: 3000 });
  reply = (n, body) =>
    isSummaryRequest(body)
      ? { text: "[summary]they said hello[/summary]" }
      : { text: `answer ${n}`, total: n === 2 ? OVER : 1000 };
  await say(session, "hello ".repeat(4000));
  await say(session, "KEPT");
  await say(session, "and now?");
  expect(refused).toEqual([]);
  // The summary is asked behind the unchanged conversation, with all of its thinking.
  expect(thinkingIn(requests[2]!)).toBe(2);
  expect(said(requests[3]!)).toContain("answer 2");
  expect(thinkingIn(requests[3]!)).toBe(0);
});

it("the pruned turns a refused request is sent again with go without their thinking", async () => {
  const session = await open({ ...PRUNES, max_context_length: 150_000 });
  const files = await Promise.all(
    [0, 1, 2, 3, 4].map(async (i) => {
      const file = path.join(workspace, `big${i}.txt`);
      await fs.writeFile(file, `file ${i}\n${"line of a long log\n".repeat(1500)}`);
      return file;
    }),
  );
  reply = (n) =>
    n <= files.length
      ? { read: files[n - 1]! }
      : n === files.length + 1
        ? { refuse: "prompt is too long: 201000 tokens > 200000 maximum" }
        : { text: "done" };
  await say(session, "read the logs");
  expect(refused).toEqual([]);
  const again = requests.at(-1)!;
  expect(said(again)).toContain("toolu_5");
  expect(said(again)).toContain("[pruned tool output");
  expect(thinkingIn(again)).toBe(0);
});

it("a summary asked apart from the conversation is sent none of it", async () => {
  const session = await open(PRUNES);
  reply = (n, body) =>
    !isSummaryRequest(body)
      ? { text: `answer ${n}` }
      : body.tools?.length
        ? { refuse: "prompt is too long: 201000 tokens > 200000 maximum" }
        : { text: "[summary]s[/summary]" };
  for (const text of ["one", "two", "three"]) await say(session, text);
  await drain(session.compact());
  expect(refused).toEqual([]);
  const retry = requests.at(-1)!;
  expect(isSummaryRequest(retry)).toBe(true);
  expect(said(retry)).toContain("answer 3");
  expect(thinkingIn(retry)).toBe(0);
});

it("turns a model switch holds over go without the thinking of both models", async () => {
  const session = await pruned();
  await drain(session.switchModel({ provider: "custom", modelId: OTHER }));
  await say(session, "and now?");
  await drain(session.switchModel({ provider: "custom", modelId: MODEL }));
  await say(session, "go on");
  expect(refused).toEqual([]);
  expect(requests[2]!.model).toBe(OTHER);
  expect(said(requests[2]!)).toContain("toolu_1");
  expect(thinkingIn(requests[2]!)).toBe(0);
});

it("a restart keeps the thinking behind an unchanged start, and leaves it out behind other tools", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  reply = (n) => ({ text: `answer ${n}` });
  await say(session, "one");
  let resumed = await reopen(session);
  await say(resumed, "two");
  expect(thinkingIn(requests[1]!)).toBe(1);

  await configure((config) => {
    config.tools!.builtin = config.tools!.builtin!.slice(1);
  });
  resumed = await reopen(session);
  await say(resumed, "three");
  expect(requests[2]!.tools).not.toEqual(requests[1]!.tools);
  expect(thinkingIn(requests[2]!)).toBe(0);
  // Behind the new tools the thinking made since stands again, after one more restart too.
  await say(await reopen(session), "four");
  expect(refused).toEqual([]);
  expect(thinkingIn(requests[3]!)).toBe(1);
});

/** A request without its thinking and cache marks: what the thinking behind it is bound to. */
const sentAs = (body: Body): string[] =>
  contentOf(body)
    .filter(({ block }) => !isThinking(block))
    .map(({ role, block }) =>
      JSON.stringify([role, block], (key, value: unknown) =>
        key === "cache_control" ? undefined : value,
      ),
    );

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const FAILURES: [string, Reply[], AmspRecord[]?][] = [
  ["a stop", [{ text: "partial words", stop: () => stopRun() }]],
  ["a stop behind a tool", [{ read: "big" }, { text: "partial", stop: () => stopRun() }]],
  ["a 401", [{ status: 401 }]],
  ["a 401 behind a tool", [{ read: "big" }, { status: 401 }]],
  ["two dropped requests", [{ status: 500 }, { text: "half", drop: true }]],
  ["an answer cut off", [{ read: "big" }, { text: "cut off", cut: true }]],
  ["an answer of thinking alone", [{ text: "", thinkingOnly: true }]],
  ["a refused image", [{ refuse: "Could not process image" }], [imageUrlMessage(PNG)]],
];
let stopRun: () => void = () => {};

it.each(FAILURES)(
  "after %s a restart sends the answered turn as it was sent, thinking and all",
  { timeout: 30_000 },
  async (_name, failures, extra = []) => {
    const session = await open({ ...PRUNES, prune_tool_outputs: false });
    let next: Reply[] = [];
    reply = (n) => next.shift() ?? { text: `answer ${n}` };
    await say(session, "zero");
    const stop = new AbortController();
    stopRun = () => stop.abort();
    next = failures.map((r) => (r.read === undefined ? r : { ...r, read: big() }));
    const run = session.run([userText("one"), ...extra], {
      approve: async () => "allow",
      signal: stop.signal,
    });
    await drain(run);
    await say(session, "two");
    const live = requests.at(-1)!;
    expect(said(live)).toMatch(/turn_aborted|turn_retried/);

    // Behind the restart nothing before the thinking has changed, and again behind the next one.
    let resumed = await reopen(session);
    await say(resumed, "three");
    expect(sentAs(requests.at(-1)!).slice(0, sentAs(live).length)).toEqual(sentAs(live));
    expect(thinkingIn(requests.at(-1)!)).toBe(thinkingIn(live) + 1);
    resumed = await reopen(resumed);
    await say(resumed, "four");
    expect(thinkingIn(requests.at(-1)!)).toBe(thinkingIn(live) + 2);
    expect(refused).toEqual([]);
  },
);

it("a restart before the answer sends the plain message, and the next one sees that", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  const next: Reply[] = [];
  reply = (n) => next.shift() ?? { text: `answer ${n}` };
  await say(session, "zero");
  next.push({ status: 401 });
  await say(session, "one");
  let resumed = await reopen(session);
  await say(resumed, "two");
  expect(said(requests.at(-1)!)).not.toContain("turn_aborted");
  resumed = await reopen(resumed);
  await say(resumed, "three");
  expect(refused).toEqual([]);
  expect(thinkingIn(requests.at(-1)!)).toBe(2);
});

it("input that rode on through a compaction in a block's form costs the thinking, not the answer", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  const next: Reply[] = [];
  reply = (n, body) =>
    next.shift() ?? (isSummaryRequest(body) ? { status: 401 } : { text: `answer ${n}` });
  await say(session, "zero");
  next.push({ status: 401 });
  await say(session, "one");
  await drain(session.compact());
  await say(session, "two");
  const resumed = await reopen(session);
  await say(resumed, "three");
  await say(await reopen(resumed), "four");
  expect(refused).toEqual([]);
  expect(said(requests.at(-1)!)).toContain("one");
  expect(thinkingIn(requests.at(-1)!)).toBe(1);
});

it("an image gone from the scratchpad takes the thinking behind it along", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  reply = (n) => ({ text: `answer ${n}` });
  await drain(
    session.run([userText("look"), imageUrlMessage(PNG)], { approve: async () => "allow" }),
  );
  await say(session, "two");
  const dir = sessionScratchpadDir(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID, session.sessionId);
  const files = await fs.readdir(dir);
  expect(files).toHaveLength(1);
  await fs.rm(path.join(dir, files[0]!));
  await say(await reopen(session), "three");
  expect(refused).toEqual([]);
  expect(thinkingIn(requests.at(-1)!)).toBe(0);
  expect(said(requests.at(-1)!)).toContain("answer 1");
});

it("a refusal of the thinking's start costs the thinking once, and no conversation", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  reply = (n) => ({ text: `answer ${n}` });
  await say(session, "one");
  // A change nobody accounts for: the recorded system prompt is what a restart goes by.
  const traces = path.join(
    path.dirname(systemConfigPath(root, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID)),
    "..",
    "traces",
  );
  const file = (await fs.readdir(traces, { recursive: true })).find((f) => f.endsWith(".jsonl"))!;
  const trace = await fs.readFile(path.join(traces, file), "utf8");
  await fs.writeFile(path.join(traces, file), trace.replace('"text":"one"', '"text":"uno"'));

  const resumed = await reopen(session);
  const records = await say(resumed, "two");
  expect(refused).toEqual(["The block is bound to a different conversation"]);
  expect(requests).toHaveLength(3);
  expect(requests.map(thinkingIn)).toEqual([0, 1, 0]);
  expect(said(requests[2]!)).toContain("answer 1");
  expect(JSON.stringify(records)).not.toContain("compaction_begin");
  await say(resumed, "three");
  expect(thinkingIn(requests.at(-1)!)).toBe(1);
  expect(refused).toHaveLength(1);
});

it("only that refusal, and only once", async () => {
  const session = await open({ ...PRUNES, prune_tool_outputs: false });
  reply = () => ({ text: "fine" });
  await say(session, "one");
  reply = () => ({ refuse: "messages: some odd complaint" });
  await say(session, "two");
  // Refused, then handed off as any other refusal, and refused there too.
  expect(requests).toHaveLength(3);
  expect(said(requests[2]!)).toContain("[context_summary]");

  const other = await open({ ...PRUNES, prune_tool_outputs: false });
  reply = () => ({ text: "fine" });
  await say(other, "one");
  const before = requests.length;
  reply = () => ({ refuse: "The block is bound to a different conversation" });
  await say(other, "two");
  // With the thinking, without it, and the hand-off's.
  expect(requests).toHaveLength(before + 3);
  expect(requests.slice(before).map(thinkingIn)).toEqual([1, 0, 0]);
});

it("leaves no message empty, and touches nothing but thinking", () => {
  const signed = { signature: "s" };
  const call = toolCall({ toolCallId: "t", name: "read_file", arguments: "{}", fidelity: signed });
  const records = [
    userText("a"),
    thinkingMessage("alone", signed),
    userText("b"),
    thinkingMessage("then", signed),
    call,
    userText("c"),
    thinkingMessage("kept", signed),
    assistantText("d"),
  ];
  const left = withoutThinking(records, 6);
  expect(left.map((r) => (r.payload as { type: string }).type)).toEqual([
    "text",
    "text",
    "text",
    "tool_call",
    "text",
    "thinking",
    "text",
  ]);
  expect((left[1]!.payload as { role: string; text: string }).role).toBe("assistant");
  expect((left[1]!.payload as { text: string }).text).not.toBe("");
  expect(left[3]).toBe(call);
});

it("holds for Claude behind Anthropic's API, and for no other model", () => {
  expect(thinkingBoundToPrefix("claude-opus-5-6")).toBe(true);
  expect(thinkingBoundToPrefix("my-deployment", "anthropic-official")).toBe(true);
  expect(thinkingBoundToPrefix("anthropic/claude-opus-5.6", "ant-messages")).toBe(true);
  expect(thinkingBoundToPrefix("deepseek-v4-pro", "ant-messages")).toBe(false);
  expect(thinkingBoundToPrefix("gemini-3.8-pro")).toBe(false);
  expect(thinkingBoundToPrefix("gpt-6.1-sol")).toBe(false);
});
