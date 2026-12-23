/**
 * Background work goes on after a save has replaced its Session's runtime: its end reaches the
 * parent, and until then a person and the Agent reach it as before.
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
 * - Given a subagent the model addressed by its full Session ID, then its end is one report still.
 * - Given a command that runs on after one save or several, then it stays in the process list and in
 *   the Session's row, the Agent's input_command reads and answers it, and a stop there ends it.
 * - Given a subagent that runs on, then it is listed as running, input_subagent reaches it, also in
 *   the Task another one's report started, and its question for an approval, asked after the save,
 *   reaches the person and takes the answer.
 * - Given such a subagent, then its own page reaches its running call and its command: they are
 *   listed, the call is moved to the background, the command ended, its thinking level set.
 * - Given that the Agent redirects it (an abort with a new prompt), then that round goes out with
 *   the saved settings and what the subagent knew, and is reported once.
 * - Given that the Session is deleted or the server stops, then the work ends with it. Given that it
 *   is ended in the Task Manager, saved in between or not, then the same, and nothing starts it again.
 * - Given a command nobody waits for that ended after a save, then it stays listed as ended until
 *   the Agent has read what it wrote or the person removes it.
 * - Given that a runtime is replaced, then its MCP server's process ends at once, and that of a
 *   subagent once its round has.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AmspRecord, BackgroundSubagentInfo } from "@prismshadow/penguin-core";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/penguin-core";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";
import type { MmspReply, MmspServer } from "./fixtures/mmsp-server.js";
import { taskManagerPlugin } from "./task-manager/plugin.js";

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
/** The first request of each subagent, by its prompt, open until it is answered; its later ones, by that and " NEXT". */
let children: Map<string, { answered: Promise<MmspReply>; answer: (reply: MmspReply) => void }>;
let commandEnds: string;

const childOf = (prompt: string) => {
  let child = children.get(prompt);
  if (!child) {
    let answer!: (reply: MmspReply) => void;
    const answered = new Promise<MmspReply>((resolve) => (answer = resolve));
    children.set(prompt, (child = { answered, answer }));
  }
  return child;
};
const answerChild = (reply: MmspReply, prompt = "CHILD") => childOf(prompt).answer(reply);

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

async function openParent(): Promise<void> {
  const created = await client.post(AGENT + "/sessions", { approvalMode: "allow-all" });
  expect(created.status, await created.clone().text()).toBe(201);
  parent = ((await created.json()) as { session: { sessionId: string } }).session.sessionId;
}

/** A command that runs until the file `commandEnds` is there. */
function waiting(): string {
  const wait = `const t=setInterval(()=>require("fs").existsSync(process.argv[1])&&clearInterval(t),20)`;
  return `node -e '${wait}' "${commandEnds}"`;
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
    launch: () => toolCall("work", "exec_command", { cmd: waiting(), run_in_background: true }),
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
  children = new Map();
  model = await startMmspServer((request) => {
    const last = request.messages.at(-1)!.content_items.map((item) => item.text ?? "");
    const said = last.join(" ").trim();
    if (said.startsWith("CHILD")) return childOf(said).answered;
    const next = children.get(request.messages[0]!.content_items[0]!.text + " NEXT");
    if (next) return next.answered;
    if (said.includes("background_task_done"))
      return script.get("A REPORT")?.() ?? textReply("Noted", usage);
    return script.get(said)?.() ?? textReply("Done", usage);
  });
  t = await createTestApp({ plugins: taskManagerPlugin() });
  commandEnds = path.join(t.root, "command-ends");
  client = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  await saveModels("first-key");
  await openParent();
});
afterEach(async () => {
  for (const child of children.values()) child.answer(textReply("", usage));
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

interface Process {
  processId: string;
  pid: number;
  running: boolean;
}
const read = async <T>(url: string): Promise<T> => (await (await client.get(url)).json()) as T;
const processes = async () =>
  (await read<{ processes: Process[] }>(`/api/sessions/${parent}/processes`)).processes;
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** The model settings are saved `times` times, and a Task runs on the runtime of each. */
async function save(times: number): Promise<void> {
  for (let i = 1; i <= times; i += 1) {
    await saveModels(`key-${i}`);
    await task(`ON RUNTIME ${i}`);
  }
}
/** What the parent's model got back from the call it makes when the parent is told `input`. */
async function called(input: string, name: string, args: Record<string, unknown>) {
  script.set(input, () => toolCall(input, name, args));
  await task(input);
  const output = (await records()).find(
    (p) => p.type === "tool_call_output" && p.tool_call_id === input,
  );
  return output!.output as string;
}

it.each([1, 3])("a running command is listed and can be stopped after %i save(s)", async (n) => {
  await launch(WORK["a command finishes"]);
  const [started] = await processes();
  await save(n);
  expect(await processes()).toEqual([started]);
  const row = await read<{ session: { backgroundTasks?: unknown } }>(`/api/sessions/${parent}`);
  expect(row.session.backgroundTasks).toEqual({ processes: 1, subagents: 0 });

  const url = `/api/sessions/${parent}/processes/${started!.processId}`;
  expect((await client.delete(url)).status, "a running one is not removed").toBe(409);
  expect((await client.post(url + "/kill", {})).status).toBe(204);
  expect(await processes()).toEqual([]);
  await expect.poll(() => alive(started!.pid)).toBe(false);
  await expect.poll(reports).toEqual([["command", "stopped"]]);
});

it("the Agent reads, answers and ends a command that runs on after a save", async () => {
  const echo = `node -e 'process.stdin.on("data", (d) => process.stdout.write("got " + d))'`;
  await launch({
    ...WORK["a command finishes"],
    launch: () => toolCall("work", "exec_command", { cmd: echo, run_in_background: true }),
  });
  const { processId, pid } = (await processes())[0]!;
  await save(1);
  const input = { process_id: processId, yield_time_ms: 2_000 };
  expect(await called("SAY", "input_command", { ...input, chars: "hello\n" })).toContain(
    "got hello",
  );
  expect(await called("END", "input_command", { ...input, kill: true })).toContain("killed");
  await expect.poll(() => alive(pid)).toBe(false);
  expect(await processes()).toEqual([]);
  await task("AFTER");
  expect(await reports(), "the call told its end already").toEqual([]);
});

it("the Agent reaches a subagent that runs on after a save, and there is one of it", async () => {
  const work = WORK["a subagent completes"];
  await launch(work);
  const [child] = (await manager()).subagentsOf(parent);
  await save(1);
  const listed = await read<{ items: { sessionId: string; running: boolean }[] }>(
    `/api/sessions/${parent}/subagents`,
  );
  expect(listed.items).toMatchObject([{ sessionId: child!.sessionId, running: true }]);
  const address = { subagent_id: child!.subagentId };
  expect(await called("LOOK", "input_subagent", { ...address, yield_time_ms: 1 })).toContain(
    "still running",
  );
  expect(await called("STEER", "input_subagent", { ...address, prompt: "ALSO THIS" })).toContain(
    "steering message queued",
  );
  work.end();
  await expectReportedOnce(work);
  const heard = model.requests.filter((r) => JSON.stringify(r.messages).includes("ALSO THIS"));
  expect(heard.filter((r) => JSON.stringify(r.messages).includes("CHILD"))).not.toHaveLength(0);
});

/** The requests of the subagent "CHILD", its title's not counted. */
const ofChild = () =>
  model.requests.filter((r) => r.messages[0]!.content_items[0]!.text === "CHILD");

const heardFromChild = (times: number) =>
  expect.poll(ofChild, { timeout: 10_000 }).toHaveLength(times);

it("a redirect after a save starts the next round on the saved settings", async () => {
  const work = WORK["a subagent completes"];
  await launch(work);
  await heardFromChild(1);
  const [child] = (await manager()).subagentsOf(parent);
  await saveModels("second-key");
  const redirect = { subagent_id: child!.subagentId, abort: true, prompt: "THE OTHER WAY" };
  expect(await called("REDIRECT", "input_subagent", redirect)).toContain(
    "interrupted and redirected",
  );
  // What the subagent was asked first is still in its context, and both are its input now.
  await heardFromChild(2);
  expect(JSON.stringify(ofChild()[1]!.headers)).toContain("second-key");
  const input = [...children.keys()].find((said) => said.includes("THE OTHER WAY"))!;
  answerChild(textReply("The answer", usage), input);
  await expectReportedOnce(work);
});

it.each([0, 1])("a subagent's page reaches what it runs after %i save(s)", async (saves) => {
  const work = WORK["a subagent completes"];
  await launch(work);
  const [{ sessionId }] = (await manager()).subagentsOf(parent) as [BackgroundSubagentInfo];
  await save(saves);
  const page = `/api/sessions/${sessionId}`;
  await ok(client.patch(page, { thinkingLevel: "high" }));
  const next = childOf("CHILD NEXT");
  answerChild(toolCall("works", "exec_command", { cmd: "sleep 60", yield_time_ms: 25_000 }));
  const m = await manager();
  await expect
    .poll(() => m.listToolCalls(sessionId), { timeout: 10_000 })
    .toMatchObject([{ toolCallId: "works" }]);

  expect((await client.post(`${page}/tool-calls/works/background`, {})).status).toBe(204);
  const commands = async () =>
    (await read<{ processes: Process[] }>(`${page}/processes`)).processes;
  await expect.poll(commands, { timeout: 10_000 }).toMatchObject([{ running: true }]);
  const [{ processId, pid }] = (await commands()) as [Process];
  expect((await client.post(`${page}/processes/${processId}/kill`, {})).status).toBe(204);
  await expect.poll(() => alive(pid), { timeout: 10_000 }).toBe(false);
  expect(await commands()).toEqual([]);

  await heardFromChild(2);
  expect(ofChild()[1]).toMatchObject({ config: { thinking_level: "high" } });
  next.answer(textReply("The answer", usage));
  await expectReportedOnce(work);
});

/** A second subagent, and a save; then the first one ends, and its report starts a Task on the new runtime. */
async function reportBesideAnother(): Promise<BackgroundSubagentInfo> {
  const [first] = (await manager()).subagentsOf(parent);
  script.set("AND ANOTHER", () =>
    toolCall("other", "run_subagent", { prompt: "CHILD OTHER", run_in_background: true }),
  );
  await task("AND ANOTHER");
  await saveModels("key");
  answerChild(textReply("The answer", usage));
  await expect.poll(reports, { timeout: 10_000 }).toEqual([["subagent", "completed"]]);
  await idle();
  return (await manager()).subagentsOf(parent).find((c) => c.sessionId !== first!.sessionId)!;
}

it.each([
  ["polls it", { yield_time_ms: 1 }, "still running"],
  ["sends it a message", { prompt: "ALSO THIS" }, "steering message queued"],
])("the Task another subagent's report starts %s: there is one of it", async (_n, args, told) => {
  await launch(WORK["a subagent completes"]);
  script.set("A REPORT", async () => {
    script.delete("A REPORT");
    const other = (await manager()).subagentsOf(parent).find((child) => child.running)!;
    return toolCall("reach", "input_subagent", { subagent_id: other.sessionId, ...args });
  });
  const other = await reportBesideAnother();
  const reach = (await records()).find((p) => p.tool_call_id === "reach" && p.output !== undefined);
  expect(reach!.output).toContain(told);
  answerChild(textReply("The other answer", usage), "CHILD OTHER");
  await expect.poll(async () => (await reports()).length).toBe(2);
  await idle();
  const begun = (
    await t.deps.traceService.readMessages("default_project", "default_agent", other.sessionId)
  ).filter(({ payload }) => (payload as { type?: string }).type === "task_begin");
  expect(begun).toHaveLength(1);
});

it("a subagent the model addressed by its full Session ID is reported once", async () => {
  const work = WORK["a subagent completes"];
  await launch(work);
  const [child] = (await manager()).subagentsOf(parent);
  await called("STEER", "input_subagent", { subagent_id: child!.sessionId, prompt: "ALSO THIS" });
  await saveModels("second-key");
  work.end();
  await expectReportedOnce(work);
});

it("an approval is reached beside another subagent's report", async () => {
  await launch(WORK["a subagent completes"]);
  await reportBesideAnother();
  const mode = { approvalMode: "always-ask" };
  expect((await client.patch(`/api/sessions/${parent}`, mode)).status).toBe(200);
  answerChild(toolCall("ask", "exec_command", { cmd: "echo yes" }), "CHILD OTHER");
  const answer = `/api/sessions/${parent}/approvals/ask`;
  await expect
    .poll(async () => (await client.post(answer, { decision: "allow" })).status)
    .toBe(204);
  await expect.poll(async () => (await reports()).length).toBe(2);
  await expect.poll(async () => (await manager()).isQuiescent(parent)).toBe(true);
});

it("a subagent's question for an approval after a save reaches the person", async () => {
  await launch(WORK["a subagent completes"]);
  const mode = { approvalMode: "always-ask" };
  expect((await client.patch(`/api/sessions/${parent}`, mode)).status).toBe(200);
  await save(2);
  const done = path.join(t.root, "approved");
  answerChild(toolCall("ask", "exec_command", { cmd: `echo yes > "${done}"` }));
  const pending = async () =>
    JSON.stringify(await read<unknown>(`/api/sessions/${parent}/approvals`));
  await expect.poll(pending, { timeout: 5_000 }).toContain("approved");
  const answer = `/api/sessions/${parent}/approvals/ask`;
  expect((await client.post(answer, { decision: "allow" })).status).toBe(204);
  await expectReportedOnce(WORK["a subagent completes"]);
  expect((await fs.readFile(done, "utf8")).trim()).toBe("yes");
});

it.each([
  ["the Session is deleted", () => client.delete(`/api/sessions/${parent}`)],
  ["the server stops", async () => (await manager()).shutdown()],
])("the work of every runtime ends when %s", async (_name, end) => {
  const requests = () => model.requests.length;
  await launch(WORK["a command finishes"]);
  await save(1);
  await launch({
    ...WORK["a command finishes"],
    launch: () => toolCall("work-2", "exec_command", { cmd: "sleep 60", run_in_background: true }),
  });
  script.set("AND A SUBAGENT", WORK["a subagent completes"].launch);
  await task("AND A SUBAGENT");
  await save(1);
  const running = await processes();
  expect(running).toHaveLength(2);
  const before = requests();
  await end();
  await expect.poll(() => running.map(({ pid }) => alive(pid))).toEqual([false, false]);
  answerChild(toolCall("late", "exec_command", { cmd: "sleep 1" }));
  expect(requests(), "the subagent sends nothing more").toBe(before);
});

it.each([0, 1])(
  "the Task Manager's end of a Session after %i save(s) is the end",
  async (saves) => {
    await launch(WORK["a command finishes"]);
    script.set("AND A SUBAGENT", WORK["a subagent completes"].launch);
    await task("AND A SUBAGENT");
    await save(saves);
    const [{ pid }] = (await processes()) as [Process];
    const before = model.requests.length;
    const url = `/api/me/tasks/sessions/${parent}/kill`;
    expect((await client.post(url, {})).status).toBe(204);
    await expect.poll(() => alive(pid)).toBe(false);
    await expect.poll(async () => (await manager()).isQuiescent(parent)).toBe(true);
    expect((await manager()).statusOf(parent)).toBe("idle");
    expect(model.requests.length).toBe(before);
    await task("LATER");
    expect(await reports()).toEqual([]);
  },
);

it.each(["read", "removed"])(
  "a command that ended after a save is listed until %s",
  async (how) => {
    // Without run_in_background its end is not reported: the Agent has to look.
    const cmd = waiting() + "; echo 42";
    await launch({
      ...WORK["a command finishes"],
      launch: () => toolCall("work", "exec_command", { cmd, yield_time_ms: 1 }),
    });
    await save(1);
    await WORK["a command finishes"].end();
    await expect.poll(async () => (await processes())[0]!.running).toBe(false);
    await save(1);
    const [ended] = await processes();
    if (how === "read") {
      const args = { process_id: ended!.processId };
      expect(await called("READ", "input_command", args)).toContain("42");
    } else {
      await ok(client.delete(`/api/sessions/${parent}/processes/${ended!.processId}`));
    }
    expect(await processes()).toEqual([]);
  },
);

it("a replaced runtime keeps no MCP server, nor does a subagent once its round has ended", async () => {
  const pids = path.join(t.root, "mcp-pids");
  const fixture = fileURLToPath(
    new URL("../../core/test/fixtures/mcp-stdio-server.mjs", import.meta.url),
  );
  const server = path.join(t.root, "mcp.mjs");
  await fs.writeFile(
    server,
    `import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(pids)}, process.pid + " ");
await import(${JSON.stringify(fixture)});`,
  );
  const mcpServers = [{ name: "local", config: { command: "node", args: [server] } }];
  await ok(client.put(AGENT + "/config", { config: { mcpServers } }));
  await openParent();
  const serversAlive = async () =>
    (await fs.readFile(pids, "utf8")).trim().split(" ").map(Number).map(alive);

  await launch(WORK["a command finishes"]);
  script.set("AND A SUBAGENT", WORK["a subagent completes"].launch);
  await task("AND A SUBAGENT");
  // The parent's and the subagent's.
  await expect.poll(serversAlive).toEqual([true, true]);
  await save(2);
  await expect.poll(serversAlive).toEqual([false, true, false, true]);
  WORK["a subagent completes"].end();
  await expect.poll(serversAlive).toEqual([false, false, false, true]);
  expect(await processes()).toHaveLength(1);
});
