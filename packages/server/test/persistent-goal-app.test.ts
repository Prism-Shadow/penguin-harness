/**
 * Persistent goals (PRFC-0032) on the full App: across a server restart (its real TraceService
 * recovers background subagent reports when a Session loads again), across a hot update, and
 * through the HTTP API.
 *
 * - Given a goal resting on a background subagent, when the server restarts, the goal still
 *   reads `resting`; the user's next message is answered with the subagent's recovered outcome
 *   in front of the model, and the goal goes on to end on its own instead of as `aborted`.
 * - Given a goal resting on a background command, when the server restarts, the command is
 *   gone: the goal reads `aborted`, and the user's next message ends it and runs as an ordinary
 *   Task.
 * - Given a hot update in the middle of a round, the goal comes to rest under the new
 *   generation; a message then is answered as the goal's and kept, and the stop ends the goal.
 * - Given a time limit without a persistent goal, or one that is no positive whole number of
 *   seconds, the start is refused with 400; given no goal, the goal stop is 409 `no_goal`.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  installPlugin,
  libraryPlugin,
  saveProjectConfig,
  sessionScratchpadDir,
} from "@prismshadow/penguin-core";
import { apiClient, createTestApp, loginAdmin, restartTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM, MockReply } from "./live-session.js";
import type { Reassembly } from "../src/hmr/capabilities.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
/** Marks the subagent's prompt, so its requests are told apart from the goal's Session. */
const REVIEW = "REVIEW-CANDIDATE";

const command = (cmd: string, input: Record<string, unknown> = {}): MockReply => ({
  toolUse: { id: `toolu_${cmd.length}`, name: "exec_command", input: { cmd, ...input } },
});

/** Polls an async condition until it holds. */
async function until(cond: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > timeoutMs) throw new Error("until timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Titles are not generated: their requests would take the scripted model's answers. */
const NO_TITLES = { maybeGenerate: () => {} };

let host: TestApp | null = null;
let mock: MockLLM | null = null;
afterEach(async () => {
  await host?.cleanup();
  await mock?.close();
  host = null;
  mock = null;
});

/**
 * The scripted model: the subagent's requests hang until the server stops them; the goal
 * Session's n-th request answers `script[n]` and writes its `status` to the goal file.
 */
async function setup(script: Array<{ reply: MockReply; status?: string }>) {
  let main = 0;
  let goalFile = "";
  const served = new Map<number, { status?: string; child?: boolean }>();
  mock = await startMockLLM(
    (n) => {
      const first = (mock!.requests[n - 1]?.messages?.[0] ?? {}) as {
        content?: Array<{ text?: string }>;
      };
      if ((first.content ?? []).some((c) => c.text?.includes(REVIEW))) {
        served.set(n, { child: true });
        return "Reviewing.";
      }
      const step = script[main++];
      served.set(n, step?.status ? { status: step.status } : {});
      return step?.reply ?? `reply ${n}`;
    },
    (n) => {
      const { status, child } = served.get(n) ?? {};
      // A child's answer never finishes: only the server stopping can end its round.
      if (child) return new Promise<void>(() => {});
      if (!status) return undefined;
      return fs
        .readFile(goalFile, "utf8")
        .then((text) =>
          fs.writeFile(goalFile, JSON.stringify({ ...JSON.parse(text), status }, null, 2)),
        );
    },
  );
  host = await createTestApp({ durableDatabase: true, titles: NO_TITLES });
  await saveProjectConfig(host.root, PROJECT, {
    default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
    models: [
      {
        provider: "custom",
        model_id: MOCK_MODEL_ID,
        context_window: 200_000,
        api_key: "sk-mock",
        base_url: mock.url,
      },
    ],
  });
  await installPlugin(host.root, PROJECT, AGENT, libraryPlugin("goal")!);
  const client = apiClient(host.app, (await loginAdmin(host.app)).cookie);
  const created = await client.post(`/api/projects/${PROJECT}/agents/${AGENT}/sessions`, {
    approvalMode: "allow-all",
  });
  expect(created.status, await created.clone().text()).toBe(201);
  const sessionId = ((await created.json()) as { session: { sessionId: string } }).session
    .sessionId;
  goalFile = path.join(sessionScratchpadDir(host.root, PROJECT, AGENT, sessionId), "GOAL.json");
  const recordFile = goalFile.replace("GOAL.json", "GOAL.record.json");
  const record = async () =>
    JSON.parse(await fs.readFile(recordFile, "utf8")) as Record<string, unknown>;
  return { client, sessionId, record };
}

type Client = ReturnType<typeof apiClient>;
const goalOf = async (client: Client, sessionId: string) =>
  (
    (await (await client.get(`/api/sessions/${sessionId}/goal`)).json()) as {
      goal: { status: string; rounds: number };
    }
  ).goal;
const statusOf = async (client: Client, sessionId: string) =>
  (
    (await (await client.get(`/api/sessions/${sessionId}`)).json()) as {
      session: { status: string };
    }
  ).session.status;

async function startPersistentGoal(client: Client, sessionId: string): Promise<void> {
  const res = await client.post(`/api/sessions/${sessionId}/tasks`, {
    input: [{ type: "text", text: "Improve validation accuracy." }],
    goal: { budget: -1, persistent: true, timeLimit: 3600 },
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  await until(async () => (await goalOf(client, sessionId)).status === "resting");
}

async function restart(): Promise<Client> {
  host = await restartTestApp(host!, { titles: NO_TITLES });
  return apiClient(host.app, (await loginAdmin(host.app)).cookie);
}

it(
  "a rest on a subagent survives a restart: the recovered outcome reaches the model",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId, record } = await setup([
      {
        reply: {
          toolUse: {
            id: "toolu_review",
            name: "run_subagent",
            input: { prompt: `${REVIEW}: review candidate A`, run_in_background: true },
          },
        },
      },
      { reply: "Waiting for the review.", status: "resting" },
      // After the restart: the user's message, answered with the recovered outcome in view.
      { reply: "The review was cut off by a restart; I will rerun it." },
      { reply: "Reran the review; done.", status: "complete" },
    ]);
    await startPersistentGoal(client, sessionId);

    const after = await restart();
    expect((await goalOf(after, sessionId)).status).toBe("resting");

    const sent = await after.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text: "How is it going?" }],
    });
    expect(sent.status, await sent.clone().text()).toBeLessThan(300);
    await until(async () => (await record()).ended === true);
    await until(async () => (await statusOf(after, sessionId)) === "idle");
    expect(await record()).toMatchObject({ status: "complete" });
    const answered = mock!.requests
      .map((r) => requestText(r))
      .find((text) => text.includes("How is it going?"));
    expect(answered).toContain("[background_task_done]");
  },
);

it(
  "a rest on a command does not survive a restart: the next message ends it as aborted",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId, record } = await setup([
      { reply: command("sleep 600", { run_in_background: true }) },
      { reply: "Waiting for the evaluation.", status: "resting" },
      { reply: "Hello." },
    ]);
    await startPersistentGoal(client, sessionId);

    const after = await restart();
    expect((await goalOf(after, sessionId)).status).toBe("aborted");

    const sent = await after.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text: "hello" }],
    });
    expect(sent.status, await sent.clone().text()).toBeLessThan(300);
    await until(async () => (await statusOf(after, sessionId)) === "idle");
    expect(await record()).toMatchObject({ status: "aborted", ended: true, round: 1 });
  },
);

it(
  "a hot update in the middle of a round: the new generation answers for the rest that follows",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId, record } = await setup([
      { reply: command("sleep 600", { run_in_background: true }) },
      { reply: command("while [ ! -f updated ]; do sleep 0.02; done") },
      { reply: "Waiting for the evaluation.", status: "resting" },
      { reply: "Still running; noted." },
    ]);
    const url = `/api/sessions/${sessionId}`;
    const started = await client.post(`${url}/tasks`, {
      input: [{ type: "text", text: "Improve validation accuracy." }],
      goal: { persistent: true, timeLimit: 3600 },
    });
    expect(started.status, await started.clone().text()).toBeLessThan(300);
    await until(async () => mock!.requests.length === 2);
    const reassembly = host!.deps.tree.api<Reassembly>("RuntimeModule", "Reassembly");
    expect(await reassembly.reassemble()).toBe(true);
    const { session } = (await (await client.get(url)).json()) as {
      session: { workspace: string };
    };
    await fs.writeFile(path.join(session.workspace, "updated"), "");
    await until(async () => (await goalOf(client, sessionId)).status === "resting");
    await until(async () => (await statusOf(client, sessionId)) === "idle");

    const constraint = "Use no more tokens than the baseline.";
    await client.post(`${url}/tasks`, { input: [{ type: "text", text: constraint }] });
    await until(async () => mock!.requests.length === 4);
    await until(async () => (await goalOf(client, sessionId)).status === "resting");
    await until(async () => (await statusOf(client, sessionId)) === "idle");
    expect(requestText(mock!.requests[3]!)).toContain("The persistent goal is resting");
    expect(await record()).toMatchObject({ round: 1, updates: [{ text: constraint }] });

    expect((await client.post(`${url}/goal/stop`, {})).status).toBe(204);
    expect((await goalOf(client, sessionId)).status).toBe("cancelled");
  },
);

it(
  "refuses a time limit it cannot keep, and has no goal to stop",
  { timeout: 60_000 },
  async () => {
    const { client, sessionId } = await setup([]);
    const start = async (goal: Record<string, unknown>) =>
      (
        await client.post(`/api/sessions/${sessionId}/tasks`, {
          input: [{ type: "text", text: "Improve validation accuracy." }],
          goal,
        })
      ).status;
    expect(await start({ timeLimit: 60 })).toBe(400);
    expect(await start({ persistent: true, timeLimit: 0 })).toBe(400);
    expect(await start({ persistent: true, timeLimit: 1.5 })).toBe(400);
    expect(await start({ persistent: "yes" })).toBe(400);
    expect(mock!.requests).toEqual([]);
    const stopped = await client.post(`/api/sessions/${sessionId}/goal/stop`, {});
    expect(stopped.status).toBe(409);
    expect(((await stopped.json()) as { error: { code: string } }).error.code).toBe("no_goal");
  },
);
