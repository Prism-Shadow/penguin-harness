/**
 * The end of background work reaches the parent after a save has replaced its runtime.
 *
 * A save that changes what a runtime was built with (a model's or a provider's settings, the hook
 * switch, a reset, a plugin) has the next Task of an idle Session run on a new runtime. Background
 * work of the old one goes on there.
 *
 * - Given work that ends after such a save and a Task on the new runtime, then the idle parent is
 *   woken by its report, once: a subagent that completes, fails or is stopped, a command that
 *   finishes.
 * - The same for every kind of save, for two saves with a Task after each, and after a hot push.
 * - Given that the parent is in a Task by then, its next request carries the report.
 * - Given that nothing ran between the save and the end of the work, then the Task the report starts
 *   goes out with the saved settings.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspReply, MmspServer } from "./fixtures/mmsp-server.js";

vi.setConfig({ testTimeout: 45_000 });

const PROJECT = "/api/projects/default_project";
const AGENT = PROJECT + "/agents/default_agent";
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
let parent: string;
/** What the parent's model answers to a user text, by that text; anything else gets "Done". */
let script: Map<string, () => MmspReply | Promise<MmspReply>>;
/** Ends the child's one request. */
let answerChild: (reply: MmspReply) => void;
let commandEnds: string;

const manager = async (): Promise<SessionManager> =>
  (await t.deps.hmr.ensure()).api
    .business()!
    .api<SessionManager>("SessionRuntimeModule", "Sessions");
const records = async (): Promise<Record<string, unknown>[]> =>
  (await t.deps.traceService.readMessages("default_project", "default_agent", parent))
    .filter((record: AmspRecord) => !record.origin?.length)
    .map((record) => record.payload as object as Record<string, unknown>);
/** The reports the parent was sent, as its Trace holds them. */
const reports = async () =>
  (await records())
    .filter((p) => p.type === "text" && p.role === "user")
    .map((p) => parseBackgroundTaskDoneMessage(p.text as string)?.done)
    .filter((done) => done !== undefined)
    .map((done) => [done!.kind, done!.status]);
const idle = () =>
  expect.poll(async () => (await manager()).statusOf(parent), { timeout: 10_000 }).toBe("idle");

async function send(input: string): Promise<void> {
  const res = await client.post(`/api/sessions/${parent}/tasks`, {
    input: [{ type: "text", text: input }],
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
}
/** One Task of the parent, from its input to its last answer. */
async function task(input: string): Promise<void> {
  await send(input);
  await expect
    .poll(async () => (await records()).some((p) => p.role === "user" && p.text === input))
    .toBe(true);
  await idle();
}

async function saveModels(apiKey: string): Promise<void> {
  const row = { provider: "custom", modelId: "test-model", contextWindow: 100_000 };
  const res = await client.put(PROJECT + "/models", {
    providers: { custom: { clientType: "mmsp", baseUrl: model.baseUrl, apiKey } },
    models: [row],
    defaultModel: row,
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

/** The background work of the parent: how it is started, and how it ends. */
const WORK = {
  "a subagent completes": {
    launch: () => toolCall("work", "run_subagent", { prompt: "CHILD", run_in_background: true }),
    end: () => answerChild(textReply("The answer", usage)),
    report: ["subagent", "completed"],
  },
  "a subagent fails": {
    launch: () => toolCall("work", "run_subagent", { prompt: "CHILD", run_in_background: true }),
    end: () =>
      answerChild({ events: [], error: { type: "invalid_request", message: "no", status: 400 } }),
    report: ["subagent", "failed"],
  },
  "a subagent is stopped": {
    launch: () => toolCall("work", "run_subagent", { prompt: "CHILD", run_in_background: true }),
    end: async () => {
      const [child] = (await manager()).subagentsOf(parent);
      const url = `/api/sessions/${parent}/subagents/${child!.sessionId}/abort`;
      expect((await client.post(url, {})).status).toBe(202);
    },
    report: ["subagent", "stopped"],
  },
  "a command finishes": {
    launch: () => {
      const wait = `const t=setInterval(()=>require("fs").existsSync(process.argv[1])&&clearInterval(t),20)`;
      const cmd = `node -e '${wait}' "${commandEnds}"`;
      return toolCall("work", "exec_command", { cmd, run_in_background: true });
    },
    end: () => fs.writeFile(commandEnds, ""),
    report: ["command", "completed"],
  },
} as const;
type Work = (typeof WORK)[keyof typeof WORK];

/** Has the parent start the work; it is idle again, and the work goes on, when this returns. */
async function launch(work: Work): Promise<void> {
  script.set("LAUNCH", work.launch);
  await task("LAUNCH");
  await expect
    .poll(async () => {
      const m = await manager();
      return m.subagentsOf(parent).some((c) => c.running) || m.listProcesses(parent).length > 0;
    })
    .toBe(true);
}

/** The report arrived, started a Task by itself, and no later Task brings a second one. */
async function expectReportedOnce(work: Work): Promise<void> {
  await expect.poll(reports, { timeout: 10_000 }).toEqual([work.report]);
  await expect.poll(async () => (await records()).some((p) => p.text === "Noted")).toBe(true);
  await idle();
  await task("ANYTHING ELSE");
  expect(await reports()).toEqual([work.report]);
}

beforeEach(async () => {
  script = new Map();
  const childAnswered = new Promise<MmspReply>((resolve) => (answerChild = resolve));
  model = await startMmspServer((request) => {
    const last = request.messages.at(-1)!.content_items.map((item) => item.text ?? "");
    const said = last.join(" ").trim();
    if (said === "CHILD") return childAnswered;
    if (said.includes("background_task_done")) return textReply("Noted", usage);
    return script.get(said)?.() ?? textReply("Done", usage);
  });
  t = await createTestApp();
  commandEnds = path.join(t.root, "command-ends");
  client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  await saveModels("first-key");
  const created = await client.post(AGENT + "/sessions", { approvalMode: "allow-all" });
  expect(created.status, await created.clone().text()).toBe(201);
  parent = ((await created.json()) as { session: { sessionId: string } }).session.sessionId;
});
afterEach(async () => {
  answerChild(textReply("", usage));
  await t.cleanup();
  await model.close();
});

it.each(Object.entries(WORK))("%s after the model settings were saved", async (_name, work) => {
  await launch(work);
  await saveModels("second-key");
  await task("ON THE NEW RUNTIME");
  expect(JSON.stringify(model.requests.at(-1)!.headers)).toContain("second-key");

  await work.end();
  await expectReportedOnce(work);
});

const ok = async (res: Response | Promise<Response>) =>
  expect((await res).status).toBeLessThan(300);
const SAVES: Record<string, () => Promise<unknown>> = {
  "the hook switch": () =>
    ok(client.put(AGENT + "/config", { config: { hooks: { enabled: false } } })),
  "a reset of the Agent's settings": () => ok(client.post(AGENT + "/config/reset", {})),
  "a plugin installed": () => ok(client.post(AGENT + "/plugins", { names: ["plan"] })),
  "a plugin removed": () => ok(client.delete(AGENT + "/plugins/plan")),
  "an edit of the Project's file": async () => {
    const file = path.join(t.root, "projects/default_project/.project_config.toml");
    const edited = (await fs.readFile(file, "utf8")).replace("first-key", "second-key");
    await fs.writeFile(file, edited);
  },
  "two saves, each with a Task": async () => {
    await saveModels("second-key");
    await task("BETWEEN THE SAVES");
    await saveModels("third-key");
  },
};
it.each(Object.entries(SAVES))("a command finishes after %s", async (name, save) => {
  if (name === "a plugin removed") await SAVES["a plugin installed"]!();
  await launch(WORK["a command finishes"]);
  await save();
  await task("ON THE NEW RUNTIME");
  await WORK["a command finishes"].end();
  await expectReportedOnce(WORK["a command finishes"]);
});

it.each(["with", "without"])(
  "a command finishes after a hot push, %s a save before it",
  async (how) => {
    await launch(WORK["a command finishes"]);
    if (how === "with") {
      await saveModels("second-key");
      await task("ON THE NEW RUNTIME");
    }
    expect(await t.reload()).toBe(true);
    await WORK["a command finishes"].end();
    await expectReportedOnce(WORK["a command finishes"]);
  },
);

it("a parent that is in a Task by then has the report in its next request", async () => {
  const work = WORK["a subagent completes"];
  await launch(work);
  await saveModels("second-key");
  let proceed!: () => void;
  const held = new Promise<void>((resolve) => (proceed = resolve));
  script.set("BUSY", async () => {
    await held;
    return textReply("Done", usage);
  });
  await send("BUSY");
  await expect.poll(() => JSON.stringify(model.requests.at(-1)!.messages)).toContain("BUSY");
  work.end();
  await expect
    .poll(async () => (await manager()).subagentsOf(parent).some((c) => c.running))
    .toBe(false);
  expect(await reports()).toEqual([]);
  proceed();
  await expectReportedOnce(work);
  const begun = (await records()).filter((p) => p.type === "task_begin");
  expect(begun, "LAUNCH, BUSY and the last one: the report started none").toHaveLength(3);
});

it.each([
  ["a subagent completes", WORK["a subagent completes"]],
  ["a command finishes", WORK["a command finishes"]],
])(
  "%s: the Task its report starts goes out with the settings saved meanwhile",
  async (_n, work) => {
    await launch(work);
    await saveModels("second-key");
    await work.end();
    await expectReportedOnce(work);
    const reported = model.requests.find((r) =>
      JSON.stringify(r.messages.at(-1)).includes("background_task_done"),
    );
    expect(JSON.stringify(reported!.headers)).toContain("second-key");
  },
);
