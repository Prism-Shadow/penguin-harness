/**
 * Stopping a subagent and giving it a new prompt in one `input_subagent` call, from a Session
 * that does not drive the subagent itself. Real Sessions over a scripted model.
 *
 * - Given a subagent working for its parent, when another Session of the Project redirects it,
 *   then its run stops and the new prompt runs.
 * - Given the parent's settings were saved while the subagent works, the same holds.
 * - Given a subagent working on a message a person sent it in its own Session, when its parent
 *   redirects it, the same holds.
 */
import type { AmspRecord } from "@prismshadow/penguin-core";
import { afterEach, beforeEach, expect, it } from "vitest";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspReply, MmspServer } from "./fixtures/mmsp-server.js";

const PROJECT = "/api/projects/default_project";
const TIMEOUT_MS = 10_000;
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const usage = {
  prompt_tokens: text(4),
  cached_tokens: text(0),
  response_tokens: text(4),
  thoughts_tokens: text(0),
};

const toolCall = (id: string, name: string, args: Record<string, unknown>): MmspReply => ({
  events: [
    {
      role: "assistant",
      event_type: "delta",
      content_items: [
        { type: "tool_call.done", name, tool_call_id: id, arguments: JSON.stringify(args) },
      ],
      usage_metadata: null,
      finish_reason: null,
    },
    {
      role: "assistant",
      event_type: "stop",
      content_items: [],
      usage_metadata: usage,
      finish_reason: "tool_call",
    },
  ],
});

let t: TestApp;
let client: ReturnType<typeof apiClient>;
let model: MmspServer;
/** The tool call each message to a Session leads its model to; every other text gets a reply. */
let calls: Map<string, MmspReply>;

beforeEach(async () => {
  calls = new Map();
  model = await startMmspServer((request) => {
    const said = request.messages.at(-1)!.content_items.map((item) => item.text ?? "");
    // A stopped message is sent again ahead of the next one, so the last one tells.
    if (said.at(-1)!.trim().startsWith("WORK ON")) return { hang: true };
    const call = said.map((line) => calls.get(line.trim())).find((reply) => reply);
    return call ?? textReply(`Answer to: ${said.join(" ").trim()}`, usage);
  });
  t = await createTestApp({ durableDatabase: true });
  client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  await saveSettings("first-key");
});
afterEach(async () => {
  await t.cleanup();
  await model.close();
});

async function saveSettings(apiKey: string): Promise<void> {
  const row = { provider: "custom", modelId: "test-model", contextWindow: 100_000 };
  const res = await client.put(PROJECT + "/models", {
    providers: { custom: { clientType: "mmsp", baseUrl: model.baseUrl, apiKey } },
    models: [row],
    defaultModel: row,
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

async function newSession(): Promise<string> {
  const res = await client.post(PROJECT + "/agents/default_agent/sessions", {
    approvalMode: "allow-all",
  });
  return ((await res.json()) as { session: { sessionId: string } }).session.sessionId;
}

async function send(sessionId: string, input: string): Promise<void> {
  const res = await client.post(`/api/sessions/${sessionId}/tasks`, {
    input: [{ type: "text", text: input }],
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
}

const said = async (sessionId: string, field: "text" | "output"): Promise<string[]> =>
  (await t.deps.traceService.readMessages("default_project", "default_agent", sessionId))
    .filter((record: AmspRecord) => !record.origin?.length)
    .map((record) => (record.payload as { text?: string; output?: string })[field])
    .filter((value) => value !== undefined);

/** Has the model of `sessionId` make one tool call, and answers with the call's result. */
async function callTool(
  sessionId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const key = `${name} from ${sessionId} ${(await said(sessionId, "output")).length}`;
  calls.set(key, toolCall(key.replaceAll(" ", "_"), name, args));
  await send(sessionId, key);
  const answered = async () =>
    (await said(sessionId, "text")).some((line) => line.startsWith("Answer to:"));
  await expect.poll(answered, { timeout: TIMEOUT_MS }).toBe(true);
  await expect.poll(() => t.deps.manager.statusOf(sessionId), { timeout: TIMEOUT_MS }).toBe("idle");
  return (await said(sessionId, "output")).at(-1)!;
}

/** A parent and the subagent it started in the background. */
async function launch(prompt: string): Promise<{ parent: string; child: string }> {
  const parent = await newSession();
  await callTool(parent, "run_subagent", { prompt, run_in_background: true });
  return { parent, child: t.deps.manager.subagentsOf(parent)[0]!.sessionId };
}

/** The redirect was carried out: no refusal in its result, and the child answered the prompt. */
async function expectRedirected(result: string, child: string): Promise<void> {
  expect(result).toContain("[subagent current run aborted]");
  expect(result).not.toContain("error");
  await expect
    .poll(() => said(child, "text"), { timeout: TIMEOUT_MS })
    .toContainEqual(expect.stringMatching(/^Answer to: .*READ THE TESTS$/s));
}

const redirect = (child: string) => ({ subagent_id: child, abort: true, prompt: "READ THE TESTS" });

it.each([0, 1])(
  "another Session redirects a subagent that works for its parent (settings saved %i times)",
  async (saves) => {
    const { parent, child } = await launch("WORK ON THE NOTES");
    await expect.poll(() => said(child, "text")).toContain("WORK ON THE NOTES");
    if (saves > 0) {
      await saveSettings("second-key");
      await t.deps.manager.preload(parent);
    }
    const result = await callTool(await newSession(), "input_subagent", redirect(child));
    await expectRedirected(result, child);
  },
);

it("a parent redirects its subagent while that works on a message a person sent it", async () => {
  const { parent, child } = await launch("LIST THE NOTES");
  await expect.poll(() => t.deps.manager.statusOf(child), { timeout: TIMEOUT_MS }).toBe("idle");
  await expect.poll(() => t.deps.manager.statusOf(parent), { timeout: TIMEOUT_MS }).toBe("idle");
  await send(child, "WORK ON THE NOTES");
  await expect.poll(() => said(child, "text")).toContain("WORK ON THE NOTES");
  const result = await callTool(parent, "input_subagent", redirect(child));
  await expectRedirected(result, child);
});
